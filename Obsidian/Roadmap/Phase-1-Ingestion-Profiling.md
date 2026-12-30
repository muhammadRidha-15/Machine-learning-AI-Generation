# Phase 1 — Data Ingestion & Profiling

> **Domain:** Upload CSV, parsing, profiling dataset, dan pemilihan target.
> **Status:** ✅ Selesai

## 1. Overview

Pengguna mengunggah satu CSV per workspace. Aplikasi membaca profil dataset dan pengguna memilih objective serta kolom target.

## 2. Fitur & Komponen

- **Frontend:** Drag & drop CSV (`src/features/upload/components/CSVUploader.tsx`), profil dataset (`src/features/workspace/components/DatasetProfile.tsx`), dan pemilihan target.
- **Rust:** `cmd_upload_csv` memvalidasi file dan memanggil Python sidecar (`src-tauri/src/commands/pipeline/upload.rs`).
- **Python:** Parser CSV menangani encoding dan delimiter; profiler mengembalikan ukuran, kolom, tipe data, missing values, dan sampel.

## 3. Import & Load Data

**Import & Load Data** (`load_data`) tetap menjadi langkah pertama dan menampilkan kode yang memuat CSV sebagai `df`. Data Preview menampilkan profil `df`. Tampilan tabel penuh membaca dari kernel, dengan fallback ke CSV di disk.

Dukungan Multi-File bawaan telah dihapus. Operasi penggabungan DataFrame tetap tersedia di custom code.
