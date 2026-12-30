# TICK-952 — Bounded Retry Validasi AST pada Generasi Kode AI (Maks. 5× Percobaan Ulang)

**Status:** Implementasi selesai di commit `9b6e8f9` (2026-12-19); lolos `/code-review-and-quality` + perbaikan OpenCode; verifikasi otomatis lulus, uji desktop/provider nyata belum
**Prioritas:** High  
**Domain:** Rust Backend / Safety Gate / Experience Memory & Benchmark  
**Tanggal dibuat:** 2026-12-07  
**Dependency:** [[TICK-936-Deterministic-Template-Renderer]] (`POST /validate` AST), [[TICK-937-Per-Step-Template-Fallback]] (provenance & fallback per-step), [[TICK-939-Experience-Evaluation-Records]] (`experience_evaluations`), [[TICK-940-Experience-Bench-Harness]] (eksperimen `ai_only` vs `memory_fallback`), [[TICK-950-Runtime-Dataset-Summary]] (`pipeline_steps.last_error`). Terkait `ADHOC-026` & Proposal Bab III.

## Tujuan

Menambahkan mekanisme *Bounded Retry* otomatis pada tahap generasi kode AI ketika skrip Python yang dihasilkan ditolak oleh *safety gate* AST (`POST /validate`), dengan batas **maksimal 5× percobaan ulang** (`MAX_AST_RETRIES = 5`, total maksimal **6 panggilan pembuatan kode** per langkah). Mekanisme ini memberi kesempatan LLM memperbaiki pelanggaran AST secara terarah tanpa pernah mengeksekusi kode tidak aman, mencatat seluruh biaya token/panggilan serta jumlah retry secara jujur, dan berlaku **identik** pada kedua kondisi eksperimen (`ai_only` dan `memory_fallback`) sesuai protokol Proposal Bab III.

## Latar Masalah

Sejak commit `582d7fc`, validator skrip di `python-engine/utils/validator.py` sudah berbasis AST (menolak impor terlarang/di luar allowlist, impor relatif, panggilan/refleksi berbahaya, dan *syntax error* sambil menyertakan nomor baris) dan `PythonSidecarClient::validate_script` (`src-tauri/src/sidecar/client.rs`, baris 216–231) sudah merangkum `reasons[].message` dari `POST /validate`. Namun pada alur generasi kode aktual saat ini:

1. `generate_step_code` di `src-tauri/src/commands/pipeline/execution.rs` (baris 493–514) hanya memanggil `router.route(TaskType::CodeGeneration, ...)` **satu kali** tanpa percobaan ulang.
2. Saat `validate_generated_script(state, &code)` (baris 509, 516–520) menolak kode, `save_generated_step` (baris 512) langsung menyimpan `generated_script = NULL` dan mengembalikan `Err("Validasi skrip AI gagal: <alasan>")`. Kekeliruan minor LLM pada generasi pertama (mis. menambahkan `import os`, pustaka di luar daftar izin, `globals()`, atau *syntax error* kecil) langsung menggagalkan langkah secara permanen.
3. Di `cmd_run_step` (`execution.rs`, baris 905–914), kegagalan `prepare_step_code` hanya mengubah `status = 'failed'` lewat `db.update_step_status(&step_id, "failed")` dan langsung `return Err(error)` **tanpa** memanggil `db.save_step_last_error(...)` (yang saat ini hanya dipanggil setelah eksekusi sidecar di `persist_step_runtime_state`, baris 1005). Akibatnya `pipeline_steps.last_error` tetap `NULL` sehingga alasan penolakan AST terakhir tidak terpersistensi di SQLite.
4. `prepare_step_code` (baris 320) dan `generate_step_code` (baris 357) menerima `track_usage: impl FnOnce(u64, u64)`, sehingga belum mendukung pelaporan pemakaian token pada lebih dari satu panggilan LLM per langkah.
5. Skema `pipeline_steps` dan `experience_evaluations` di `src-tauri/src/db/schema.rs` belum memiliki kolom `ast_retry_count`, sehingga jumlah percobaan ulang AST dan dampak token tambahannya belum dapat diaudit terpisah pada evaluasi eksperimen Bab IV.

