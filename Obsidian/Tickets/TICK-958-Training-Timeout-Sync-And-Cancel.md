# TICK-958 — Sinkronisasi Timeout Training/Eksekusi & Cancel/Interrupt Manual (Kernel + AI)

**Status:** ✅ Selesai — commit `2710505` (2026-12-15); verifikasi desktop dikonfirmasi pengguna 2026-12-18  
**Prioritas:** High  
**Domain:** Python Engine / Rust Backend / Frontend UI  
**Tanggal dibuat:** 2026-12-15  
**Dependency:** Terkait `ADHOC-031`, [[TICK-959-Consolidate-Five-Core-Algorithms]] (multi-model 5 algoritma inti dalam satu pipeline).

## Tujuan

Menyelaraskan batas timeout eksekusi training antara kernel Jupyter Python dan HTTP client sidecar Rust agar pelatihan multi-model (termasuk 5 algoritma sekaligus pada dataset menengah–besar) tidak terputus prematur, serta menyediakan tombol **Batalkan / Hentikan** manual bagi pengguna yang dapat membatalkan **seluruh 3 fase aktif step**:
1. **Fase AI Code Generation & Parameter Review** (`prepare_step_code` & `parameter_review::review` pada `cmd_run_step`),
2. **Fase Eksekusi Kernel Python** (`execute_step_script` / `rerun::execute` pada `cmd_run_step`), dan
3. **Fase Regenerasi Teknik / Parameter** (`cmd_regenerate_step` pada `StepCardSkeleton` / `regenerateStep`),

dengan pembatalan koneksi HTTP AI yang instan, pelepasan lock `workspace_operation` bersih, dan rollback state kernel/DB yang aman.

## Latar Masalah (Hasil Audit Kode)

1. **Ketidaksinkronan timeout Python vs Rust:**
   - `ExecutionPolicy` (`python-engine/core/execution_policy.py:22-23`) sudah mendefinisikan `cell_timeout_seconds = 90` dan `training_timeout_seconds = 180` (env `JUPYTER_TRAINING_TIMEOUT_SECONDS`).
   - Namun `JupyterKernelAdapter.execute()` (`python-engine/core/jupyter_kernel_adapter.py:309`) saat ini selalu memakai `self._policy.cell_timeout_seconds` (**90 detik**); `training_timeout_seconds` belum terhubung ke jalur eksekusi step.
   - Di sisi Rust, `PythonSidecarClient` (`src-tauri/src/sidecar/client.rs:32`) memakai satu `reqwest::Client` dengan batas **120 detik** untuk seluruh request, termasuk `/train` dan `/session/{id}/execute`. Jika training berjalan > 120 detik, HTTP client Rust memutus koneksi sebelum sidecar sempat mengembalikan status `EXECUTION_TIMEOUT` dan informasi rollback.
2. **Belum ada mekanisme Cancel/Interrupt manual lintas fase (AI & Kernel):**
   - `JupyterKernelAdapter.interrupt()` (`python-engine/core/jupyter_kernel_adapter.py:444`) dan `_recover_timeout()` sudah tersedia di lapisan kernel Python, tetapi belum diekspos ke router FastAPI (`python-engine/routers/session.py`), belum ada Tauri command pembatalan, dan belum ada tombol batal di UI saat step berjalan.
   - Saat step masih berada di fase AI (`prepare_step_code → router.route`, `parameter_review::review`) atau fase regenerasi teknik (`cmd_regenerate_step → router.route`), kernel Python belum berjalan sehingga interrupt kernel saja tidak menghentikan panggilan AI yang lambat atau macet.
3. **Kebutuhan multi-model 5 kandidat:**
   - Melatih 5 model dengan 5-Fold Cross-Validation berarti 25 kali fit + 1 kali fit final. Pada dataset > 5.000 baris atau fitur teks TF-IDF berdimensi tinggi, model seperti `SVC` dan `MLPClassifier` mudah melampaui 90–120 detik.

## Ruang Lingkup

### 1. Sinkronisasi & Peningkatan Timeout End-to-End

