# TICK-962 — Bug UX Uji Manual TICK-951: Drop Kolom Halu, Validasi Parameter Memblokir Auto-Repair, dan Hapus Step Gagal

**Status:** ✅ Done — diperbaiki di commit `0ebbb68`; uji GUI dikonfirmasi pengguna 2026-12-24
**Prioritas:** High
**Domain:** Rust Backend / Planner Prompt / Frontend Pipeline & Chat
**Tanggal dibuat:** 2026-12-19
**Tanggal selesai:** 2026-12-24
**Terkait:** [[TICK-951-Chat-Code-Fix-Apply-To-StepCard]], [[TICK-934-Step-Parameter-Contract]], [[TICK-950-Runtime-Dataset-Summary]]

## Tujuan

Dokumentasikan bug UX yang ditemukan saat uji manual end-to-end TICK-951 lewat GUI `mlflow-studio`, lalu perbaiki BUG-057..060 di commit `0ebbb68`.

## Konteks Uji

- Dataset: `Social_media_impact_on_life.csv` (4.500 baris). Dialog privasi membuang `Student_ID`, sehingga CSV proyek berisi 15 kolom: 14 fitur + target `Overall_Impact` (multiclass 3 kelas).
- Objective: klasifikasi `Overall_Impact`, multi-model (Random Forest, XGBoost, Logistic Regression), pipeline plan 14 step.
- Step 1 `Muat Data CSV` sukses.
- Step 2 `Buang Kolom ID & Irrelevan` (`drop_columns`) gagal; step 3+ terkunci.
- Fitur TICK-951 sendiri (auto-repair chat → **Terapkan ke StepCard** → review → Run) terverifikasi bekerja pada step custom yang gagal runtime.

## Temuan

### BUG-057 — Planner mengarang kolom ID lalu `drop_columns` gagal validasi parameter

- Step 2 dibuat dengan alasan: "ColumnAdvisor melaporkan 14 kolom, sedangkan profil dataset 15 kolom → 1 kolom tidak terdeteksi (dugaan kolom ID/indeks)" dan `KOLOM TERLIBAT: student_id`.
- CSV aktual tidak punya `Student_ID`; selisih 14 vs 15 adalah target `Overall_Impact` yang memang tidak dianalisis ColumnAdvisor.
- Saat dijalankan, AI generator step mengisi parameter string dengan nilai kosong:
  - `Parameter 'extra_drop': nilai kosong atau tidak cocok dengan tipe 'string'`
  - Retry: `Parameter 'kolom_dibuang': nilai kosong atau tidak cocok dengan tipe 'string'`
- Pipeline terblokir; step 3+ tidak bisa dijalankan.
- Reproduksi: upload CSV yang punya kolom target, buat objective klasifikasi, rancang pipeline, jalankan step `drop_columns`.

### BUG-058 — Kegagalan validasi parameter tidak memicu auto-repair chat

- Error parameter terjadi di jalur generasi/validasi sebelum eksekusi kernel.
- `runStep` hanya memanggil auto-repair saat `!result.success && result.allow_automatic_repair === true`; jalur error parameter tidak mengembalikan `StepResult` dengan flag tersebut.
- Akibatnya tombol **Terapkan ke StepCard** tidak pernah ditawarkan untuk kasus ini.
- Reproduksi: picu error parameter seperti BUG-057, amati chat tidak menerima pesan auto-repair.

### BUG-059 — Chat manual tentang step gagal tidak mendapat tombol apply

- `related_step_id` hanya diisi saat `automatic_step_id` (auto-repair) ada di `src-tauri/src/commands/chat/send.rs`.
- Pesan manual pengguna seperti "Tolong perbaiki step X yang gagal ..." menghasilkan saran kode tanpa tombol **Terapkan ke StepCard**; pengguna harus copy-paste manual.
- Reproduksi: buka chat, ketik permintaan perbaikan step yang gagal, amati tidak ada tombol apply pada blok Python.
- Catatan koreksi: pada HEAD sebelum `0ebbb68` (`9b6e8f9`), `ChatResult` hanya punya `message` dan `related_step_id` selalu `None`; klaim awal tiket ini cocok dengan implementasi antara TICK-951, bukan HEAD `9b6e8f9`.

### BUG-060 — Step gagal tidak bisa dihapus karena status DB `failed`

- Setelah insert step, frontend sempat menampilkan status `pending`; DB sudah `failed`.
- `cmd_delete_step` menolak jika status DB bukan `pending`: "Step yang sudah dijalankan tidak bisa dihapus".
- Setelah step tampil `failed`, tombol **Hapus Step** juga hilang (`DeleteStepButton` hanya untuk `pending`).
- Reproduksi: buat step yang gagal (parameter atau runtime), coba hapus step.

## Analisis Penyebab

### Validasi parameter string