## Ruang Lingkup & Keadilan Eksperimen

1. **Khusus kegagalan validasi AST saat generasi kode AI:**
   - Berlaku ketika `generate_step_code` menghasilkan kode yang ditolak `POST /validate` (`valid: false`) atau menghasilkan skrip kosong (`code.trim().is_empty()`).
   - **Bukan** untuk error eksekusi/runtime Python (`KeyError`, `ValueError`, traceback kernel) — perbaikan error penulisan/eksekusi kode tetap ditangani terpisah secara *Human-in-the-Loop* melalui [[TICK-951-Chat-Code-Fix-Apply-To-StepCard]].
   - **Bukan** untuk kegagalan transport/HTTP ke sidecar (`POST /validate` timeout, *connection refused*, status 5xx) atau kegagalan provider LLM (`Router9::route` mengembalikan `Err`) — kegagalan infrastruktur harus *fail-fast* tanpa membakar kuota retry AST.
   - **Bukan** untuk kegagalan validasi metadata parameter (`run_parameter_candidates`) — validasi parameter dijalankan setelah skrip dinyatakan lolos AST dan tidak memicu loop retry AST.
2. **Paritas identik antar kondisi eksperimen (`ai_only` dan `memory_fallback`):**
   - Kedua arm eksperimen menggunakan fungsi `generate_step_code` dan batas `MAX_AST_RETRIES = 5` yang **sama persis**.
   - Pada arm `memory_fallback`, langkah yang berhasil dirender dari templat terverifikasi (`render_mode = 'template'`) tidak memanggil LLM (`llm_calls = 0`, `ast_retry_count = 0`). Jika templat tidak cocok atau templat gagal `/validate` lalu jatuh ke fallback AI (`generation.rs` / `prepare_step_code`), barulah generasi kode AI tersebut memakai *bounded retry* AST yang identik dengan arm `ai_only`.
3. **Jaminan keamanan absolut (*Never Execute Rejected Code*):**
   - Kode yang belum lolos `POST /validate` tidak pernah disimpan ke `pipeline_steps.generated_script` dan tidak pernah dikirim ke `execute_step_script` / `rerun::execute`.

## Desain Teknis

### 1. Konstanta & Loop *Bounded Retry* (`src-tauri/src/commands/pipeline/execution.rs`)

- Definisikan konstanta `const MAX_AST_RETRIES: u32 = 5;` (total maksimal `1 + MAX_AST_RETRIES = 6` panggilan `TaskType::CodeGeneration` per langkah).
- Ubah parameter `track_usage` pada `prepare_step_code` (baris 320) dan `generate_step_code` (baris 357) dari `impl FnOnce(u64, u64)` menjadi `mut track_usage: impl FnMut(u64, u64)` agar setiap panggilan LLM yang berhasil dalam loop langsung memperbarui meteran token sesi (`track_usage_and_emit`).
- Pisahkan hasil validasi AST dari kegagalan transport sidecar (`src-tauri/src/sidecar/client.rs` & `execution.rs`):
  - Pada `PythonSidecarClient::validate_script` (baris 216–231) atau helper pendampingnya, bedakan secara eksplisit:
    - `Ok(())` — skrip lolos AST (`valid: true`),
    - `Rejected(String)` — `POST /validate` merespons `200 OK` dengan `valid: false` (berisi rangkuman `reasons[].message` termasuk nomor baris), atau skrip AI kosong (`"Skrip AI kosong."`),
    - `Transport(String)` — sidecar tidak terjangkau, timeout, HTTP non-2xx, atau JSON respons rusak.
  - Hanya varian `Rejected` yang masuk ke iterasi retry berikutnya; `Transport` langsung mengembalikan `Err` tanpa retry.
