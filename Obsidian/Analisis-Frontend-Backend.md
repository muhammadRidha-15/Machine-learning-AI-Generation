# Analisis Arsitektur Frontend & Backend — MLFlow Studio

> **Tanggal Analisis:** Oktober 2026 (Update Pasca TICK-901 s/d TICK-912)  
> **Tujuan:** Dokumentasi komprehensif audit kualitas kode, arsitektur, dan backlog perbaikan untuk Frontend (React/TS), Backend (Rust/Tauri), dan Python Engine (FastAPI).

---

## 1. Ringkasan Eksekutif & Skor Evaluasi

| Layer / Domain | Skor Sebelumnya | Skor Terkini | Status | Catatan Singkat |
|---|---|---|---|---|
| **Frontend UI/UX & Design System** | 7.4 / 10 | **8.8 / 10** | ✅ Siap Skripsi & Terstandarisasi | UI primitives (`Button`, `Card`, `Badge`, `Input`, `Select`, `Modal`) lengkap (TICK-914); `ObjectiveSpecCard.tsx` (TICK-912) & `LibraryManagerModal.tsx` (TICK-919) didekomposisi; 46 JS hover direfactor ke Tailwind (TICK-916); token normalisasi & ghost token tuntas (TICK-913); penguncian variant `.dark` Tailwind v4 selesai. |
| **Rust / Tauri Backend** | 7.6 / 10 | **8.6 / 10** | ✅ Solid, Aman & Modular | Dekomposisi god file `src-tauri/src/db/memory.rs` ke modul `db/memory/` tuntas (TICK-924); proteksi API key AES-GCM mesin lokal aktif (TICK-926 / TASK-086); error boundary `Result<T, String>` konsisten; command modular & registry terpusat. |
| **Python Engine & ML Pipeline** | 8.2 / 10 | **8.9 / 10** | ✅ ML Production-Grade & Arsitektur Bersih | Dekomposisi god file `core/trainer.py` menjadi 4 modul domain (`trainer_cv`, `trainer_diagnostics`, `trainer_export`, `trainer_tuning`) dengan facade tipis 241 baris (TICK-922); layer `models/` aktif 17 skema Pydantic (TICK-921); 127/127 pytest lulus. |
| **Rata-Rata Keseluruhan** | 7.6 / 10 | **8.8 / 10** | 🚀 Siap Skripsi & Fungsional Produksi | Kualitas fungsional, integritas metodologis ML, modularitas backend/engine, dan estetika frontend telah memenuhi standar produksi desktop. |

---

## 2. Analisis Mendalam Frontend (React + TypeScript + Tailwind v4)

### A. Metrik Evaluasi

| Aspek | Skor | Temuan |
|---|---|---|
| **Design Tokens** | **9.0 / 10** | CSS variable tokens lengkap di `src/App.css`, token sage & status bg terdaftar di `@theme`, ghost tokens dieliminasi (TICK-913), penguncian `@custom-variant dark` aktif. |
| **Komponen Arsitektur** | **9.0 / 10** | Dekomposisi step-card (TICK-804), `ObjectiveSpecCard` (TICK-912), primitive UI components `src/shared/components/ui/` (TICK-914), dan dekomposisi god component `LibraryManagerModal.tsx` (TICK-919) selesai. |
| **Visual Hierarchy** | **8.5 / 10** | Tipografi Geist, layering surface, dan visualisasi vertical pipeline plan preview (TICK-912) sangat jelas dan profesional. |
| **Penggunaan Tailwind** | **9.0 / 10** | Tailwind v4 terkonfigurasi; 46 imperative JS event handlers untuk hover dieliminasi (TICK-916); utility classes deklaratif dipakai konsisten; variant dark terkunci ke class selector. |
| **Dark / Light Mode** | **9.0 / 10** | Token adaptif bekerja optimal, kontras WCAG AA terpenuhi (`#52A47E` di dark ground `#111211`), tidak ada kebocoran OS media query berkat `@custom-variant dark`. |
| **Spacing & Typography Scale** | **8.5 / 10** | Skala border-radius (`--radius-xs` s/d `--radius-lg`) terdaftar di CSS tokens, inline font arbitrer & padding acak dihapus beralih ke skala kelipatan 4px Tailwind (TICK-918). |
| **Responsivitas** | **6.5 / 10** | Desktop app layout; resizable panels ada, dialog modal mengadopsi max-width responsif (`max-w-2xl`, `max-w-4xl`). |
| **Aksesibilitas (a11y)** | **8.5 / 10** | Focus trapping cyclic (`useFocusTrap`), auto-focus & restore fokus ke pemicu (`document.activeElement`), keyboard Escape navigation di seluruh modal, atribut ARIA semantik (`role="dialog"`, `aria-modal="true"`, `aria-labelledby`) terpasang lengkap (TICK-920). |
| **Konsistensi Gaya** | **8.0 / 10** | Penyelarasan palet warm olive ke seluruh fitur, eliminasi kelas gray bawaan, dan adopsi shared UI primitives. |

