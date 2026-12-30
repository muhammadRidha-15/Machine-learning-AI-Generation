# Phase 8 — Project File Format (.mlflow / .mlproj) & Portable Workspace

> **Domain:** Custom file format specification (`.mlflow` / `.mlproj`), project serialization/deserialization, ZIP container packaging, Tauri file association, & workspace import/export.
> **Status:** 📋 Planned

---

## 1. Overview

Mengembangkan format file proyek khusus (`.mlflow` / `.mlproj`) yang memungkinkan pengguna menyimpan seluruh status analisis Machine Learning, metadata dataset, alur preprocessing step-by-step, script Python yang dibuat AI, hingga hasil evaluasi model ke dalam satu file terkompresi. 

File ini bersifat portable dan dapat dibagikan, dipindahkan ke komputer lain, atau dibuka kembali di MLFlow Studio dengan pengulangan state (state recovery) yang presisi. c                                                                                               

---

## 2. Arsitektur File Format Container (ZIP Structure)

File `.mlflow` secara internal adalah wadah terkompresi (ZIP Archive) dengan struktur data sebagai berikut:

```
my_experiment.mlflow  (ZIP Container)
├── manifest.json            # Metadata proyek, versi app, timestamp, objective, & target
├── dataset/
│   ├── primary.csv          # Dataset utama yang dimuat user
│   └── profile.json         # Profile metadata & data types
├── pipeline/
│   ├── steps.json           # Rincian urutan step, status, dan teknik yang dipilih
│   └── scripts/             # File script Python per step (step_01_load_data.py, dll)
├── memory/
│   ├── session_history.json # Log interaksi AI mentor & chat proposal
│   └── metrics.json         # Hasil evaluasi model (confusion matrix, metrics score)
└── models/                  # (Opsional) Joblib/ONNX file model ML terlatih
```

---

## 3. Komponen & Alur Pengembangan

### A. Rust Backend (Serialization & ZIP Handler)
- **`cmd_export_project_file`**: Mengumpulkan state `AppState` + SQLite session, memaketkan dataset & script Python ke dalam folder temporary, mengompres menjadi `.mlflow` via crate `zip`.
- **`cmd_import_project_file`**: Mengekstrak file `.mlflow`, memvalidasi schema `manifest.json`, mengisi ulang memori SQLite & `AppState`, serta mengeksekusi kernel Python jika diperlukan.

### B. Tauri v2 File Association & OS Registration
- Pendaftaran ekstensi file `.mlflow` di `tauri.conf.json` (`fileAssociations`).
- **Windows Integration:** Mengatur ikon custom file `.mlflow` dan handler double-click di File Explorer sehingga langsung membuka MLFlow Studio dan memuat proyek secara otomatis (`single-instance` plugin).

### C. Frontend UI/UX
- **Menu Bar Integration:** Opsi `File > Simpan Proyek (.mlflow)...` (`Ctrl+S`) dan `File > Buka Proyek (.mlflow)...` (`Ctrl+O`).
- **Export Dialog:** Modal konfirmasi ekspor dengan opsi menyertakan model binary (`.joblib`) atau hanya script + data.