- Alur iterasi `for retry in 0..=MAX_AST_RETRIES`:
  1. Iterasi `0` memakai `user_prompt` awal (`pipeline/run-step.user.md`) dan `system_prompt` (`pipeline/run-step.system.md`). Iterasi `1..=5` menambahkan blok umpan balik perbaikan AST ringkas berdasarkan penolakan iterasi sebelumnya.
  2. Panggil `router.route(TaskType::CodeGeneration, &attempt_prompt, &system_prompt).await`:
     - Jika `Ok(res)`: panggil `track_usage(res.prompt_tokens, res.completion_tokens)` dan akumulasikan `res.usage` ke `provenance.usage`.
     - Jika `Err(error)`: tambahkan `FailedProviderCalls` (jika ada) ke `provenance.usage` (dengan token ditandai `None` karena panggilan gagal tidak melaporkan token), set `provenance.ast_retry_count = retry`, persist `save_generated_step(step_id, None, &provenance)`, dan kembalikan `Err(format!("AI error: {error:#}"))`.
  3. Parse output (`parse_code_response(&ai_response.content)`), lalu validasi lewat `POST /validate`:
     - **Lolos AST:** set `provenance.ast_retry_count = retry`, jalankan `run_parameter_candidates(step_type, parsed.parameters, parsed.parameter_error)`, simpan hasil lewat `save_generated_step(step_id, validated.as_ref().ok().map(|_| code.as_str()), &provenance)`, bersihkan `last_error` bila skrip tersimpan valid, dan kembalikan `Ok(PreparedStep { ... })`.
     - **Ditolak AST & `retry < MAX_AST_RETRIES`:** simpan skrip ditolak terakhir + pesan penolakan AST terakhir untuk menyusun prompt percobaan `retry + 1`.
     - **Ditolak AST & `retry == MAX_AST_RETRIES` (5× percobaan ulang habis):**
       - Set `provenance.ast_retry_count = MAX_AST_RETRIES` (`5`).
       - Simpan `generated_script = NULL` beserta seluruh akumulasi `token_input`, `token_output`, `llm_calls`, dan `ast_retry_count` melalui `save_generated_step(step_id, None, &provenance)`.
       - Simpan pesan penolakan AST terakhir ke `pipeline_steps.last_error` melalui `db.save_step_last_error(step_id, &truncate_text_bytes(&rejection_message, STDERR_TAIL_MAX_BYTES))`.
       - Kembalikan `Err(format!("Validasi skrip AI gagal setelah {MAX_AST_RETRIES}x percobaan ulang: {rejection_message}"))`.
       - Di `cmd_run_step` (baris 908–913), status step tetap diset `status = 'failed'`, tidak pernah memancarkan `"step:script_ready"`, dan tidak pernah mengeksekusi kode di sidecar.

### 2. Konteks Perbaikan Ringkas ke LLM saat Retry

Agar penggunaan token tetap efisien namun terarah, setiap percobaan ulang (`retry = 1..=5`) **hanya** mengirim konteks ringkas dari kegagalan terakhir (tidak menumpuk seluruh riwayat skrip yang gagal sebelumnya):

- **Nomor percobaan:** `Percobaan perbaikan AST ke-{retry} dari 5`.
- **Skrip yang ditolak:** blok kode Python dari percobaan sebelumnya (dengan nomor baris agar cocok dengan nomor baris pelanggaran, dipangkas aman bila melebihi batas byte wajar).
- **Alasan + nomor baris pelanggaran dari `POST /validate`:** teks `reasons[].message` persis dari sidecar (mis. `Impor 'os' tidak diizinkan (baris 2).`, `Impor 'torch' di luar daftar yang diizinkan (baris 1).`, `Pemanggilan 'globals' tidak diizinkan (baris 4).`).
- **Pengingat daftar izin impor (*allowlist*):** dikirim dinamis dari `allowed_imports` pada respons `POST /validate` (sumber tunggal `ALLOWED_IMPORTS` di `python-engine/utils/validator.py`, sinkron dengan `library_catalog.py`), mis. `pandas`, `numpy`, `sklearn`, `matplotlib`, `seaborn`, `scipy`, `math`, `json`, `warnings`, dst.
  disertai larangan singkat untuk impor relatif serta pemanggilan/refleksi terlarang (`eval`, `exec`, `compile`, `__import__`, `open`, `globals`, `locals`, `__builtins__`, `__globals__`, `__subclasses__`).