- `src-tauri/src/models/step_parameters.rs:69-118` (`validate_parameters`): cabang `("string", Value::String(value))` hanya valid bila `!value.trim().is_empty()` (baris 100). Nilai `""`, `null`, atau tipe lain jatuh ke cabang `_` dan menghasilkan `Parameter '<key>': nilai kosong atau tidak cocok dengan tipe '<param_type>'` (baris 109-114).
- Parameter dari respons AI diparse di `src-tauri/src/ai/engine/parser.rs:150-197` lalu divalidasi lewat `run_parameter_candidates` di `src-tauri/src/commands/pipeline/execution.rs:756-773`, dipanggil di `execution.rs:691-704` setelah validasi AST.
- Prompt `ai-reference/prompts/pipeline/run-step.system.md:40-48` melarang kandidat parameter yang tidak bisa dijelaskan, tetapi tidak melarang nilai string kosong; AI tetap mengirim parameter `extra_drop`/`kolom_dibuang` berisi `""` karena tidak ada kolom ID nyata untuk di-drop.

### Planner `drop_columns` palsu

- Step A hanya menerima `dataset_profile_summary` berisi `num_columns: 15` tanpa daftar nama kolom maupun ColumnAdvisor (`src-tauri/src/commands/pipeline/planning_prompts.rs:117-152`).
- Prompt Step A dan Step B memakai contoh yang hard-code `drop_columns` untuk `student_id` (`ai-reference/prompts/pipeline/plan-pipeline-steps.system.md:29-35`, `ai-reference/prompts/pipeline/plan-pipeline-methods.system.md:65-74`).
- `analyze_columns` melewati kolom target (`python-engine/core/profiling.py:383-402`), sehingga ColumnAdvisor wajar melaporkan 14 kolom untuk 15 kolom CSV. Step B menafsirkan selisih itu sebagai kolom tersembunyi dan mengarang `student_id`.

### Jalur error dan status

- Error `prepare_phase` menandai status DB `failed` lalu mengembalikan `Err` (`src-tauri/src/commands/pipeline/execution.rs:1236-1240`); `runStep` di frontend menangkap error di blok `catch` (`src/features/pipeline/pipeline.service.ts:215-250`) tanpa memanggil auto-repair.
- `cmd_delete_step` menolak status selain `pending` (`src-tauri/src/commands/pipeline/step_mutation.rs:225-241`).
- `related_step_id` hanya berasal dari `automatic_step_id` (`src-tauri/src/commands/chat/send.rs:13-178`).

## Perbaikan yang Diimplementasikan (`0ebbb68`)

1. **Planner/ColumnAdvisor:** prompt planner menerima `column_names` dan `excluded_target_columns`; `sanitize_step_columns_against_profile` di `planning.rs` membuang kolom target/tidak dikenal dari `drop_columns` dan menghapus `drop_columns` kosong; contoh `student_id` di prompt dihapus.
2. **Parameter string kosong:** `sanitize_ai_candidates` di `parser.rs` membuang kandidat parameter AI yang kosong/null sebelum validasi.
3. **Auto-repair untuk error validasi parameter:** `is_repairable_prepare_error` + `prepare_failure_result` di `execution.rs` mengembalikan `StepResult` dengan `allow_automatic_repair` untuk error prepare non-template.
4. **Tombol apply untuk chat manual:** `cmd_send_chat` menerima `target_step_id`; `resolve_related_step_id` memvalidasi step milik sesi aktif dan eligible (`failed`/`pending`, bukan `load_data`/template); `ChatPanel` menyediakan pemilih step sasaran.
5. **Hapus step gagal:** `validate_step_deletable`/`cmd_delete_step` mengizinkan status `pending` dan `failed` (anchor wajib tetap diblokir); `DeleteStepButton.canDeleteStep` menyelaraskan aturan yang sama.

## Acceptance Criteria

- Dataset tanpa kolom ID tidak menghasilkan step `drop_columns` untuk `student_id`.
- Parameter string kosong dari AI tidak memunculkan error validasi yang memblokir pipeline tanpa jalan keluar; minimal ada pesan yang dapat ditindaklanjuti dan jalur auto-repair/apply tersedia.
- Step gagal (validasi parameter maupun runtime) dapat dihapus atau di-reset dari UI.
- Chat manual tentang step gagal menawarkan tombol **Terapkan ke StepCard** bila respons memuat blok Python yang valid.

## Verifikasi

- Reproduksi awal dilakukan manual di GUI pada project uji `C:\Users\Administrator\AppData\Local\Temp\opencode\tick951-ux-test.mlflow`.
- Implementasi selesai dan di-commit di `0ebbb68` (`fix(pipeline): resolve TICK-951/962 UX and chat apply bugs`).
- Uji GUI dikonfirmasi pengguna aman pada 2026-12-24.
- Tes otomatis tidak dijalankan ulang pada sesi pembaruan vault ini; klaim lulus otomatis tidak dibuat.
