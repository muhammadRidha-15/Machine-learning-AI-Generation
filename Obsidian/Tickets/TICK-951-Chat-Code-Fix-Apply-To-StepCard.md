# TICK-951 — Terapkan Saran Kode Perbaikan dari Chat ke StepCard (1-Click Apply)

**Status:** ✅ Done — di-commit `0ebbb68`; uji GUI dikonfirmasi pengguna 2026-12-24  
**Prioritas:** Medium  
**Domain:** Rust Backend / Frontend Chat & Pipeline / Safety Gate  
**Tanggal dibuat:** 2026-12-07  
**Tanggal selesai:** 2026-12-24  
**Dependency:** [[TICK-936-Deterministic-Template-Renderer]] (`POST /validate` AST), [[TICK-937-Per-Step-Template-Fallback]] (isolasi langkah templat), [[TICK-950-Runtime-Dataset-Summary]] (`pipeline_steps.last_error`). Terkait `ADHOC-025`, lanjutan bug UX di [[TICK-962-UX-Bug-Drop-Kolom-Validasi-Parameter-Auto-Repair]].

## Tujuan

Memungkinkan pengguna menerapkan blok kode Python perbaikan yang disarankan oleh AI Assistant pada panel chat langsung ke `StepCard` yang mengalami **error penulisan/eksekusi kode** melalui satu klik tombol (**Terapkan ke StepCard**), tanpa *copy-paste* manual, tanpa MCP tambahan, tetap **Human-in-the-Loop**, dan wajib lolos validasi AST (`POST /validate`) sebelum disimpan.

## Latar Masalah

Saat langkah buatan AI (non-templat) gagal dieksekusi karena error penulisan/runtime kode Python (mis. `KeyError`, `ValueError`, `TypeError`):

1. `pipeline.service.ts` (`runStep`, baris 148–151) otomatis memanggil `sendChat(..., stepId)` dengan `automaticStepId`, sehingga AI Assistant menampilkan penjelasan dan saran kode di panel chat.
2. Namun, saat ini:
   - `src-tauri/src/commands/chat/send.rs` (`create_assistant_persistence_record`, baris 43–55) selalu menyimpan `related_step_id: None`, dan `ChatResult` / `ChatMessage` di frontend (`src/stores/pipeline/chatSlice.ts`) belum membawa `related_step_id`, sehingga pesan asisten tidak mengetahui `StepCard` sasaran mana yang error.
   - `src/shared/components/chat/CopyableMarkdown.tsx` (baris 29–31) hanya menyediakan tombol `ChatCopyButton` di bawah blok kode, sehingga pengguna harus menyalin manual ke editor `StepCard`.
   - `cmd_save_step_script` di `src-tauri/src/commands/pipeline/step_mutation.rs` (baris 323–339) langsung menulis ke SQLite tanpa memanggil validasi AST `POST /validate` terlebih dahulu (penolakan baru terjadi saat tombol Run ditekan).

## Ruang Lingkup (Khusus Error Penulisan/Eksekusi Kode)

Tiket ini **hanya** menangani alur perbaikan **error penulisan/eksekusi kode** pada `StepCard` di mode interaktif desktop (bukan error penolakan validasi AST pada saat generasi awal — jalur *retry* validasi AST dirancang terpisah).

### Alur Kerja yang Diinginkan

1. Langkah non-templat gagal dieksekusi di sidecar (`!result.success && result.allow_automatic_repair === true`).
2. Frontend mengirim pesan ke `cmd_send_chat` dengan `automaticStepId = stepId` beserta ringkasan `last_error` (1–3 baris `stderr` yang sudah disimpan `TICK-950`).
3. `cmd_send_chat` tetap **read-only** terhadap state pipeline (tidak pernah mengubah kode atau menjalankan step secara otomatis), tetapi:
   - Mempertahankan guard existing (`step_render_mode == "template"` tetap ditolak untuk auto-repair).
   - Mengembalikan dan menyimpan `related_step_id = Some(stepId)` pada `chat_history` dan `ChatResult` agar pesan perbaikan terikat eksplisit ke `StepCard` yang gagal.