- **Python (`python-engine/core/execution_policy.py`, `jupyter_kernel_adapter.py`, `engine.py`, `routers/session.py`, `models/session_schemas.py`):**
  - Naikkan default `training_timeout_seconds` dari `180` menjadi **300 detik** (tetap dapat dikonfigurasi via `JUPYTER_TRAINING_TIMEOUT_SECONDS`).
  - Teruskan `step_type` (atau mode eksekusi `cell` vs `training`) pada `ExecuteStepRequest` agar `JupyterKernelAdapter.execute()` memilih:
    - `self._policy.training_timeout_seconds` untuk step `training`, `model_training`, `model_comparison`, `hyperparameter_tuning`.
    - `self._policy.cell_timeout_seconds` (90 detik) untuk step preprocessing/visualisasi biasa.
  - Batas timeout tetap dimiliki server (`ExecutionPolicy`), bukan input bebas dari UI.
- **Rust (`src-tauri/src/sidecar/client.rs`, `src-tauri/src/commands/pipeline/execution.rs`):**
  - Pisahkan atau konfigurasikan timeout per-request untuk operasi berat (`execute_step` khusus step training/comparison dan `train_model`) agar **selalu lebih besar** dari `training_timeout_seconds` Python (mis. `training_timeout + 30` detik = default **330 detik** atau **360 detik**, selaras dengan env `JUPYTER_TRAINING_TIMEOUT_SECONDS` bila di-override).
  - Operasi ringan (`ping`, `health`, `preview`, `validate`, `interrupt`) tetap memakai timeout pendek agar kegagalan sidecar tetap terdeteksi cepat.

### 2. Cancel / Interrupt Manual untuk Kernel & Panggilan AI (End-to-End)

- **Registry Sinyal Cancel Per-Step di Rust (`src-tauri/src/state.rs` & modul helper baru bila diperlukan):**
  - Tambah registry pembatalan ringan per `step_id` di `AppState` tanpa menambah crate eksternal (gunakan `tokio::sync::watch` atau `tokio::sync::Notify` dari `tokio = { features = ["full"] }` yang sudah ada di `Cargo.toml`).
  - Registry ini memakai mutex pendek terpisah dari `workspace_operation`, sehingga `cmd_cancel_step_execution(step_id)` dapat segera menembakkan sinyal batal saat `cmd_run_step` atau `cmd_regenerate_step` sedang memegang `workspace_operation`.
  - Pastikan guard RAII / cleanup selalu menghapus entri `step_id` dari registry saat operasi selesai, error, atau dibatalkan (tidak ada kebocoran state).
- **Pembatalan Fase AI di `cmd_run_step` (`src-tauri/src/commands/pipeline/execution.rs`):**
  - Bungkus `prepare_step_code(...)` dan `parameter_review::review(...)` dengan `tokio::select!` terhadap sinyal cancel `step_id`.
  - Jika dibatalkan saat AI sedang merespons, future `reqwest` langsung di-drop (memutus koneksi TCP/HTTP ke provider AI), lock `workspace_operation` langsung terlepas, eksekusi kernel tidak dimulai, dan status step di DB dikembalikan ke status aman sebelumnya (bukan `running` / bukan crash palsu, serta tidak menimpa `generated_script` lama yang valid).
  - Kembalikan hasil/error terstruktur dengan penanda `EXECUTION_CANCELLED`.
- **Pembatalan Fase Regenerasi Teknik di `cmd_regenerate_step` (`src-tauri/src/commands/pipeline/step_mutation.rs`):**
  - Gunakan registry cancel `step_id` yang sama dan bungkus panggilan `router.route(...)` dengan `tokio::select!`.
  - Jika dibatalkan, future `reqwest` di-drop seketika, skrip & parameter lama di DB tidak diubah, lock `workspace_operation` langsung terlepas, dan kembalikan error/status `EXECUTION_CANCELLED`.
- **Pembatalan Fase Eksekusi Kernel Python (`python-engine/routers/session.py`, `core/engine.py`, `core/jupyter_kernel_adapter.py`, `src-tauri/src/sidecar/client.rs`, `execution.rs`):**
  - Ekspos endpoint `POST /session/{session_id}/interrupt` di `python-engine/routers/session.py` → `ExecutionEngine.interrupt_session(session_id)` → `JupyterKernelAdapter.cancel_active_execution()`.
  - Alur interrupt kernel: kirim `interrupt_kernel()`, tunggu idle selama `interrupt_grace_seconds`, lalu jalankan `_restore_checkpoint()` agar `df` dan artifact terdaftar kembali ke kondisi sebelum step dibatalkan; bila kernel tidak merespons, fallback ke restart + replay manifest seperti `_recover_timeout()`.
  - Kembalikan `error_code = "EXECUTION_CANCELLED"` (dibedakan dari `EXECUTION_TIMEOUT`) dengan metadata `rollback` dan `kernel_action`.
  - Di Rust, `cmd_cancel_step_execution(step_id)`:
    1. Selalu menembakkan sinyal cancel pada registry `step_id` (menghentikan fase AI generate / parameter review / regenerate seketika).
    2. Jika ada `python_session_id` aktif dan eksekusi kernel sedang berlangsung untuk `step_id` tersebut, memanggil `PythonSidecarClient::interrupt_session(&session_id)` memakai client timeout pendek.
    3. Terdaftar di `src-tauri/src/commands/registry.rs`.
  - Pastikan diagnostik (`diagnostics/models.rs` / `execution.rs`) tidak mengklasifikasikan cancel manual sebagai crash/incident AI error.