- Instruksi tegas agar tetap mengembalikan format JSON valid (`explanation`, `code`, `parameters`) sesuai `pipeline/run-step.system.md`.

### 3. Akumulasi Token & Panggilan Jujur (`src-tauri/src/models/token.rs` & `pipeline.rs`)

- Tambahkan method `ProviderUsage::accumulate(&mut self, other: ProviderUsage)` di `src-tauri/src/models/token.rs` (baris 31–36):
  - Jika `self.calls == 0`: ambil langsung `other`.
  - Jika `other.calls == 0`: pertahankan `self`.
  - Jika keduanya `> 0`:
    - `self.calls = self.calls.saturating_add(other.calls);`
    - `self.input = self.input.zip(other.input).map(|(a, b)| a.saturating_add(b));`
    - `self.output = self.output.zip(other.output).map(|(a, b)| a.saturating_add(b));`
  - Prinsip kejujuran (konsisten dengan `TICK-939` dan `record_parameter_review` di `provenance.rs` baris 108–110): apabila **ada satu saja** panggilan yang tidak melaporkan token (`None`) atau gagal di provider (`FailedProviderCalls`), total `token_input`/`token_output` disimpan sebagai `NULL` (tidak pernah diisi `0` sintetis), sementara `llm_calls` tetap menjumlahkan seluruh panggilan nyata yang terjadi.
- Tambahkan field `pub ast_retry_count: u32` (default `0`) pada `StepProvenance` di `src-tauri/src/models/pipeline.rs` (baris 350–356).

### 4. Skema Aditif & Persistensi SQLite (`src-tauri/src/db/`)

- **`src-tauri/src/db/schema.rs`:**
  - Tambahkan kolom `ast_retry_count INTEGER NOT NULL DEFAULT 0` pada `CREATE TABLE IF NOT EXISTS pipeline_steps` (setelah `llm_calls`, baris 39).
  - Tambahkan kolom `ast_retry_count INTEGER NOT NULL DEFAULT 0` pada `CREATE TABLE IF NOT EXISTS experience_evaluations` (setelah `llm_calls`, baris 136).
- **`src-tauri/src/db/connection.rs`:**
  - Tambahkan migrasi aditif idempoten (memeriksa `pragma_table_info`) di `Database::open` untuk database eksisting:
    - `ALTER TABLE pipeline_steps ADD COLUMN ast_retry_count INTEGER NOT NULL DEFAULT 0`
    - `ALTER TABLE experience_evaluations ADD COLUMN ast_retry_count INTEGER NOT NULL DEFAULT 0`
- **`src-tauri/src/db/pipeline_steps/provenance.rs`:**
  - Perbarui `Database::save_generated_step` (baris 34–65) untuk menyimpan `ast_retry_count = ?11` (dari `provenance.ast_retry_count`) dan mengosongkan `last_error = NULL` ketika `script.is_some()` agar error AST lama tidak tertinggal setelah retry sukses.
- **`src-tauri/src/db/pipeline_steps.rs`:**
  - Perbarui `save_replacement_script` (baris 96–107) untuk mereset `ast_retry_count = 0` saat skrip diganti manual oleh pengguna (`user_edit`).
  - Manfaatkan `save_step_last_error` (baris 181–187) untuk menyimpan pesan penolakan AST terakhir ketika retry habis.
- **Keselarasan `TICK-939` & `TICK-940`:**
  - Saat `record_experience_evaluation` (`TICK-939`) dan harness `experience_bench` (`TICK-940`) merekam dan melaporkan hasil tiap arm (`ai_only` vs `memory_fallback`), seluruh `token_input`, `token_output`, `llm_calls`, dan `ast_retry_count` (termasuk dari langkah yang gagal setelah 5× retry) ikut terakumulasi ke `experience_evaluations` agar perbandingan H1 tetap jujur dan transparan.

### 5. Penyelarasan Minor Validator Python (`python-engine/`)