4. Di frontend, `ChatMessageItem.tsx` meneruskan aksi terapkan ke `CopyableMarkdown.tsx` **hanya** ketika:
   - pesan ber-`role === "assistant"`,
   - `message.related_step_id` merujuk ke step aktif pada sesi berjalan yang berstatus `failed` (atau bukan `load_data` dan bukan `template`), dan
   - blok kode bertipe `language-python` (atau `language-py`).
5. Di bawah blok kode Python tersebut (sejajar dengan `ChatCopyButton`), tampil tombol **"Terapkan ke StepCard"** (memakai primitive UI `Button` dan React Icons, tanpa emoji teks).
6. Saat pengguna mengklik **"Terapkan ke StepCard"**:
   - Backend memvalidasi kode terlebih dahulu lewat `POST /validate` (`SidecarClient::validate_script`) — **0 token AI**.
   - Jika **gagal AST**: kode **tidak disimpan**, pesan alasan + nomor baris ditampilkan di UI agar pengguna tahu pelanggarannya.
   - Jika **lolos AST**: simpan via `cmd_save_step_script` (`render_mode = 'user_edit'`), emit `"step:script_ready"`, perbarui `plannedSteps` di Zustand (`generated_script` baru, status kembali `pending` / siap dijalankan ulang).
   - **Tidak ada auto-run:** pengguna tetap meninjau kode di `StepCard` lalu menekan **Jalankan** secara sadar (*Human-in-the-Loop*).

## Desain Teknis

### 1. Rust Backend
- **`src-tauri/src/models/chat.rs` & `src-tauri/src/commands/chat/send.rs`:**
  - Tambahkan field opsional `related_step_id: Option<String>` pada `ChatResult` (backward-compatible).
  - Saat `automatic_step_id` ada, simpan `related_step_id = Some(id)` pada `user_record` dan `assistant_record` di `chat_history` (selaras kolom `chat_history.related_step_id` yang sudah ada di `schema.rs`).
  - Sertakan `last_error` step terkait (jika ada, cap ≤ 2 KB dari `TICK-950`) ke konteks `assemble_chat_context` agar AI memberi saran kode yang tepat sasaran tanpa menebak.
- **`src-tauri/src/commands/pipeline/step_mutation.rs` (`cmd_save_step_script`):**
  - Tambahkan opsi atau validasi AST `state.python_client.validate_script("", &script).await` sebelum `db.save_user_step_script` (atau buat helper khusus `cmd_apply_chat_code_to_step` bila `cmd_save_step_script` perlu tetap mengizinkan draft sementara di editor). Preferensi: validasi langsung di command apply agar kontrak `cmd_save_step_script` existing tidak *breaking*.
  - Tolak bila `step_type == "load_data"` atau `step_render_mode == "template"` tanpa izin eksplisit overwrite ke `user_edit` (atau konfirmasi eksplisit di UI).

### 2. Frontend (React / TypeScript / Zustand)
- **`src/types/` & `src/stores/pipeline/chatSlice.ts`:**
  - Tambahkan `related_step_id?: string | null` pada `ChatMessage` dan `ChatResult`; teruskan dari respons `cmd_send_chat` dan saat restore `chat_history` sesi.
  - Tambahkan aksi store `applyChatCodeToStep(stepId: string, script: string)` melalui `src/stores/pipeline` (memanggil Tauri command lewat `tauriInvoke`, update `plannedSteps`, tampilkan error validasi AST bila ditolak).
- **`src/shared/components/chat/CopyableMarkdown.tsx`:**
  - Tambah prop opsional `renderCodeActions?: (code: string, language: string | null, blockNumber: number) => ReactNode` di baris aksi `pre` (sebelah `ChatCopyButton`), menjaga backward compatibility untuk semua consumer existing (`ObjectiveInterview`, dll.).
- **`src/features/chat/components/chat/ChatMessageItem.tsx`:**
  - Render tombol **"Terapkan ke StepCard"** (dengan indikator berhasil *"Diterapkan"* / pesan error AST bila gagal) pada blok kode Python untuk pesan asisten yang memiliki `related_step_id` valid.