- **Frontend UI (`src/features/pipeline/components/step-card/`, `StepCardSkeleton`, `src/stores/pipeline/`):**
  - Tampilkan tombol **Hentikan** / **Batalkan** (dan indikator sedang menghentikan) pada:
    1. State loading `StepCard` saat `runStep` berjalan (baik fase AI generate maupun fase eksekusi kernel), dan
    2. State loading `StepCardSkeleton` saat `regenerateStep` berjalan.
  - Gunakan primitive `Button` dan ikon React Icons sesuai `DESIGN.md`.
  - Setelah pembatalan selesai, kembalikan `StepCard` / `StepCardSkeleton` ke state semula yang siap dijalankan ulang (tidak macet di loading, tidak menampilkan error merah palsu), dengan notifikasi/status ringkas bahwa proses dibatalkan pengguna.

## Di Luar Ruang Lingkup

- Menghapus batas timeout sepenuhnya (dilarang demi mencegah infinite loop, UI hang, dan kebocoran CPU/RAM).
- Mengubah daftar algoritma yang didukung (dikerjakan di [[TICK-959-Consolidate-Five-Core-Algorithms]]).
- Pembatalan billing token sisi server provider AI untuk prompt yang sudah terlanjur terkirim pada request non-streaming (secara protokol HTTP, memutus koneksi menghentikan tunggu & stream klien seketika, sedangkan akuntansi token sisi server bergantung pada provider).
- Pembatalan panggilan AI di luar `StepCard` (seperti Chat panel atau Objective Interview).
- Pembatalan mid-flight untuk endpoint stateless `/train` (`run_in_threadpool`) bila masih memakai thread Python non-interruptible; fokus utama cancel manual adalah jalur step pipeline (`cmd_run_step` dan `cmd_regenerate_step`).

## Acceptance Criteria

1. `JupyterKernelAdapter.execute()` memakai `training_timeout_seconds` (default 300 detik) untuk step `training`/`model_training`/`model_comparison`/`hyperparameter_tuning` dan `cell_timeout_seconds` (90 detik) untuk step lain.
2. Timeout HTTP `PythonSidecarClient` untuk eksekusi step training dan `/train` lebih panjang dari `training_timeout_seconds` Python (selaras jika env `JUPYTER_TRAINING_TIMEOUT_SECONDS` diubah), sehingga timeout selalu menghasilkan respons terstruktur `EXECUTION_TIMEOUT` dari sidecar (bukan pemutusan socket HTTP prematur dari Rust).
3. `POST /session/{session_id}/interrupt` berhasil menghentikan kode yang sedang berjalan di kernel nyata, mengembalikan `EXECUTION_CANCELLED`, dan memulihkan checkpoint `df` sebelumnya tanpa merusak sesi.
4. Memanggil `cmd_cancel_step_execution(step_id)` saat `cmd_run_step` berada di fase AI (`prepare_step_code` / `parameter_review::review`) langsung membatalkan future HTTP AI, melepas lock `workspace_operation`, mengembalikan `EXECUTION_CANCELLED`, tidak menjalankan kernel, dan memulihkan status step sebelumnya di DB.
5. Memanggil `cmd_cancel_step_execution(step_id)` saat `cmd_regenerate_step` sedang menunggu respons AI langsung membatalkan future HTTP AI, melepas lock `workspace_operation`, mengembalikan `EXECUTION_CANCELLED`, dan menjaga skrip/parameter lama di DB tetap utuh.
6. Tombol **Hentikan** tampil dan berfungsi di UI baik pada loading `StepCard` (AI generate & eksekusi kernel) maupun `StepCardSkeleton` (`regenerateStep`), tanpa deadlock lock workspace atau state UI yang macet.
7. Jika kernel tidak berhenti dalam `interrupt_grace_seconds`, mekanisme fallback restart + replay memulihkan sesi dengan aman.
8. Seluruh tes otomatis Python (`pytest`), Rust (`cargo test --lib`), dan Frontend (`npx tsc --noEmit`, `npm test`) lulus, termasuk tes baru untuk timeout sync, cancel fase AI (`cmd_run_step` & `cmd_regenerate_step`), dan cancel fase kernel.