- **`python-engine/utils/validator.py` (baris 64–65):** saat menangkap `SyntaxError as e`, teruskan `line=e.lineno` pada `ValidationResult(is_safe=False, reason=..., line=e.lineno)` dan pastikan nomor baris tercantum jelas pada `reason` (konsisten dengan pelanggaran impor/call yang sudah menyertakan `(baris N)`).
- **`python-engine/models/validate_schemas.py` & `python-engine/routers/validate.py`:** opsional tambahkan `line: int | None = None` pada `ValidationReason` secara backward-compatible sambil mempertahankan `reasons[].message` sebagai sumber pesan utama.
- Pertahankan daftar `ALLOWED_IMPORTS` (`pandas`, `numpy`, `sklearn`, `matplotlib`, `seaborn`, `scipy`, `math`, `json`, `warnings`) sebagai sumber tunggal yang sinkron dengan pengingat prompt retry di Rust.

## Acceptance Criteria

1. **Retry berhasil dalam batas (1–5×):** Jika generasi awal ditolak `POST /validate` dan percobaan ulang ke-$k$ ($1 \le k \le 5$) lolos AST, `generate_step_code` menyimpan skrip valid di `pipeline_steps.generated_script`, mencatat `ast_retry_count = k`, `llm_calls = k + 1`, total jujur `token_input`/`token_output` dari seluruh `k + 1` panggilan, serta `last_error = NULL`.
2. **Batas ketat 5× percobaan ulang:** Jika generasi awal dan 5× percobaan ulang seluruhnya ditolak AST, loop berhenti tepat pada 6 panggilan (`llm_calls = 6`, `ast_retry_count = 5`) dan tidak pernah memicu panggilan ke-7.
3. **Kegagalan aman saat retry habis:** Setelah 5× retry gagal, `pipeline_steps.generated_script = NULL`, `pipeline_steps.status = 'failed'`, `pipeline_steps.last_error` berisi alasan penolakan AST terakhir, seluruh token/panggilan yang sudah terpakai tetap tersimpan jujur, dan sidecar eksekusi (`execute_step_script` / `execute_in_session`) **tidak pernah** dipanggil.
4. **Prompt retry ringkas & tepat sasaran:** Payload LLM pada percobaan ulang menyertakan skrip yang ditolak, alasan + nomor baris pelanggaran dari `POST /validate`, dan daftar allowlist aktual dari `allowed_imports` validator (termasuk 9 pustaka inti `pandas`, `numpy`, `sklearn`, `matplotlib`, `seaborn`, `scipy`, `math`, `json`, `warnings`) tanpa menumpuk salinan skrip dari percobaan-percobaan lebih awal.
5. **Kejujuran token parsial & live meter:** Jika salah satu panggilan tidak melaporkan token (`None`) atau gagal di provider (`FailedProviderCalls`), `llm_calls` tetap menjumlahkan semua panggilan nyata dan `token_input`/`token_output` menjadi `NULL` (tidak diganti `0`). Callback `track_usage` dipanggil pada setiap respons LLM yang berhasil.
6. **Fail-fast untuk error non-AST:** Kegagalan transport/HTTP `POST /validate` dan error provider LLM langsung gagal tanpa menghabiskan kuota retry AST; error validasi parameter (`run_parameter_candidates`) tidak memicu retry AST.
7. **Paritas dua kondisi eksperimen:** Perilaku retry dan batas 5× identik pada arm `ai_only` dan `memory_fallback`; langkah `template` yang valid tetap 0 panggilan LLM dan `ast_retry_count = 0`.
8. **Migrasi SQLite aditif:** Database lama tanpa `ast_retry_count` otomatis bermigrasi saat `Database::open` dengan default `0` pada `pipeline_steps` dan `experience_evaluations`, dan lolos uji round-trip.
9. **Isolasi dengan `TICK-951`:** Error eksekusi runtime Python di kernel tidak memicu retry AST ini dan tetap ditangani alur perbaikan chat `TICK-951`.

## Verifikasi

```bash
cargo test --manifest-path src-tauri/Cargo.toml
pytest python-engine/tests/test_script_validator.py python-engine/tests/test_validate_route.py
```