### B. Temuan Kritis & Masalah Spesifik

1. **Bug Token Mapping di `src/App.css:104`** (Status: ✅ Selesai via FIX-01):
   - `--color-primary-hover` sebelumnya di-mapping ke `var(--color-primary-subtle)` alih-alih warna hover yang kontras (sudah diperbaiki ke `var(--color-primary-hover)`).
2. **Migrasi Hardcoded Hex `#3D7A5F`, Kontras Dark Mode & Token Hantu** (Status: ✅ Selesai via TICK-915 / TASK-029):
   - Seluruh 30 kemunculan langsung `#3D7A5F` di file TSX (`AiMemoryModal.tsx`, `AiMemoryDropdown.tsx`, `LibraryManagerModal.tsx`, `LibraryDropdown.tsx`, `PromptPatchReviewModal.tsx`, `PipelineHeaderActions.tsx`, `ModelComparisonStepView.tsx`, `InsertStepInlineButton.tsx`) serta status colors (`#DC2626`, `#C17D3C`) telah berhasil dimigrasikan ke CSS token `var(--color-primary)`, `var(--color-error)`, `var(--color-warning)`, atau Tailwind utility class `text-primary`.
   - **Adaptasi Dark Mode Pulih**: Pada dark mode, warna primary beralih dinamis ke `#52A47E` (kontras WCAG AA tinggi di atas background gelap `#111211`), teks dan aksen tidak lagi tenggelam di layar gelap.
   - **Eliminasi Fallback Hex Statis & Ghost Token**: Fallback hex pada `var(--color-primary, #3D7A5F)` dihapus; ghost token `var(--color-sage-bg)` dimigrasikan ke `var(--color-primary-subtle)`; dan hover hex `hover:bg-[#32644e]` dimigrasikan ke `var(--color-primary-hover)`.
3. **Pustaka Primitive Component Library & Standarisasi UI** (Status: ✅ Selesai via TICK-914 / TASK-028):
   - Pustaka komponen atomik dibangun di `src/shared/components/ui/`: `Button.tsx`, `Input.tsx`, `Select.tsx`, `Card.tsx`, `Badge.tsx`, dan compound `Modal.tsx`.
   - Menggantikan helper style inline `src/shared/styles/helpers.ts` dengan utility class Tailwind v4 deklaratif dan theme tokens.
   - Seluruh modal mengadopsi compound `Modal` dengan portal `#root`, backdrop blur, scroll locking, dan focus trapping terpusat.