### 3. Prompt Chat
- **`ai-reference/prompts/chat/send-chat.system.md`:**
  - Saat menerima permintaan perbaikan error step, arahkan AI memberikan 1 blok ` ```python ` utuh yang siap dijalankan pada variabel kernel (`df`, `X_train`, `X_test`, `y_train`, `y_test`) tanpa impor terlarang (`os`, `sys`, `open`, `eval`, `exec`, `globals`, dll.).

## Acceptance Criteria

1. Saat langkah non-templat gagal eksekusi (error penulisan/runtime kode), respons chat AI terkait menyimpan `related_step_id` dan menampilkan tombol **"Terapkan ke StepCard"** pada blok kode `python`.
2. Klik **"Terapkan ke StepCard"** memvalidasi kode melalui `POST /validate` (AST) sebelum menyimpan ke SQLite.
3. Kode yang melanggar AST ditolak sebelum menyentuh `pipeline_steps.generated_script` dan menampilkan alasan + nomor barisnya.
4. Kode yang lolos AST tersimpan di `StepCard` sasaran (`render_mode = 'user_edit'`), tampil di editor kode `StepCard`, dan **tidak** langsung dieksekusi otomatis (menunggu klik pengguna).
5. Langkah bertipe `template` tidak memicu auto-repair chat dan tidak pernah ditimpa otomatis.
6. Jalur eksperimen/benchmark (`ai_only` vs `memory_fallback`) tidak terpengaruh sama sekali (fitur murni UI interaktif desktop, 0 perubahan pada kontrak evaluasi dan retrieval templat).

## Implementasi (`0ebbb68`)

- **Rust:** `src-tauri/src/commands/pipeline/chat_code_apply.rs` (`cmd_apply_chat_code_to_step`, validasi AST `POST /validate`, simpan `user_edit`, tanpa auto-run), `commands/chat/send.rs` (`target_step_id`, `resolve_related_step_id`, validasi target eligible), `commands/chat/context.rs` (konteks step + `last_error`), `models/chat.rs`, `commands/registry.rs`.
- **Frontend:** `src/features/chat/components/ChatPanel.tsx` (pemilih step sasaran), `chat/ChatMessageItem.tsx` + `src/shared/components/chat/CopyableMarkdown.tsx` (tombol **Terapkan ke StepCard** pada blok Python), `src/stores/pipeline/chatSlice.ts`, `src/features/pipeline/pipeline.service.ts`.
- **Prompt:** `ai-reference/prompts/chat/send-chat.system.md` mengarahkan 1 blok `python` siap pakai.
- **Perbaikan UX terkait:** BUG-057..060 di [[TICK-962-UX-Bug-Drop-Kolom-Validasi-Parameter-Auto-Repair]] ikut masuk commit `0ebbb68`.

## Verifikasi

- Uji manual GUI oleh pengguna dikonfirmasi aman pada 2026-12-24, termasuk auto-repair chat → **Terapkan ke StepCard** → review → Run pada step custom yang gagal runtime.
- Tes otomatis (`cargo test`, `npx tsc --noEmit`, `npm test`) tidak dijalankan ulang pada sesi pembaruan vault ini; tidak ada klaim lulus otomatis baru.
- Pemeriksaan manual desktop yang diminta tetap: picu error runtime step non-templat, pastikan blok Python menampilkan tombol apply; blok dengan `import os` ditolak AST tanpa mengubah StepCard; blok valid tersimpan tanpa langsung jalan dan berhasil saat **Jalankan** diklik.

## Di Luar Ruang Lingkup

- *Auto-retry* otomatis saat kegagalan validasi AST pada tahap `generate_step_code` (dibahas/ditiketkan terpisah).
- Integrasi MCP eksternal untuk mengontrol `StepCard`.
- Eksekusi otomatis tanpa persetujuan pengguna (*auto-run*).
- Perubahan pada protokol eksperimen `experience_bench` atau tabel `pipeline_templates`/`experience_evaluations`.