Cakupan uji wajib (unit & integrasi dengan `fake_http` di `src-tauri/src/commands/pipeline/execution/generation_tests.rs` dan `src-tauri/src/db/connection.rs`):

1. **Retry AST berhasil di percobaan ulang ke-2:** 2 respons pertama ditolak `/validate` (mis. `import os` baris 1, lalu `globals()` baris 2), respons ke-3 lolos; verifikasi request ke-2 & ke-3 memuat skrip ditolak + alasan/baris + daftar allowlist, `generated_script` tersimpan, `ast_retry_count == 2`, `llm_calls == 3`, `token_input`/`token_output` adalah jumlah ketiga panggilan, dan `last_error == None`.
2. **Retry AST habis (5× percobaan ulang gagal = 6 panggilan):** perbarui skenario `"invalid-ai"` agar memverifikasi tepat 6 panggilan ke provider & 6 ke `/validate`, `generated_script == None`, `ast_retry_count == 5`, `llm_calls == 6`, `last_error` berisi pesan penolakan AST terakhir, dan `execute_step_script` tidak pernah dipanggil.
3. **Kejujuran token parsial:** salah satu panggilan mengembalikan `usage` tanpa `completion_tokens` → `llm_calls` tetap akurat, `token_output` tersimpan `NULL` sementara `token_input` (yang selalu dilaporkan) tetap terakumulasi.
4. **Error transport sidecar (`500` / connection refused):** langsung `Err` pada percobaan pertama tanpa retry AST (`ast_retry_count == 0`, `llm_calls == 1`).
5. **Migrasi DB legacy (`connection.rs`):** buka DB lama tanpa kolom `ast_retry_count`, verifikasi kedua tabel (`pipeline_steps` dan `experience_evaluations`) memiliki default `0` dan bertahan setelah reopen.
6. **Validator Python (`test_script_validator.py` & `test_validate_route.py`):** verifikasi `SyntaxError` menyertakan nomor baris dan kontrak `POST /validate` tetap backward-compatible.

## Hasil Implementasi & Review (2026-12-19)

- Retry loop di `generate_step_code` dibatasi `MAX_AST_RETRIES = 5`; helper prompt/validasi dipisah ke `src-tauri/src/commands/pipeline/execution/ast_retry.rs`.
- `POST /validate` mengembalikan `allowed_imports` dari `ALLOWED_IMPORTS`; Rust memakai daftar dinamis tersebut untuk prompt retry (termasuk empty-script retry yang tetap menolak lokal tetapi mengambil allowlist via sidecar).
- `ScriptValidation` membedakan `Valid`/`Rejected`/`Transport`; error transport/provider fail-fast dan menyimpan `last_error` terpangkas.
- `ast_retry_count` ditambahkan aditif ke `pipeline_steps` & `experience_evaluations` (migrasi idempoten + tes round-trip legacy), diakumulasikan ke sesi/evaluasi; placeholder INSERT evaluasi dibuat berurutan `?1..?31`.
- Review `/code-review-and-quality` (Orca worker): 1 Major, 3 Minor, 1 Nit; seluruh temuan ditangani.
- Verifikasi: `cargo test --manifest-path src-tauri/Cargo.toml` **406 lulus, 0 gagal**; `python -m pytest python-engine/tests/test_script_validator.py python-engine/tests/test_validate_route.py python-engine/tests/test_library_catalog.py -q` **19 lulus**. `cargo fmt --check` gagal karena format drift lama di banyak file di luar cakupan; tidak ada reformat massal. Uji desktop/provider nyata belum.

## Di Luar Ruang Lingkup

- Perbaikan error penulisan/eksekusi runtime Python (ditangani secara *Human-in-the-Loop* oleh [[TICK-951-Chat-Code-Fix-Apply-To-StepCard]]).
- Retry otomatis pada `cmd_regenerate_step` atau `cmd_generate_custom_step_script` (dapat dipertimbangkan terpisah setelah alur utama `generate_step_code` terverifikasi).
- Perubahan kebijakan *allowlist* impor atau relaksasi aturan keamanan AST di `python-engine/utils/validator.py`.
- Eksekusi otomatis tanpa validasi AST.