4. **46 Imperative Hover Handlers via Event JS (Anti-Pattern)** (Status: ✅ Selesai via TICK-916 / TASK-030):
   - Sebanyak 46 penggunaan imperative `onMouseEnter` / `onMouseLeave` dengan mutasi DOM langsung `e.currentTarget.style.*` di 6 file navigasi dan toolbar (`ActivityBar.tsx`, `SidebarHeader.tsx`, `MenuBar.tsx`, `StepActionBar.tsx`, `StepCascadeDialog.tsx`, `LibraryDropdown.tsx`) berhasil digantikan sepenuhnya oleh utility class Tailwind CSS deklaratif (`hover:bg-surface-raised`, `hover:text-text-primary`, `hover:opacity-90`, `hover:bg-surface`).
   - Handler logika bisnis tooltip di `PipelineToolbar.tsx` (`setActiveTooltip`) dan menu toggle di `MenuBar.tsx` (`setActiveMenu`) tetap dipertahankan.
   - Eliminasi re-render overhead dan penghapusan total stuck hover state saat pergerakan mouse cepat atau parent re-render. Selesai pada commit `1bf9ac3`.
5. **Dekomposisi God Component `ObjectiveSpecCard.tsx`** (Status: ✅ Selesai via TICK-912):
   - `ObjectiveSpecCard.tsx` yang sebelumnya mencapai 783 baris berhasil dirampingkan menjadi **260 baris** dengan delegasi 6 sub-komponen modular di folder `src/features/objective/components/spec-card/` (`ObjectiveSpecHeader`, `AlgorithmSelectionGrid`, `TrainingStrategySection`, `PipelinePlanPreview`, `formatters.ts`, `index.ts`).
6. **Dekomposisi God Component `LibraryManagerModal.tsx`** (Status: ✅ Selesai via TICK-919 / TASK-038):
   - `LibraryManagerModal.tsx` yang sebelumnya 679 baris berhasil dirampingkan menjadi orchestrator tab tipis **175 baris** dengan ekstraksi ke 3 sub-komponen: `PackageListSection.tsx`, `PackageInstallSection.tsx`, dan `CustomStepLibrarySection.tsx`.
7. **Tabrakan Palet: Tailwind Default Cool Gray vs Theme Warm Olive** (Status: ✅ Selesai via TICK-917 / TASK-031 & TASK-033):
   - Seluruh 16 baris (~26 kelas) generic cool slate/gray (`gray-*`, `slate-*`) di `PromptPatchReviewModal.tsx` telah dimigrasikan ke semantic tokens warm olive (`var(--color-surface)`, `var(--color-surface-subtle)`, `var(--color-surface-raised)`, `var(--color-border)`, `var(--color-text-*)`, `var(--color-sage)`).
   - `ModelEvaluationDashboard.tsx` telah diaudit dan terverifikasi bersih dari kelas gray/slate.
   - Follow-up TASK-033: migrasi kelas generic neutral `stone-*` di `MetricCard.tsx` (`text-stone-500` -> `var(--color-text-tertiary)`, hover border -> `var(--color-primary)`) dan `ConfusionMatrixHeatmap.tsx` (hover tooltip `stone-900`/`stone-100` -> `var(--color-surface-raised)` & `var(--color-text-primary)`).
   - Integritas estetika instrumen presisi pulih; tidak ada lagi tabrakan visual antara cool slate kebiruan dengan latar belakang warm olive neutral (`#111211` / `#1A1D1B`).
8. **Skala Typography, Spacing, & Border Radius Terstandar** (Status: ✅ Selesai via TICK-918 / TASK-034):
   - Skala border-radius (`--radius-xs` s/d `--radius-lg`) terdaftar baku di `src/App.css`.
   - Font size acak di inline style digantikan skala baku Tailwind (`text-[10px]`, `text-xs`, `text-sm`, `text-base`, `text-lg`).
   - Padding & margin distandarisasi ke kelipatan 4px Tailwind (`p-1` s/d `p-6`).

---

## 3. Analisis Mendalam Backend (Rust + Tauri v2)

### A. Metrik Evaluasi

