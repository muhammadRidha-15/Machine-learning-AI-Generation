# Phase 0 — Foundation & Environment Setup

> **Domain:** Setup environment, framework bootstrap, database, sidecar communication, & Python package management.
> **Status:** ✅ Selesai (Core & Enhancement Library Manager)
> **Last Updated:** 2026-08-25

---

## 1. Overview

Membangun fondasi dasar aplikasi MLFlow Studio berbasis Tauri v2 + React TypeScript + FastAPI Python Sidecar, termasuk setup database, state management, dan komunikasi antar layer.

---

## 2. Core Foundation (✅ Selesai)

### Frontend
- Setup Vite + React + TypeScript + Tailwind v4 + Geist Font (`src/App.tsx`)
- Setup Zustand global state store (`src/store/usePipelineStore.ts`)

### Backend Rust
- Tauri v2 application setup (`src-tauri/src/lib.rs` & `src-tauri/src/main.rs`)
- SQLite Database initialization (`src-tauri/src/db/connection.rs` & `schema.rs`)
- AppState management untuk DB client, Sidecar client, & AI router (`src-tauri/src/state.rs`)

### Python Sidecar
- FastAPI server berjalan di port `47821` (`python-engine/main.py`)
- `/health` endpoint untuk ping status sidecar dari Rust

---

## 3. Enhancement: Python Environment & Library Package Manager (✅ Selesai)

### Overview & Goal

Pengguna MLFlow Studio membutuhkan kepastian bahwa lingkungan Python sidecar memiliki seluruh dependensi Machine Learning yang dibutuhkan aplikasi (seperti `scikit-learn`, `pandas`, `xgboost`, `lightgbm`, `catboost`, `statsmodels`, `prophet`, `torch`, `matplotlib`, dll).

Fitur **Library Manager** memberikan antarmuka visual di Navbar dan Modal khusus untuk:
1. Menampilkan daftar cepat package ML utama yang terinstall di environment Python aktif
2. Memeriksa status keberadaan package (Installed vs Missing) berdasarkan *Aplikasi Required Dependencies*
3. Memberikan aksi instalasi (`pip install <package>`) dan uninstall (`pip uninstall -y <package>`) secara asynchronous langsung dari UI tanpa membuka terminal
4. Mendukung custom package install via keyword search / input nama package

### Arsitektur Komponen & Alur Data

```
┌────────────────────────────────────────────────────────────────────────┐
│ REACT FRONTEND                                                         │
│ Navbar: [Library] Button ──> Quick Dropdown List                       │
│ Modal: [Library Manager Modal] ──> Full Package Explorer & Pip Action │
└───────────────────────────────┬────────────────────────────────────────┘
                                │ Tauri IPC (invoke)
                                ▼
┌────────────────────────────────────────────────────────────────────────┐
│ RUST BACKEND (src-tauri/src/commands/packages.rs)                     │
│ - cmd_list_installed_packages()                                       │
│ - cmd_check_package_status(package_name)                              │
│ - cmd_install_package(package_name)                                   │
│ - cmd_uninstall_package(package_name)                                 │
└───────────────────────────────┬────────────────────────────────────────┘
                                │ HTTP Request
                                ▼
┌────────────────────────────────────────────────────────────────────────┐
│ PYTHON SIDECAR (python-engine/routers/packages.py)                    │
│ - POST /packages/list ──> subprocess: pip list --format=json          │
│ - POST /packages/install/{name} ──> subprocess: pip install {name}    │
│ - POST /packages/uninstall/{name} ──> subprocess: pip uninstall -y    │
└────────────────────────────────────────────────────────────────────────┘
```

### Required Dependencies List

Core ML packages yang akan di-track:
- `pandas`, `numpy`, `scipy`
- `scikit-learn`, `xgboost`, `lightgbm`, `catboost`
- `statsmodels`, `prophet` (time series)
- `torch`, `tensorflow` (deep learning - optional)
- `matplotlib`, `seaborn` (visualization)
- `imbalanced-learn` (preprocessing)

### File Structure

```
src-tauri/src/commands/packages.rs   # Rust IPC commands
python-engine/routers/packages.py    # FastAPI package manager endpoints
src/features/library-manager/
  ├── LibraryManagerModal.tsx        # Full modal dengan search & action
  ├── LibraryDropdown.tsx            # Quick dropdown dari Navbar
  └── usePackageManager.ts           # Hook untuk state & invoke logic
```

### Technical Decisions

1. **Subprocess Safety**: Semua operasi `pip` dijalankan via `subprocess.run()` dengan timeout 120 detik dan capture output untuk error handling
2. **Async UI**: Install/uninstall operations tidak block UI, gunakan loading state & toast notification
3. **Version Pinning**: Saat install, tidak pin version secara default (gunakan latest), kecuali user input spesifik format `package==version`
4. **Error Handling**: Capture stderr dari pip dan tampilkan ke user jika gagal install
5. **Security**: Whitelist package names untuk prevent command injection (regex: `^[a-zA-Z0-9_-]+$`)

### User Flow

#### Quick Check (Navbar Dropdown)
1. User klik icon Library di Navbar
2. Dropdown menampilkan 5-8 package penting dengan status badge (✓ Installed / ✗ Missing)
3. Klik "Manage All" → buka modal penuh

#### Full Manager (Modal)
1. User buka Library Manager Modal dari dropdown atau menu
2. Tab "Installed": Daftar semua package terinstall dengan version & uninstall button
3. Tab "Required": Daftar required dependencies dengan status & install button
4. Search bar: Input nama package custom → Install button
5. Action button: Loading spinner saat operasi berjalan
6. Toast notification: Success/Error message setelah operasi selesai

### Implementation Checklist

- [x] **Backend Rust**
  - [x] `src-tauri/src/commands/packages.rs` — 4 command functions
  - [x] Register commands di `commands/registry.rs`
  - [x] Unit test untuk command boundary

- [x] **Python Sidecar**
  - [x] `python-engine/routers/packages.py` — 3 endpoints (list, install, uninstall)
  - [x] Subprocess wrapper dengan timeout & error capture
  - [x] Input validation untuk package name (whitelist regex)

- [x] **Frontend React**
  - [x] `src/features/library-manager/usePackageManager.ts` — Hook dengan invoke logic
  - [x] `LibraryDropdown.tsx` — Quick view di Navbar
  - [x] `LibraryManagerModal.tsx` — Full UI dengan tabs (Required ML & Optional ML Packages) & search
  - [x] Integrate dropdown ke Navbar

- [x] **Testing**
  - [x] Test install/uninstall flow dengan package dummy
  - [x] Test error handling saat package tidak ditemukan
  - [x] Test optional vs required package filtering

### Open Questions & Risks

1. **Virtual Environment Detection**: Apakah kita perlu detect virtual environment aktif atau assume user sudah run di env yang benar?
   - **Decision**: Assume user run app di environment yang benar. Tampilkan Python path di modal untuk transparency.

2. **Package Version Conflict**: Jika user install package yang conflict dengan existing dependencies?
   - **Decision**: Tidak handle secara otomatis, tampilkan error dari pip ke user. User responsible untuk resolve conflict.

3. **Offline Mode**: Bagaimana jika user tidak ada internet connection?
   - **Decision**: Tampilkan error message dari pip. Tidak ada fallback mechanism untuk offline mode di Phase 0.

---

## 4. Next Steps

Core foundation sudah selesai dan stabil. Library Manager enhancement bisa dikerjakan kapan saja tanpa blocking Phase lain, karena bersifat utility feature yang tidak mengganggu alur utama pipeline ML.
