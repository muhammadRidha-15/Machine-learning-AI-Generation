# 🐍 Python Sidecar — FastAPI

> **Lokasi File:** `/mnt/D/Obsidian/Project1/SkripsiML/Backend/08-Python-Sidecar.md`  
> **Source of Truth:** `python-engine/main.py`, `python-engine/routers/`, `python-engine/models/`, `python-engine/core/`

## Konsep Sidecar

Python berjalan sebagai **proses terpisah (sidecar)** di background, berkomunikasi dengan Rust backend via HTTP localhost di port **47821**.

```
Tauri App (Rust)
    ↓ spawn saat aplikasi start (via Command::new_sidecar)
Python Sidecar (FastAPI di http://127.0.0.1:47821)
    ↓
Library: pandas, scikit-learn, matplotlib, seaborn, scipy
```

**Aturan Tanggung Jawab:**
- Panggilan AI (Gemini, Claude, OpenAI, 9router) dilakukan langsung dari **Rust**, bukan dari Python.
- Python bertanggung jawab atas profiling dataset, eksekusi sandbox script, in-memory session kernel, training/tuning model, visualisasi plot, dan package management.

---

## Struktur Direktori `python-engine/`

```
python-engine/
├── main.py                     ← Entry point FastAPI (port 47821) & zombie port cleaner
├── models/                     ← 17 Pydantic Schemas terpusat
│   ├── __init__.py             ← Barrel export semua request/response model
│   ├── profiling_schemas.py    ← ProfileRequest, ColumnAdvisorRequest, FilePreviewRequest
│   ├── session_schemas.py      ← CreateSessionRequest, ExecuteStepRequest
│   ├── executor_schemas.py     ← ExecuteRequest
│   ├── packages_schemas.py     ← PackageItem, PackageListResponse, Action models
│   ├── training_schemas.py     ← TrainRequest
│   └── visualizer_schemas.py   ← 6 Plot Request Models (ConfusionMatrix, ROC, dll)
├── routers/                    ← Router modular FastAPI
│   ├── profiler.py             ← /profile/dataset, /profile/column-advisor, /profile/preview
│   ├── executor.py             ← /execute/step (sandbox runner)
│   ├── session.py              ← /session/create, /session/{id}/step, /preview, /reset
│   ├── trainer.py              ← /trainer/train, /trainer/compare, /trainer/export
│   ├── visualizer.py           ← /plots/confusion-matrix, /plots/evaluate-all, dll
│   └── packages.py             ← /packages/list, /packages/install, /packages/uninstall
├── core/                       ← Mesin komputasi ML & State
│   ├── engine.py               ← ExecutionEngine
│   ├── jupyter_kernel_adapter.py ← Jupyter session lifecycle, execution & rollback
│   ├── session_manager.py      ← Multi-session state container
│   ├── profiling.py            ← Deteksi tipe data, skewness, outlier IQR, advisor
│   ├── trainer.py              ← Facade modular (241 baris)
│   ├── trainer_cv.py           ← Multi-model 5-fold cross-validation comparison
│   ├── trainer_diagnostics.py  ← Diagnostic checks, data leakage warning, metric evaluation
│   ├── trainer_export.py       ← Standalone script generation & UTF-8 normalization
│   ├── trainer_tuning.py       ← RandomizedSearchCV hyperparameter tuning
│   ├── visualizer.py           ← Matplotlib/Seaborn plot generator (base64 PNG)
│   ├── algorithm_registry.py   ← Registry metadata algoritma ML
│   └── config.py               ← Sidecar configuration constants
├── utils/
│   ├── validator.py            ← AST safety check & forbidden imports/patterns
│   └── executor.py             ← Subprocess runner dengan timeout & isolasi tempfile
└── tests/                      ← 127 Pytest test cases lulus 100%
```

---

## Endpoint API FastAPI

### 1. Profiler Router (`prefix="/profile"`)
- `POST /profile/dataset`: Profil lengkap dataset (shape, dtypes, missing values, sample, target candidates).
- `POST /profile/column-advisor`: Analisis statistik deterministik kolom (skewness, outlier IQR, kardinalitas, rekomendasi scaler/imputer/encoder).
- `POST /profile/preview`: Pratinjau cepat 5 baris awal dataset.

### 2. Session Router (`prefix="/session"`)
- `POST /session/create`: Buat session kernel baru in-memory memuat dataset awal.
- `POST /session/{session_id}/step`: Eksekusi step transformasi secara in-memory di kernel.
- `GET /session/{session_id}/preview`: Slice pagination in-memory DataFrame tanpa I/O disk.
- `POST /session/{session_id}/reset`: Reset state kernel ke kondisi awal.
- `DELETE /session/{session_id}`: Hapus kernel session dan bebaskan memori.

### 3. Executor Router (`prefix="/execute"`)
- `POST /execute/step`: Eksekusi script mandiri di subprocess sandbox dengan timeout.

### 4. Trainer Router (`prefix="/trainer"`)
- `POST /trainer/train` (alias `/train`): Latih model tunggal dengan evaluasi metrik lengkap.
- `POST /trainer/compare`: Bandingkan beberapa algoritma sekaligus via 5-Fold Cross Validation.
- `POST /trainer/export`: Generate script Python mandiri yang dapat dijalankan di luar aplikasi.

### 5. Visualizer Router (`prefix="/plots"`)
- `POST /plots/confusion-matrix`: Generate plot confusion matrix (base64 image).
- `POST /plots/roc-curve`: Generate plot ROC-AUC curve.
- `POST /plots/precision-recall`: Generate plot Precision-Recall curve.
- `POST /plots/feature-importance`: Generate horizontal bar chart feature importance.
- `POST /plots/residuals`: Generate plot residual untuk model regresi.
- `POST /plots/evaluate-all`: Evaluasi dan generate seluruh plot evaluasi sekaligus.

### 6. Package Manager Router (`prefix="/packages"`)
- `POST /packages/list`: Daftar status library terinstalasi vs missing.
- `POST /packages/install`: Install library via pip subprocess dengan regex whitelist.
- `POST /packages/uninstall`: Uninstall library via pip subprocess.

### 7. Health & Lifecycle
- `GET /health`: Health check `{"status": "ok", "version": "0.1.0"}`.
- `free_port_if_occupied(47821)`: Saat startup, periksa apakah port 47821 ditempati proses zombie; jika tidak merespons `/health`, proses diterminasi otomatis.

---

## Keamanan Sandbox & AST Validator (`utils/validator.py`)

- **Import yang Diizinkan (Whitelist):** `pandas`, `numpy`, `sklearn`, `matplotlib`, `seaborn`, `scipy`, `math`, `json`, `warnings`, `collections`, `itertools`, `functools`.
- **Import yang Dilarang (Blacklist):** `os`, `sys`, `subprocess`, `shutil`, `socket`, `requests`, `urllib`, `http`, `ftplib`, `smtplib`, `pickle`, `marshal`.
- **Pola Berbahaya Dilarang:** `open(`, `exec(`, `eval(`, `__import__`, `globals()`, `locals()`, `compile(`, `getattr(`.
- **Encoding & Normalisasi Path:**
  - Seluruh file operasi yang menulis teks/script menggunakan `encoding='utf-8'` secara eksplisit.
  - Path Windows dinormalisasi menjadi forward slash (`/`) atau di-escape untuk mencegah `SyntaxError` escape sequence pada kode yang di-generate.