| Aspek | Skor | Temuan |
|---|---|---|
| **Code Organization** | **9.0 / 10** | Pemisahan layer sangat rapi: `commands/` modular, `db/memory/` modular (TICK-924), `security/encryption.rs` aktif. |
| **Error Handling** | **8.0 / 10** | Pola `Result<T, String>` konsisten di IPC boundary; unwrap rawan panic di `self_learning.rs` sudah diperbaiki (RUST-01). |
| **Command Design** | **8.5 / 10** | Dekomposisi commands pipeline (`upload.rs`, `planning.rs`, `execution.rs`, `decisions.rs`, `algorithm.rs`) dan registrasi terpusat. |
| **Database Layer** | **8.0 / 10** | Query parameterized aman, modul `db/memory/` terpecah modular 6 domain, WAL checkpoint connection pooling aktif. |
| **State Management** | **8.5 / 10** | `WorkspaceSession` merupakan implementasi *deep module* terbaik dengan transaction safety dan step rollback. |
| **Keamanan (Security)** | **8.5 / 10** | Kredensial AI dienkripsi di SQLite menggunakan AES-256-GCM berbasis mesin lokal (`security/encryption.rs`). |
| **Kepatuhan Rules** | **7.5 / 10** | Sebagian besar helper internal mengadopsi `pub(crate)` dan command boundary aman. |

### B. Temuan Kritis & Masalah Spesifik

1. **Unsafe `.unwrap()` di `src-tauri/src/ai/memory/self_learning.rs:181`** (Status: ✅ Selesai via RUST-01):
   - Sebelumnya memicu risiko panic: `let script = step.generated_script.as_ref().unwrap();`. Telah diganti dengan safe pattern match: `let Some(script) = step.generated_script.as_deref().filter(|s| !s.trim().is_empty()) else { continue; };`.
2. **Enkripsi API Keys di SQLite** (Status: ✅ Selesai via TICK-926 / TASK-086):
   - Tabel `ai_config` menyimpan API key terenkripsi AES-256-GCM dengan prefix `enc:v1:<base64>` yang diisolasi per mesin lokal. Key plaintext lama termigrasi otomatis saat save berikutnya.
3. **Deadlock / Concurrency Risk pada Async IPC Handlers**:
   - `AppState` (`src-tauri/src/state.rs`) menggunakan `std::sync::Mutex` alih-alih `tokio::sync::Mutex`. Menahan lock `std::sync::MutexGuard` melintasi titik `.await` berisiko memblokir worker thread Tokio.
4. **Dekomposisi God File `src-tauri/src/db/memory.rs`** (Status: ✅ Selesai via TICK-924):
   - Telah didekomposisi ke folder modular `src-tauri/src/db/memory/` menjadi 6 domain: `episodic.rs`, `procedural.rs`, `failures.rs`, `patches.rs`, `chat.rs`, dan `stats.rs` dengan re-export via `mod.rs`.
5. **Kurangnya Enkapsulasi Visibilitas**:
   - Sebagian helper internal masih dalam proses penyelarasan ke `pub(crate)`.

---

## 4. Analisis Mendalam Python Engine (FastAPI Sidecar)

### A. Metrik Evaluasi

| Aspek | Skor | Temuan |
|---|---|---|
| **Code Organization** | **9.0 / 10** | Struktur `core/`, `routers/`, `utils/` rapi; folder `models/` aktif; `core/trainer.py` terpecah modular ke 4 domain modules (TICK-922). |
| **API Design** | **7.5 / 10** | Duplikasi mount router dibersihkan (FIX-02); endpoint RESTful kanonikal; schema terpusat. |
| **Keamanan & Sandboxing** | **8.5 / 10** | Whitelist `__builtins__` ketat, proteksi AST, dan pembatasan `__import__` runtime berhasil diterapkan (SEC-01 / TICK-902). |
| **ML Pipeline Engineering** | **9.0 / 10** | **Sangat Unggul**: sklearn `Pipeline` + `ColumnTransformer` zero data leakage (TICK-901), multi-model CV (TICK-904), hyperparameter tuning (TICK-905), permutation importance (TICK-906), quality warnings (TICK-907), reproducible script export (TICK-908), statistical column advisor (TICK-910), regression test suite (TICK-909). |
| **Error Handling** | **8.0 / 10** | `HTTPException` konsisten, penanganan fallback delimitasi CSV dan encoding sangat robust. |
| **Data Validation** | **8.5 / 10** | Seluruh 17 skema Pydantic terpusat di `python-engine/models/`; 0 deklarasi BaseModel inline di routers; validasi input tipe data kuat (TICK-921). |
| **Kualitas Kode (Maintainability)**| **8.5 / 10** | `core/trainer.py` didekomposisi dari 1076 baris menjadi facade 241 baris + 4 modul domain spesialis (TICK-922). |
| **Performa & Asinkronitas** | **6.5 / 10** | Endpoint `async def` menjalankan komputasi berat (CPU-bound) scikit-learn secara sinkron di main event loop (backlog TICK-923). |