## Catatan Teknis

- Titik kode utama:
  - `python-engine/core/execution_policy.py`
  - `python-engine/core/jupyter_kernel_adapter.py` (`execute`, `interrupt`, `_recover_timeout`, `_restore_checkpoint`)
  - `python-engine/core/engine.py`, `python-engine/routers/session.py`, `python-engine/models/session_schemas.py`
  - `src-tauri/src/state.rs`
  - `src-tauri/src/sidecar/client.rs`
  - `src-tauri/src/commands/pipeline/execution.rs`, `src-tauri/src/commands/pipeline/step_mutation.rs`, `src-tauri/src/commands/registry.rs`
  - `src/features/pipeline/components/step-card/` (`StepCard`, `StepCardSkeleton`, `StepActionBar`), `src/stores/pipeline/`
- **Perhatian khusus concurrency:**
  - `JupyterKernelAdapter` menjalankan eksekusi di `asyncio.to_thread(...)`. Pastikan `interrupt()` aman dipanggil dari thread lain saat `execute()` sedang menunggu `iopub`/`shell` (hindari menahan mutex yang sama dengan loop tunggu pesan eksekusi).
  - Jangan membuat `cmd_cancel_step_execution` memanggil `state.workspace_operation()` karena lock tersebut sedang dipegang oleh operasi yang hendak dibatalkan.
  - Perhatikan juga race condition saat user mengklik Stop tepat di batas transisi antara `prepare_step_code` selesai dan `execute_step_script` mulai: cek flag cancelled sebelum masuk ke `execute_step_script` (dan bila sudah masuk kernel, sinyal cancel juga memicu `interrupt_session`).
- **Tidak menambah dependency Rust/Python/JS baru** dan **tidak mengubah nama command Tauri lama**; penambahan `cmd_cancel_step_execution` bersifat aditif.

## Hasil Implementasi (2026-12-15, commit `2710505`)

Dikerjakan via worker OpenCode (`dispatch: ctx_c1ba0da10b2b`):

- **Python Engine:**
  - `python-engine/core/execution_policy.py`: default `training_timeout_seconds` dinaikkan `180` → `300` detik (tetap mendukung env `JUPYTER_TRAINING_TIMEOUT_SECONDS`).
  - `python-engine/core/jupyter_message_collector.py`: menambah `ExecutionCancelled` & `abort_check` pada loop tunggu pesan/reply.
  - `python-engine/core/jupyter_kernel_adapter.py`: pemilihan timeout berbasis `step_type`, `cancel_active_execution()` thread-safe, rollback checkpoint + fallback restart, dan respons `EXECUTION_CANCELLED` dengan `kernel_action` + `rollback`.
  - `python-engine/core/stateful_execution.py`, `session_manager.py`, `engine.py`, `models/session_schemas.py`, `routers/session.py`: wiring `step_type` pada `ExecuteStepRequest`, endpoint `POST /session/{id}/interrupt`, normalisasi `kernel_action` khusus `EXECUTION_CANCELLED` (menjaga kontrak `test_engine.py`), dan `response_model_exclude_none=True`.
  - Tes: `test_jupyter_checkpoint_replay.py` & `test_jupyter_fastapi_integration.py` (timeout sync & cancel kernel nyata).
- **Rust Backend:**
  - `src-tauri/src/state.rs`: `StepCancelRegistry`, `StepCancelGuard` (RAII cleanup dengan `same_channel`), `kernel_active: AtomicBool`, dan `run_cancellable` (`tokio::select!`).
  - `src-tauri/src/sidecar/client.rs`: `training_client` dengan timeout `configured_training_timeout_seconds() + 30` detik (default 330s, mengikuti env `JUPYTER_TRAINING_TIMEOUT_SECONDS`), serta `interrupt_client` (30s) dan `interrupt_session()`.
  - `src-tauri/src/commands/pipeline/execution.rs`, `execution/rerun.rs`, `step_mutation.rs`, `commands/registry.rs`, `models/pipeline.rs`: pembatalan fase AI (`prepare_step_code`, `parameter_review::review`, `cmd_regenerate_step`) + fase kernel via `cmd_cancel_step_execution` (tanpa mengambil lock `workspace_operation`), pemulihan status DB/skrip lama, serta tes di `generation_tests.rs`, `state.rs`, `client.rs`, `step_mutation.rs`.
