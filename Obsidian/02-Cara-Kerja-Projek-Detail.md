# Cara Kerja Lengkap Sistem MLFlow Studio: Arsitektur & Eksekusi End-to-End

> **Dokumen Teknis Rinci & Panduan Arsitektur Sistem**  
> **Lokasi File:** `/mnt/D/Obsidian/Project1/SkripsiML/02-Cara-Kerja-Projek-Detail.md`  
> **Status:** Referensi Kanonikal Arsitektur & Alur Eksekusi (Audited 2026-10)  
> **Stack Utama:** Tauri v2 (Rust) + React 19 / TypeScript / Zustand + Python 3.11 FastAPI Sidecar + SQLite (WAL Mode)

---

## Daftar Isi
1. [Arsitektur Sistem 3-Tier](#1-arsitektur-sistem-3-tier)
2. [Alur Kerja End-to-End (Data & Execution Lifecycle)](#2-alur-kerja-end-to-end-data--execution-lifecycle)
3. [AI Engine, Prompts & Sistem Memori Persistent](#3-ai-engine-prompts--sistem-memori-persistent)
4. [Keamanan Sandbox & Integritas Data (Zero Data Leakage)](#4-keamanan-sandbox--integritas-data-zero-data-leakage)
5. [Peta Folder & Navigasi Modul Kritis](#5-peta-folder--navigasi-modul-kritis)

---

## 1. Arsitektur Sistem 3-Tier

MLFlow Studio mengadopsi arsitektur **Desktop Multi-Tier Hibrida** yang memisahkan lapisan antarmuka pengguna, pengatur proses native, dan mesin komputasi saintifik terisolasi.

```
┌─────────────────────────────────────────────────────────────────────────────────────────┐
│                               TIER 1: FRONTEND LAYER                                    │
│   React 19 + TypeScript + Tailwind v4 + Zustand Modular Slices                          │
│   src/features/ (pipeline, objective, training, settings, ai-memory, library-manager)   │
│   Shared UI Primitives: src/shared/components/ui/ (Button, Card, Badge, Input, Modal)   │
└──────────────────────────────────────────┬──────────────────────────────────────────────┘
                                           │ Tauri IPC (invoke / listen)
                                           ▼
┌─────────────────────────────────────────────────────────────────────────────────────────┐
│                         TIER 2: NATIVE BACKEND (ORCHESTRATOR)                           │
│   Tauri v2 Shell + Rust (`src-tauri/src/`)                                              │
│   ├── AppState (db, python_client, ai_router, session)                                  │
│   ├── Command Registry (`commands/registry.rs`)                                         │
│   ├── AI Gateway & Multi-Provider Cascade (`ai/providers/router.rs`)                    │
│   ├── AES-256-GCM Machine Key Encryption (`security/encryption.rs`)                     │
│   ├── Pipeline Semantics Engine 13-Rank (`workspace/pipeline_semantics.rs`)             │
│   └── Local SQLite WAL Mode (`db/connection.rs`) + Modular Memory (`db/memory/`)        │
└──────────────────────────────────────────┬──────────────────────────────────────────────┘
                                           │ HTTP REST (127.0.0.1:47821) via reqwest
                                           ▼
┌─────────────────────────────────────────────────────────────────────────────────────────┐
│                           TIER 3: PYTHON ENGINE (SIDECAR)                               │
│   FastAPI Server (`python-engine/`)                                                     │
│   ├── SessionManager & ExecutionEngine (`core/session_manager.py`, `core/engine.py`)    │
│   ├── AST Validator (`utils/validator.py`)                                               │
│   ├── Preprocessing & Leakage Barrier (`core/profiling.py`)                             │
│   ├── Pydantic Schemas Layer (`models/`)                                                │
│   └── Modular ML Trainer (`core/trainer.py` facade, `trainer_cv`, `tuning`, `export`)   │
└─────────────────────────────────────────────────────────────────────────────────────────┘
```

### 1.1 Tier 1: Frontend (React 19 + TypeScript)
- **Role:** Menangani rendering visual, interaksi kartu pipeline, feedback streaming, visualisasi metrik, dan editor kode.
- **State Management:** Zustand terbagi menjadi slices modular (`src/stores/pipeline/`):
  - `datasetSlice.ts`: Path dan profil CSV utama, serta state awal workspace.
  - `stepSlice.ts`: Status step array (`PlannedStep[]`), dirty scripts, parameter inputs.
  - `chatSlice.ts`: Riwayat chat mentor AI, proposal script yang siap di-apply.
  - `sessionSlice.ts`: Session ID, status eksekusi (`idle`, `running`, `paused`, `error`).
- **Domain Service:** `src/features/pipeline/pipeline.service.ts` (`PipelineOrchestrator`) merangkum seluruh siklus dispatching Tauri IPC tanpa mencemari komponen UI dengan logika retry atau cascade rerun.
- **Komunikasi IPC:** Seluruh pemanggilan Tauri melewati wrapper aman `src/shared/utils/tauri.ts` (`tauriInvoke`) dengan proteksi fallback saat berjalan di luar desktop web environment.

### 1.2 Tier 2: Native Backend (Tauri v2 + Rust)
- **Role:** Koordinator pusat (orchestrator), penegak otorisasi, pengelola koneksi SQLite lokal, klien AI multi-provider, dan supervisor proses sidecar Python.
- **Struktur State (`AppState` di `src-tauri/src/state.rs`):**
  ```rust
  pub struct AppState {
      pub db: Arc<Mutex<Database>>,
      pub python_client: Arc<PythonSidecarClient>,
      pub ai_router: Arc<Mutex<Router9>>,
      pub session: WorkspaceSession,
  }
  ```
- **Database Layer (`src-tauri/src/db/`):**
  - Menggunakan `rusqlite` dengan engine SQLite embedded.
  - Mode journal: **WAL (Write-Ahead Logging)** dengan auto checkpointing `PRAGMA wal_checkpoint(TRUNCATE)` pada trait `Drop` (`db/connection.rs`).
  - Thread-safe connection pooling menggunakan `Arc<Mutex<Database>>`.
- **Sidecar Client (`src-tauri/src/sidecar/client.rs`):**
  - Klien HTTP berbasis `reqwest::Client` dengan timeout adaptif (30 detik untuk step normal, 120 detik untuk training model).
  - Mengarahkan request ke alamat `http://127.0.0.1:47821`.

### 1.3 Tier 3: Python Engine (FastAPI Sidecar)
- **Role:** Komputasi data science intensif, eksekusi Python dinamis berbasis sandbox RAM, kalkulasi profil dataset, pelatihan model Scikit-Learn/XGBoost, dan rendering visualisasi Matplotlib/Seaborn.
- **Komponen Inti:**
  - `SessionManager` (`core/session_manager.py`): Mengelola siklus hidup kernel in-memory berdasarkan `session_id`, thread background auto-cleanup sesi idle (default 30 menit).
  - `ExecutionEngine` (`core/engine.py`): Facade tingkat tinggi orkestrasi sesi, eksekusi step sandbox, profil dataset, dan ekspor.
  - `JupyterKernelAdapter` (`core/jupyter_kernel_adapter.py`): Stateful execution context satu kernel per session, dengan lifecycle, rollback `df`, dan observability terkontrol.
  - `Modular Trainer` (`core/trainer.py` + spesialis domain):
    - `trainer_cv.py`: Evaluasi komparatif multi-model via 5-Fold Stratified K-Fold / K-Fold.
    - `trainer_tuning.py`: Hyperparameter tuning otomatis dengan `RandomizedSearchCV`.
    - `trainer_export.py`: Generator skrip Python mandiri (`standalone_pipeline.py`).
    - `trainer_diagnostics.py`: Evaluasi metrik, quality warnings, dan inspeksi feature importance.
    - `trainer.py`: Facade bersih 241 baris yang mengekspos API publik secara seragam.
  - `Models Layer` (`python-engine/models/`): 17 skema Pydantic terpusat untuk validasi kontrak IPC HTTP.

---

## 2. Alur Kerja End-to-End (Data & Execution Lifecycle)

```
[1. CSV Upload] ──► [2. Profiling] ──► [3. AI Interview] ──► [4. Objective Spec]
                                                                     │
┌────────────────────────────────────────────────────────────────────┘
▼
[5. Two-Step Planning (13-Rank Semantics)]
│
├── Step 1: Data Ingestion (load_data)
├── Step 2: Stateless Cleaning (drop_columns, clean_text)
├── Step 3: Data Splitting (split_data 80/20 train/test index)
├── Step 4: Stateful Preprocessing (imputation, encoding, scaling — FIT ON TRAIN ONLY)
├── Step 5: Model Training (Empirical CV / RandomizedSearchCV)
└── Step 6: Model Evaluation & Standalone Export
```

### 2.1 Data Ingestion & Profiling
1. User mengunggah CSV melalui `CSVUploader.tsx`.
2. Frontend memanggil Tauri command `cmd_upload_csv` (`src-tauri/src/commands/pipeline/upload.rs`).
3. Rust meneruskan file ke Python sidecar via endpoint `/profiler/profile`.
4. `core/profiling.py` membaca dataset secara tangguh melalui `read_csv_robust()` (mencakup deteksi encoding `utf-8`, `latin-1`, `cp1252` dan auto-detect pemisah `;`).
5. Dihasilkan metadata `DatasetProfile`:
   - Dimensi shape: `[n_rows, n_cols]`.
   - Ringkasan kolom: tipe data inferensial (`numeric`, `categorical`, `datetime`), missing value count/percentage, unique values, kardinalitas.
   - Deteksi otomatis problem type (`binary_classification`, `multiclass_classification`, `regression`, `clustering`).
   - Kandidat kolom target yang direkomendasikan berdasarkan heuristik nama dan tipe data.

### 2.2 Objective Interview & Spec Formulation
1. Pengguna diarahkan ke fase interaktif `ObjectiveInterview.tsx`.
2. Asisten AI mentor (`src-tauri/src/commands/pipeline/interview.rs`) memandu pengguna menentukan tujuan bisnis, kolom target prediksi, metrik keberhasilan utama (F1-score, RMSE, ROC-AUC), dan batas toleransi performa.
3. Obrolan menggunakan system prompt terstruktur `interview.system.md` yang menjamin format ringkas: *1 Paragraf Pembuka → Numbered List → 1 Paragraf Penutup*.
4. Hasil interview diformulasikan menjadi objek terstruktur `ObjectiveSpec` yang ditampilkan secara persisten di kartu `ObjectiveSpecCard.tsx`.

### 2.3 Pipeline Planning & Two-Zone Semantics
1. Frontend memicu perencanaan pipeline via `cmd_plan_pipeline` (`src-tauri/src/commands/pipeline/planning.rs`).
2. Rust mengirimkan metadata dataset dan objective spec ke model AI menggunakan system prompt `plan-pipeline.system.md`.
3. AI menghasilkan daftar langkah (`PlannedStep[]`).
4. **Validasi & Penataan Semantik 13-Level (`src-tauri/src/workspace/pipeline_semantics.rs`):**
   Untuk mencegah kesalahan metodologis seperti data leakage, Rust menguji dan mengurutkan langkah berdasarkan `StepCategoryRank`:
   - **Rank 0 (`DataIngestion`):** `load_data`, `merge_data` (Wajib langkah pertama).
   - **Rank 1 (`StatelessCleaning`):** `drop_columns`, `clean_text` (Pembersihan yang tidak bergantung distribusi statistik).
   - **Rank 2 (`DataSplitting`):** `split_data` (Pembentukan index train & test 80/20).
   - **Rank 3 (`StatefulCleaning`):** `missing_values`, `outlier_handling` (Wajib fit hanya pada train fold).
   - **Rank 4 (`FeatureTransformation`):** `categorical_encoding`, `datetime_text`.
   - **Rank 5 (`FeatureEngineering`):** `feature_engineering`, `dimensionality_reduction` (PCA).
   - **Rank 6 (`Scaling`):** `scaling`, `normalization` (StandardScaler, MinMaxScaler).
   - **Rank 7 (`ClassBalancing`):** `class_balancing` (SMOTE).
   - **Rank 8 (`TrainTestData`):** `train_test_split`, `train_test_data`.
   - **Rank 9 (`CustomProcessing`):** Custom step buatan pengguna.
   - **Rank 10 (`ModelTraining`):** `model_training`.
   - **Rank 11 (`ModelEvaluation`):** Evaluasi & plot evaluasi.
   - **Rank 12 (`ModelExport`):** Ekspor model & pipeline `.joblib`.

### 2.4 Siklus Eksekusi Step (Step-by-Step Sandboxed Execution)
Saat satu step kartu diklik "Run":
1. **Status Transition:** Rust `cmd_run_step` (`src-tauri/src/commands/pipeline/execution.rs`) mengubah status step menjadi `running` di SQLite.
2. **Code Generation:** Jika script belum digenerate atau step perlu sinkronisasi, AI menghasilkan script Python menggunakan `run-step.system.md`.
3. **AST Validation:** Sebelum dikirim ke kernel, script diperiksa di `utils/validator.py` (`validate_script`) untuk memblokir import berbahaya (`os`, `sys`, `subprocess`, `socket`, `pickle`, dll.) dan pola pemanggilan terlarang (`eval`, `exec`, `open`, `__builtins__`).
4. **Execution Request:** Rust mengirimkan HTTP POST ke `/executor/execute-step` di sidecar port 47821.
5. **Stateful Session Mutation:**
   - `JupyterKernelAdapter` membuat checkpoint data frame sebelum mengirim cell ke kernel.
   - Protokol Jupyter mengembalikan output terstruktur dan memulihkan `df` saat eksekusi gagal.
   - Jika eksekusi gagal, kernel melakukan `rollback_df()` otomatis sehingga status data tidak korup.
   - Jika berhasil, output `stdout`, mutasi shape `df`, ringkasan perubahan kolom, dan visualisasi Matplotlib (dikonversi ke Base64 PNG) ditangkap.
6. **Result Persistence:** Rust memperbarui record di tabel `pipeline_steps` dengan script aktual, hasil eksekusi (`execution_result`), dan status `success`.
7. **Frontend Update:** Frontend menerima `StepResult` dan memperbarui UI secara reaktif via Zustand.

### 2.5 Pelatihan Model & Evaluasi Komparatif
Alur training (`core/trainer.py`) mendukung dua rute: **Single Model** dan **Empirical Multi-Model Comparison**:
1. **Zero Data Leakage Direct Training (`_build_preprocessor`):**
   - Kolom numerik dan kategorikal dipisahkan secara dinamis.
   - Preprocessing dibungkus di dalam `sklearn.compose.ColumnTransformer`.
   - `StandardScaler` hanya diaktifkan untuk algoritma yang sensitif skala (`is_scale_sensitive()`, misal Logistic Regression, SVM, KNN, Ridge, Lasso, ElasticNet, MLP).
2. **Empirical 5-Fold Cross Validation (`compare_and_train_models`):**
   - Jika mode multi-model aktif (default rekomendasi di `ObjectiveSpecCard`), sistem melakukan 5-fold CV (`StratifiedKFold` untuk klasifikasi, `KFold` untuk regresi) langsung pada `X_train`.
   - Setiap kandidat dievaluasi rata-rata skor dan standard deviasinya.
   - Model terbaik otomatis dipilih dan di-fit ulang (*refitted*) pada keseluruhan dataset `X_train`.
3. **Hyperparameter Tuning (`train_with_tuning`):**
   - Mendukung mode `quick` (5 iterasi), `balanced` (15 iterasi), dan `thorough` (30 iterasi) menggunakan `RandomizedSearchCV`.
   - Ruang pencarian didefinisikan secara presisi di `core/algorithm_registry.py:get_search_space()`.
4. **Feature Importance Multi-Famili (`extract_feature_importances`):**
   - Tree-based models (RandomForest, XGBoost, DecisionTree): menggunakan `feature_importances_`.
   - Linear models (LogisticRegression, Ridge, Lasso): menggunakan koefisien `coef_`.
   - Non-linear tanpa intrinsic importance (KNN, SVM, MLP): menggunakan `permutation_importance` terisolasi pada validation fold.
5. **Automated Model Quality Warnings (`generate_quality_warnings`):**
   - **Overfitting Warning:** Selisih skor CV train vs test > 0.15.
   - **Low R² Warning:** Nilai R² regresi < 0.30.
   - **High Relative MAE Warning:** Nilai MAE relatif terhadap mean target > 25%.
   - **Severe Class Imbalance:** Proporsi kelas minoritas < 15%.
   - **Data Leakage Risk:** Deteksi korelasi fitur terhadap target > 0.98.

### 2.6 Ekspor Model Mandiri & Skrip Reproducible
1. **Artefak Model (`.joblib`):**
   - Menyimpan objek `Pipeline` Scikit-Learn tunggal yang memadukan preprocessor dan estimator final. Menjamin inferensi input baru langsung siap tanpa manipulasi manual di luar pipeline.
2. **Generator Skrip Standalone (`generate_standalone_pipeline_code`):**
   - Menggunakan introspeksi AST dan objek Scikit-Learn aktif (`get_model_import_info()`).
   - Menghasilkan file skrip Python mandiri (`standalone_pipeline.py`) lengkap dengan import transformer asli (`SimpleImputer`, `OneHotEncoder`, `StandardScaler`), inisialisasi parameter eksak, training `Pipeline.fit()`, dan evaluasi metrik tanpa ketergantungan pada runtime MLFlow Studio.

---

## 3. AI Engine, Prompts & Sistem Memori Persistent

### 3.1 Multi-Provider AI Gateway & Fallback Cascade
Seluruh komunikasi AI dipusatkan di Rust native layer (`src-tauri/src/ai/providers/`):
- **Provider yang Didukung:**
  1. `9Router` (`router9_client.rs`): Multi-model gateway lokal/cloud.
  2. `Gemini` (`gemini.rs`): Direct Google Gemini API.
  3. `Claude` (`claude.rs`): Direct Anthropic API.
  4. `OpenAI` (`openai.rs`): Direct OpenAI API.
- **Dynamic Fallback Cascade (`router.rs`):**
  Jika provider aktif mengalami timeout (seperti header timeout 300 detik) atau error HTTP 5xx, router secara otomatis mengalihkan request secara berjenjang tanpa membatalkan tugas pengguna:
  $$\text{Active Provider} \longrightarrow \text{9Router} \longrightarrow \text{Gemini} \longrightarrow \text{Claude} \longrightarrow \text{OpenAI}$$

### 3.2 Sistem Memori SQLite Modular
Sistem AI dilengkapi memori jangka panjang di tabel SQLite lokal dengan modul database terpecah modular di `src-tauri/src/db/memory/`:

| Tipe Memori | Modul Rust | Tabel DB | Deskripsi & Kegunaan |
|---|---|---|---|
| **Chat Memory** | `chat.rs` | `chat_messages` | Riwayat percakapan kontekstual per session untuk menjaga koherensi diskusi. |
| **Episodic Memory** | `episodic.rs` | `episodic_memory` | Rekaman kasus nyata: dataset hash, problem type, pipeline sequence yang berhasil, model yang digunakan, dan akurasi akhir. |
| **Procedural Memory** | `procedural.rs` | `procedural_memory` | Aturan heuristik & transformasi spesifik: trigger condition, cuplikan kode yang terbukti meningkatkan akurasi, dan `avg_improvement`. |
| **Failure Memory** | `failures.rs` | `failure_memory` | Riwayat script yang pernah gagal dieksekusi, pesan error traceback, dan `occurrence_count` agar AI tidak mengulangi kesalahan. |
| **Prompt Patches** | `patches.rs` | `prompt_patches` | Rekaman koreksi prompt otomatis pasca feedback evaluasi untuk meningkatkan kualitas inferensi berikutnya. |
| **Memory Stats** | `stats.rs` | Agregasi | Agregat statistik retensi, hit rate, dan performa memori. |

### 3.3 Keamanan Kredensial AI (AES-256-GCM)
API key untuk provider AI (9Router, Gemini, Claude, OpenAI) diamankan di tabel SQLite `ai_config` melalui modul `src-tauri/src/security/encryption.rs`:
- Menggunakan cipher **AES-256-GCM** dengan prefix penyimpanan `enc:v1:<base64>`.
- Kunci enkripsi diturunkan secara unik dari hardware mesin lokal pengguna (`machine-uid`), mencegah pencurian database antar-komputer.
- Kunci plaintext warisan migrasi otomatis ke ciphertext terenkripsi saat penyimpanan berikutnya.

### 3.3 Self-Learning Loop & Step Library Validator
- Setelah pipeline berhasil mencapai tahap akhir, sistem memicu modul self-learning (`src-tauri/src/ai/memory/self_learning.rs`).
- Langkah-langkah kustom yang terbukti sukses dievaluasi menggunakan prompt `validate-step-library.system.md`.
- Jika memenuhi kriteria generalisasi (bukan hardcoded kolom spesifik), langkah tersebut otomatis dimasukkan ke dalam **Step Library** pengguna (`is_library_validated = 1`) dan akan disarankan pada dataset serupa di masa mendatang.

---

## 4. Keamanan Sandbox & Integritas Data (Zero Data Leakage)

### 4.1 Pertahanan Berlapis Eksekusi Python (`validator.py` & adapter Jupyter)
Eksekusi kode dinamis yang digenerate oleh AI dilindungi melalui **3 Lapis Pertahanan Keamanan**:

```
[Kode Python dari AI]
         │
         ▼
[Lapis 1: AST Validator & Regex Filter] ──► Ditolak jika mengandung 'os', 'subprocess', 'open()', dll.
         │
         ▼
[Lapis 2: Hardened Runtime __builtins__] ──► Menghapus open, eval, exec, compile; intercept __import__
         │
         ▼
[Lapis 3: In-Memory State Rollback]     ──► Rollback DataFrame otomatis jika runtime error terjadi
```

1. **Lapis 1: AST Syntax & Import Inspection (`utils/validator.py`):**
   - Mem-parsing kode ke Abstract Syntax Tree (`ast.parse`).
   - Memindai node `ast.Import` dan `ast.ImportFrom`. Modul terlarang diblokir:
     `os`, `sys`, `subprocess`, `shutil`, `socket`, `requests`, `urllib`, `http`, `ftplib`, `smtplib`, `pickle`, `marshal`, `builtins`, `importlib`.
   - Regex scan pola berbahaya: `open(`, `exec(`, `eval(`, `globals()`, `locals()`, `__builtins__`, `getattr(`, `setattr(`.
2. **Lapis 2: Kernel Isolasi Proses:**
   - Sesi StepCard berjalan dalam proses `ipykernel` terpisah dan hanya menerima kode yang lolos validator:
     ```python
     dangerous_builtins = ["open", "eval", "exec", "compile", "breakpoint", "exit", "quit", "input", "help"]
     for name in dangerous_builtins:
         safe_builtins.pop(name, None)
     ```
   - Fungsi `__import__` dibungkus ulang dengan guard runtime yang memvalidasi setiap modul yang diminta saat runtime terhadap daftar `FORBIDDEN_IMPORTS`.
3. **Lapis 3: In-Memory Isolation & Rollback:**
   - Tidak ada pertukaran file disk temporer antar-step (mencegah eksploitasi path traversal di filesystem).
   - Metoda `checkpoint_df()` membuat salinan DataFrame sebelum eksekusi. Jika terjadi exception, `rollback_df()` memulihkan memori ke kondisi sebelum step dijalankan.

### 4.2 Jaminan Metodologis Zero Data Leakage
Data leakage adalah cacat fatal dalam riset Machine Learning di mana informasi dari data uji merembes ke proses fitting data latih. Sistem mencegah hal ini secara sistemik:
1. **Fit-On-Train-Only Prompt Enforcement (`run-step.system.md`):**
   - Saat `split_set` atau `train_idx` terdeteksi di memori, semua transformer stateful (imputer, encoder, scaler, selector) diinstruksikan hanya memanggil `.fit(X_train)` atau `.fit_transform(X_train)`, dan hanya `.transform(X_test)` pada subset pengujian.
2. **Deterministic Index Splitting (pipeline preprocessing):**
   - Pembagian data awal menggunakan `RandomState(42)` dengan jaminan baris latih dan uji 100% *disjoint*.
3. **ColumnTransformer Encapsulation (`core/trainer.py`):**
   - Imputasi dan One-Hot Encoding pada rute training mandiri dibungkus di dalam `ColumnTransformer` yang dieksekusi di dalam pipeline Scikit-Learn setelah pemisahan `train_test_split`, menjamin nol kebocoran distribusi fitur pada data evaluasi.

---

## 5. Peta Folder & Navigasi Modul Kritis

| Jalur Direktori | Bahasa / Format | Peran & Modul Utama |
|---|---|---|
| `src/features/pipeline/` | TypeScript / React | Komponen utama workflow pipeline, `pipeline.service.ts`, visualisasi kartu step. |
| `src/features/objective/` | TypeScript / React | Asisten interview chat objektif, kartu spesifikasi `ObjectiveSpecCard.tsx`. |
| `src/features/training/` | TypeScript / React | Dashboard evaluasi model, plot residual, confusion matrix heatmap, ROC curve. |
| `src/features/settings/` | TypeScript / React | Konfigurasi AI Provider (9Router, Gemini, Claude, OpenAI), base URL, switch provider. |
| `src/features/library-manager/` | TypeScript / React | Dialog manajemen dependensi pip & custom steps (`LibraryManagerModal.tsx` 175 baris). |
| `src/shared/components/ui/` | TypeScript / React | Pustaka atomic primitive UI (`Button`, `Card`, `Badge`, `Input`, `Select`, `Modal`). |
| `src/stores/pipeline/` | TypeScript (Zustand) | Store global modular: `datasetSlice.ts`, `stepSlice.ts`, `chatSlice.ts`, `sessionSlice.ts`. |
| `src-tauri/src/commands/` | Rust | Tauri boundary command handlers (`pipeline/`, `chat/`, `settings.rs`, `memory.rs`, `registry.rs`). |
| `src-tauri/src/ai/` | Rust | Arsitektur gateway AI: `providers/` (HTTP clients), `memory/` (retriever, self-learning), `engine/` (parser). |
| `src-tauri/src/security/` | Rust | Proteksi kredensial AES-256-GCM hardware-derived (`encryption.rs`). |
| `src-tauri/src/workspace/` | Rust | Logika domain workspace, validasi semantik 13-rank (`pipeline_semantics.rs`), session state. |
| `src-tauri/src/db/` | Rust (SQLite) | Schema database, WAL checkpoint (`connection.rs`), modul memori `db/memory/` (6 domain). |
| `src-tauri/src/sidecar/` | Rust | Klien HTTP internal `client.rs` berkomunikasi ke sidecar FastAPI port `47821`. |
| `python-engine/core/` | Python | `engine.py`, `jupyter_kernel_adapter.py`, `session_manager.py`, `trainer.py` facade, `trainer_cv.py`, `trainer_tuning.py`, `trainer_export.py`, `trainer_diagnostics.py`. |
| `python-engine/models/` | Python (Pydantic) | 17 skema validasi terpusat (`profiling_schemas`, `training_schemas`, `executor_schemas`, dll.). |
| `python-engine/routers/` | Python (FastAPI) | HTTP API endpoints: `/profiler/`, `/executor/`, `/trainer/`, `/plots/`, `/packages/`. |
| `python-engine/utils/` | Python | AST Code Validator & security sanitization (`validator.py`). |
| `ai-reference/prompts/` | Markdown | Kontrak prompt AI sistem: `run-step.system.md`, `plan-pipeline.system.md`, `interview.system.md`. |
| `/mnt/D/Obsidian/Project1/SkripsiML/` | Markdown | Vault dokumentasi, arsitektur, tiket kerja, roadmap, dan catatan log progres riset. |

---

## 6. Ringkasan Evaluasi & Nilai Akademis untuk Skripsi

Dokumen ini merefleksikan 3 pilar kebaruan teknis (*technical contributions*) yang siap diujikan di sidang akademik:
1. **White-Box Machine Learning Pipeline:** Menghilangkan sifat *black-box* AutoML dengan menyediakan transparansi kode Python per tahap yang dapat diinspeksi, dimodifikasi, dan diekspor mandiri.
2. **Jaminan Integritas Zero Data Leakage:** Mengamankan metodologi evaluasi saintifik melalui validasi urutan 13-rank dan enkapsulasi Scikit-Learn `ColumnTransformer`.
3. **Hardened Multi-Tier Sandboxed Execution:** Memungkinkan eksekusi kode dinamis berbasis LLM di komputer lokal pengguna secara aman tanpa risiko Remote Code Execution (RCE) via proteksi AST dan *Safe Builtins*.