### B. Temuan Kritis & Masalah Spesifik

1. **Stateful Execution Security** (Status: ✅ Selesai):
   - AST validator dan import allowlist memblokir kode terlarang sebelum dispatch ke kernel Jupyter; route stateless tetap memakai subprocess sandbox.
2. **Duplikasi Router Mount di `python-engine/main.py`** (Status: ✅ Selesai via FIX-02):
   - Mount router telah dibersihkan secara kanonikal: `/profile`, `/execute`, `/session`, `/trainer`, `/plots`, `/packages`.
3. **Dekomposisi God File `python-engine/core/trainer.py`** (Status: ✅ Selesai via TICK-922):
   - File monolitik 1076 baris didekomposisi menjadi 4 modul domain di `python-engine/core/`:
     - `trainer_cv.py` (cross-validation & multi-model comparison)
     - `trainer_tuning.py` (RandomizedSearchCV hyperparameter tuning)
     - `trainer_export.py` (reproducible script generation)
     - `trainer_diagnostics.py` (quality warnings, metrics & feature importance)
     - `trainer.py` menjadi facade tipis 241 baris yang me-reexport seluruh API publik tanpa breaking change. 127/127 pytest lulus.
4. **Blocking Event Loop pada Async Handlers**:
   - Fungsi route seperti `async def train_endpoint(...)` di `routers/trainer.py` dan profiling di `routers/profiler.py` memanggil kalkulasi berat `scikit-learn` / `pandas` secara sinkron langsung di main thread asyncio. Seharusnya didelegasikan ke threadpool via `run_in_threadpool` atau `asyncio.to_thread`.
5. **Nihil Folder `models/` & 17 Skema Pydantic Tersebar Inline di Routers** (Status: ✅ Selesai via TICK-921 / TASK-046):
   - Berhasil dibuat `python-engine/models/` dengan 6 file modul skema dan barrel export `__init__.py`. 17 skema dipindah dan seluruh router di-refactor tanpa inline BaseModel. Commit `d2c5219`, 119 unit test lulus.

---

## 5. Rencana Tindakan Perbaikan (Action Plan Backlog)

### Prioritas P0 — Kritis & Keamanan (Wajib Selesai Sebelum Rilis)
- [x] **SEC-01**: Validasi AST dan allowlist import sebelum eksekusi Python, dengan subprocess sandbox untuk route stateless.
- [x] **FIX-01**: Perbaiki bug mapping CSS token di `src/App.css:104` (`--color-primary-hover`).
- [x] **FIX-02**: Bersihkan duplikasi mount router di `python-engine/main.py`.
- [x] **RUST-01**: Tangani `unwrap()` rawan panic di `src-tauri/src/ai/memory/self_learning.rs:181` dengan safe match / error propagation.