- **Frontend UI:**
  - `src/types/index.ts`, `src/stores/pipeline/types.ts`, `stepSlice.ts`, `src/features/pipeline/pipeline.service.ts`: `cancellingStepIds`, `cancelStepExecution`, pemulihan state step & toast info saat `EXECUTION_CANCELLED` (tanpa error merah palsu).
  - `src/features/pipeline/hooks/useStepCardPresenter.ts`, `StepCard.tsx`, `StepCardSkeleton.tsx`, `StepResultSection.tsx`: tombol **Hentikan** (primitive `Button` + `LuSquare`) pada loading `StepCard` dan `StepCardSkeleton`.
  - Tes: `StepCard.test.tsx`, `stepSlice.test.ts`, `pipeline.service.test.ts`.
- **Verifikasi otomatis:** `pytest python-engine/tests -q` **244 passed**, `cargo test --lib` **367 passed**, `npx tsc --noEmit` **0 error**, `npm test` **54 file / 437 passed**, `graphify update .` **OK**. Uji desktop manual belum dilakukan.

### Audit `/code-review-and-quality` & Perbaikan (2026-12-15, commit `2710505`)

- **Audit read-only** (`dispatch: ctx_5ad2e96724ad`): 3 High, 4 Medium, 2 Low/Nit.
- **Perbaikan OpenCode** (`dispatch: ctx_d855e694ae04`):
  - Cancel jalur **rerun** kini menyimpan & meng-interrupt session `temporary` aktif di `StepCancelRegistry`/`StepCancelGuard` (bukan session utama) dan tidak mempromosikan/menginvalidasi step bila dibatalkan (`state.rs`, `execution.rs`, `rerun.rs`).
  - Race condition transisi AI → kernel ditutup di Rust & Python (`execution.rs`, `jupyter_kernel_adapter.py`).
  - Cancel saat `parameter_review` memulihkan snapshot `generated_script` & provenance lama di DB (`execution.rs`, `db/pipeline_steps/provenance.rs`).
  - Margin timeout `TRAINING_TIMEOUT_MARGIN_SECONDS` dan `INTERRUPT_CLIENT_TIMEOUT_SECONDS` dinaikkan ke `120` detik (`sidecar/client.rs`).
  - Frontend `cancelStepExecution` (`stepSlice.ts`) kini memeriksa `interrupt_error` dan menampilkan toast peringatan bila ada.
  - Tes regresi baru ditambahkan untuk cancel rerun, cancel `parameter_review`, race pending-cancel Python, dan toast `interrupt_error` frontend (`test_jupyter_checkpoint_replay.py`, `generation_tests.rs`, `stepSlice.test.ts`).
- **Verifikasi pasca-perbaikan:** `pytest` **246 passed** (249 passed setelah perbaikan TICK-959), `cargo test --lib` **369 passed** (370 setelah TICK-959), `npx tsc --noEmit` **0 error**, `npm test` **438 passed** (439 setelah TICK-959), `npm run build` **OK**, `graphify update .` **OK**. Uji desktop manual belum dilakukan.

## Verifikasi

```bash
pytest python-engine/tests -q
cargo test --manifest-path src-tauri/Cargo.toml --lib
npx tsc --noEmit
npm test
```

Uji manual desktop:
1. Jalankan step `model_comparison` dengan 5 model pada dataset menengah–besar; pastikan tidak terkena timeout prematur 90s/120s.
2. Klik tombol **Hentikan** saat step masih di fase generate AI (`prepare_step_code`); pastikan loading langsung berhenti, kernel tidak berjalan, dan step bisa dijalankan ulang.
3. Klik tombol **Hentikan** saat regenerasi teknik (`StepCardSkeleton`); pastikan loading berhenti dan skrip lama tetap utuh.
4. Klik tombol **Hentikan** saat step training sedang berjalan di kernel; verifikasi eksekusi berhenti cepat, status menampilkan dibatalkan pengguna, dan preview `df` tetap utuh.