### Prioritas P1 — Kerapian Arsitektur & Modularitas (Sprint Berikutnya)
- [x] **UI-03**: Dekomposisi `src/features/objective/components/ObjectiveSpecCard.tsx` (783 baris → 260 baris, diekstrak ke 6 sub-komponen modular di `src/features/objective/components/spec-card/`) (Selesai via TICK-912).
- [x] **UI-04**: Token Normalization, Ghost Token Cleanup & Semantic Harmonization (**Tiket: TICK-913 / TASK-089**) — ✅ Selesai
  - **Tujuan**: Mencegah CSS variable resolution failure dan standarisasi token theme di `src/App.css`.
  - **Hasil**: Selesai via TASK-089. Token `--color-sage`, `--color-sage-bg`, `--color-sage-border`, `--color-surface-hover`, `--color-surface-subtle`, dan `--radius-*` terdaftar di `:root` dan `.dark`, dipetakan di `@theme`. Ghost tokens dibersihkan dan `@custom-variant dark` mengunci selector class.
- [x] **UI-01**: Bangun UI Primitive Components di `src/shared/components/ui/` (**Tiket: TICK-914**) (Selesai)
  - **Tujuan**: Menggantikan helper style inline `src/shared/styles/helpers.ts` dengan komponen atomik berbasis Tailwind v4 dan CSS tokens tanpa inline `React.CSSProperties`.
  - **Komponen Inti**:
    1. `Button.tsx`: Variants (`primary`, `secondary`, `outline`, `ghost`, `danger`), Sizes (`xs`, `sm`, `md`, `lg`), status `loading` (spinner inline), `disabled`, full width support, native focus ring.
    2. `Modal.tsx`: Compound components (`Modal.Root`, `Modal.Header`, `Modal.Body`, `Modal.Footer`), portal ke `#root` / `document.body`, standard backdrop `bg-black/60 backdrop-blur-xs`, escape key listener, scroll locking.
    3. `Card.tsx`: Kontainer surface standar (`bg-surface border border-border rounded-md shadow-xs`), variants (`default`, `interactive`, `active`).
    4. `Badge.tsx`: Pill indicators (`success`, `warning`, `error`, `info`, `neutral`, `primary`), subtle background + text contrast aman.
    5. `Input.tsx` / `Select.tsx`: Form control standar dengan border token `--color-border` dan ring focus-visible `--color-primary`, consistent height dan font scale.
  - **Acceptance Criteria**: 100% menggunakan Tailwind classes / CSS tokens; bebas dari inline `React.CSSProperties` untuk styling inti; ARIA compliant (`aria-modal`, `role="dialog"`, `aria-label`).
- [x] **UI-02**: Migrasi 30 Hardcoded Hex `#3D7A5F` & Validasi Dark Mode (**Tiket: TICK-915**) (Selesai)
  - **Tujuan**: Menghilangkan warna hex statis yang merusak adaptive theming, khususnya dark mode.
  - **Rencana Eksekusi**:
    1. Audit seluruh 30 kemunculan aktual `#3D7A5F` di folder `src/features/`.
    2. Ganti pemanggilan statis dengan `var(--color-primary)` atau utility class `text-primary`, `bg-primary`, `border-primary`.
    3. Ganti warna status hardcoded (`#C17D3C`, `#DC2626`) ke theme tokens (`--color-warning`, `--color-error`).
    4. **Verifikasi Dark Mode**: Pastikan primary switch otomatis ke `#52A47E` saat class `.dark` aktif di atas background `#111211` / `#1A1D1B` untuk memenuhi rasio kontras WCAG AA (≥ 4.5:1).
    5. **Hasil**: Selesai via TASK-029 (commit `3c0fbcf`). 0 hit `git grep` untuk hex hardcoded di `src/**/*.tsx`.
- [x] **UI-05**: Refactor 46 Imperative JS Hover Handlers ke Native Tailwind CSS (**Tiket: TICK-916**) (Selesai)
  - **Tujuan**: Mengeliminasi anti-pattern manipulasi DOM imperative via JavaScript event handler untuk hover effect.
  - **Rencana Eksekusi**:
    1. Identifikasi dan hapus seluruh handler `onMouseEnter` dan `onMouseLeave` yang memanipulasi `e.currentTarget.style.backgroundColor` di `ActivityBar.tsx`, `SidebarHeader.tsx`, `MenuBar.tsx`, `StepActionBar.tsx`, `StepCascadeDialog.tsx`, `LibraryDropdown.tsx`.
    2. Pertahankan handler bisnis tooltip di `PipelineToolbar.tsx` dan `setActiveMenu` di `MenuBar.tsx`.
    3. Gantikan dengan Tailwind utility classes deklaratif: `hover:bg-surface-raised hover:text-text-primary transition-colors duration-150 cursor-pointer`.
    4. **Hasil**: Selesai via TASK-030 (commit `1bf9ac3`). Eliminasi 46 DOM style mutations di 6 file TSX; `npx tsc --noEmit` 0 error.
- [x] **PY-02**: Ekstrak 17 Skema Pydantic Inline dari Routers ke `python-engine/models/` (**Tiket: TICK-921 / TASK-046**) — ✅ Selesai
  - **Tujuan**: Menghilangkan deklarasi BaseModel inline di routers dan menyediakan layer Pydantic models terpusat sesuai `File_Structure.md`.
  - **Hasil**: Selesai via TASK-046 (commit `d2c5219`). 17 skema diekstrak ke 6 file modul di `python-engine/models/` (`profiling_schemas.py`, `session_schemas.py`, `executor_schemas.py`, `packages_schemas.py`, `training_schemas.py`, `visualizer_schemas.py`) dan barrel export `__init__.py`. 6 file router direfaktor. 0 error LSP, 119/119 unit test pytest lolos 100%.
- [x] **PY-01**: Dekomposisi `python-engine/core/trainer.py` (1076 baris) ke dalam modul (**Tiket: TICK-922 / TASK-080**) — ✅ Selesai
  - **Tujuan**: Menghilangkan god file monolitik pada pipeline training scikit-learn.
  - **Hasil**: Selesai via TASK-080. Didekomposisi menjadi 4 modul domain spesialis:
    - `core/trainer_cv.py` (cross-validation & multi-model comparison)
    - `core/trainer_tuning.py` (RandomizedSearchCV & hyperparameter tuning)
    - `core/trainer_export.py` (pipeline introspection & script generator)
    - `core/trainer_diagnostics.py` (quality warnings, metrics, feature importance)
    - `core/trainer.py` menjadi facade tipis 241 baris. 127/127 pytest lulus.
- [x] **RUST-02**: Dekomposisi `src-tauri/src/db/memory.rs` (1095 baris) ke sub-modul di `src-tauri/src/db/memory/` (**Tiket: TICK-924 / TASK-084**) — ✅ Selesai
  - **Tujuan**: Memisahkan domain database memori menjadi modul-modul kohesif.
  - **Hasil**: Selesai via TASK-084. Terbagi menjadi `episodic.rs`, `procedural.rs`, `failures.rs`, `patches.rs`, `chat.rs`, `stats.rs`, dan re-export kanonikal via `mod.rs`.
- [x] **SEC-02**: Enkripsi API keys di SQLite menggunakan AES-256-GCM Ringan (**Tiket: TICK-926 / TASK-086**) — ✅ Selesai
  - **Tujuan**: Menghilangkan penyimpanan plaintext API key di tabel `ai_config`.
  - **Hasil**: Selesai via TASK-086. Implementasi modul `src-tauri/src/security/encryption.rs` dengan cipher AES-256-GCM, format prefix `enc:v1:<base64>`, dan machine-isolated hardware key derivasi. Key plaintext lama termigrasi secara otomatis saat save.

### Prioritas P2 — Optimasi & Polish (Post-Phase 7 / Skripsi Refinement)
- [x] **UI-06**: Eliminasi Tabrakan Palet Tailwind Cool Gray & Standarisasi Warm Olive Theme (**Tiket: TICK-917 / TASK-031 & TASK-033**) — ✅ Selesai
  - **Tujuan**: Menyelaraskan komponen yang masih menggunakan warna abu-abu bawaan Tailwind agar selaras dengan identitas instrumen presisi (warm olive).
  - **Rencana Eksekusi**:
    1. Audit dan refactor file yang memakai generic slate/gray Tailwind (`bg-gray-900`, `border-gray-800`, `border-gray-200`, `bg-white dark:bg-gray-900`, `text-gray-400`, dsb.) terutama di `PromptPatchReviewModal.tsx` dan `ModelEvaluationDashboard.tsx`.
    2. Mapping ke semantic theme tokens:
       - `bg-white dark:bg-gray-900` → `bg-surface` atau `bg-ground`
       - `border-gray-200 dark:border-gray-800` → `border-border` atau `border-border-subtle`
       - `text-gray-900 dark:text-gray-100` → `text-text-primary`
       - `text-gray-600 dark:text-gray-400` → `text-text-secondary`
    3. Verifikasi konsistensi tema: tidak ada warna cool blue-gray yang bocor ke panel atau modal. Selesai via TASK-031 dan TASK-033.
- [x] **UI-07**: Standarisasi Skala Spacing, Typography & Border Radius Scale (**Tiket: TICK-918 / TASK-034**) — ✅ Selesai
  - **Tujuan**: Mengganti nilai arbitrary piksel menjadi token terstandar yang konsisten di seluruh aplikasi.
  - **Rencana Eksekusi**:
    1. Daftarkan skala border-radius terstandar di `src/App.css`:
       - `--radius-xs: 4px`, `--radius-sm: 6px`, `--radius-md: 8px`, `--radius-lg: 12px`, `--radius-full: 9999px`.
    2. Refactor border-radius acak (6px, 10px, 14px) menjadi kelas `rounded-xs`, `rounded-sm`, `rounded-md`, `rounded-lg`.
    3. Hapus font size inline acak (9px, 11px, 13px, 15px, 18px), alihkan ke skala baku Tailwind:
       - `text-[10px]` (micro badge / mono timestamp), `text-xs` (12px, label/meta), `text-sm` (14px, default body), `text-base` (16px, subheader/card title), `text-lg` (18px, modal title).
    4. Standarisasi padding & margin ke kelipatan 4px Tailwind (`p-1` = 4px, `p-2` = 8px, `p-3` = 12px, `p-4` = 16px, `p-6` = 24px) dan hapus custom padding `14px 18px`, `10px 24px`. Selesai via commit `34d5248`.
- [x] **UI-08**: Dekomposisi `src/features/library-manager/LibraryManagerModal.tsx` (679 baris) (**Tiket: TICK-919 / TASK-038**) — ✅ Selesai
  - **Tujuan**: Merampingkan god component modal manajemen paket dan langkah custom.
  - **Rencana Eksekusi**:
    1. Ekstrak tab packages table dan pip search bar ke `PackageListSection.tsx`.
    2. Ekstrak installer view dan terminal-like log runner ke `PackageInstallSection.tsx`.
    3. Ekstrak custom step library list dan filter ke `CustomStepLibrarySection.tsx`.
    4. Rampingkan `LibraryManagerModal.tsx` menjadi orchestrator tab tipis (< 180 baris, realisasi 175 baris) mengadopsi compound `Modal` primitive. Selesai via commits `27305c7` & `8a942be`.
- [x] **A11Y-01**: Tambahkan kelengkapan ARIA roles (`role="dialog"`, `aria-modal="true"`), focus trap (`useFocusTrap`), focus restore, dan keyboard escape handlers pada seluruh modal dan dialog (**Tiket: TICK-920 / TASK-042**) — ✅ Selesai
- [ ] **PERF-01**: Bungkus panggilan training CPU-bound di Python FastAPI dengan `starlette.concurrency.run_in_threadpool` atau `asyncio.to_thread` (**Tiket: TICK-923**).
- [ ] **RUST-03**: Review Mutex di `AppState` (`std::sync::Mutex` vs `tokio::sync::Mutex`) dan ganti helper internal `pub` menjadi `pub(crate)` (**Tiket: TICK-925**).
