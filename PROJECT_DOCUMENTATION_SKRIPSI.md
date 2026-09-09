# Dokumen Ringkasan Proyek & Kelayakan Skripsi: MLFlow Studio

Dokumen ini disusun untuk memberikan pemahaman menyeluruh tentang proyek **MLFlow Studio** (arsitektur, teknologi, alur kerja, inovasi, serta relevansi akademis) agar dapat dievaluasi oleh Claude / Dosen Pembimbing untuk penentuan kelayakan skripsi dan rekomendasi judul skripsi yang sesuai.

---

## 1. Executive Summary

**MLFlow Studio** adalah aplikasi desktop *No-Code / Low-Code Machine Learning (ML) Workspace* yang dilengkapi sistem *Human-in-the-Loop AI Orchestration* dan *AI Memory & Self-Learning System*.

Aplikasi ini memungkinkan pengguna (baik pemula maupun praktisi data) mengunggah dataset CSV, menentukan tujuan analisis (*classification, regression, clustering*), dan membiarkan AI memandu pembuatan *pipeline machine learning* langkah demi langkah (profiling, preprocessing, feature engineering, model training, hingga evaluasi) secara interaktif, transparan, dan dapat dieksekusi secara aman di lingkungan lokal.

---

## 2. Masalah yang Diselesaikan (Problem Statement)

1. **Kompleksitas No-Code AutoML Tradisional ("Black-Box")**: Platform AutoML umumnya bersifat *black-box* di mana pengguna memasukkan data dan langsung mendapatkan model tanpa memahami atau mengontrol langkah-langkah preprocessing dan feature engineering di dalamnya.
2. **Isu Privasi Data (Local Desktop First)**: Mengirimkan data sensitif (misal data keuangan/kesehatan) ke cloud AutoML/LLM memicu risiko kebocoran data. MLFlow Studio memproses seluruh dataset secara lokal di perangkat pengguna.
3. **Halusinasi Kode & Eksekusi Kode AI yang Berbahaya**: LLM sering menghasilkan kode Python yang *deprecated*, merusak state data, atau berbahaya (*malicious code execution*). MLFlow Studio menerapkan *AST (Abstract Syntax Tree) Validator* dan *Subprocess Sandbox* sebelum kode diuji/dijalankan.
4. **Kurangnya Retensi Pengetahuan (AI Memory)**: LLM standar tidak memiliki ingatan antar sesi eksekusi. MLFlow Studio dilengkapi *Long-Term RAG Memory System* berbasis SQLite untuk mengingat teknik preprocessing mana yang sukses atau gagal berdasarkan *fingerprint* dataset dan tujuan ML.

---

## 3. Arsitektur & Tech Stack Proyek

MLFlow Studio dirancang menggunakan **Arsitektur Hybrid Multi-Process**:

```
+-----------------------------------------------------------------------+
|                        TAURI v2 DESKTOP SHELL                         |
|                                                                       |
|  +---------------------------------+  +----------------------------+  |
|  |     Frontend UI (React 18)      |  |   Backend Core (Rust)      |  |
|  | - TypeScript + Tailwind v4      |  | - App State Management     |  |
|  | - Zustand State Management      |  | - AI Prompt & Skill Engine |  |
|  | - Sage Green Precision UI       |  | - SQLite Database (app.db) |  |
|  +---------------------------------+  +----------------------------+  |
|                  |                                  |                 |
|                  +-----------------+----------------+                 |
|                                    | IPC                              |
+------------------------------------|----------------------------------+
                                     | Local HTTP (Port 47821)
+------------------------------------v----------------------------------+
|                    PYTHON SIDECAR ENGINE (FastAPI)                    |
|                                                                       |
| - Persistent Python Kernel (In-Memory Pandas Dataframe State)         |
| - Data Profiling & Metadata Extractor                                 |
| - AST Security Validator Sandbox (FORBIDDEN_IMPORTS & PATTERNS)       |
| - Model Training & Evaluation Engine (Scikit-Learn)                   |
| - AI Memory Store & Self-Learning RAG Engine                          |
+-----------------------------------------------------------------------+
```

### Rincian Technological Stack:
- **Desktop Shell & Core Backend**: Tauri v2 + Rust (Performa native tinggi, RAM efisien, keandalan sistem)
- **Frontend UI**: React 18, TypeScript, Tailwind CSS v4, Zustand Store Slices
- **Data & ML Sidecar Engine**: Python 3.11+ via FastAPI (Running pada port `47821`)
- **Database Local**: SQLite (`AppData/Roaming/com.mlflowstudio.app/app.db`)
- **Orkestrasi AI**: Rust AI Router (9Router sebagai primary LLM router, Gemini API sebagai fallback)
- **Prompt & Skill System**: Dynamic Markdown Templates (`ai-reference/prompts/` & `ai-reference/skills/`)

---

## 4. Alur Kerja Utama Aplikasi (Pipeline Lifecycle)

1. **Data Ingestion & Multi-Encoding Profiling**:
   - Upload file CSV (dukungan multi-file & pendeteksian otomatis encoding UTF-8, Latin-1, cp1252).
   - Python Engine membuat statistik profiling lengkap (tipe data, missing values, kardinalitas, distribusi, korelasi).
2. **Objective Interpretation & Target Selection**:
   - Pengguna memasukkan tujuan (*Text Objective*) dan memilih kolom target.
   - AI menginterpretasikan jenis tugas ML (*Binary Classification, Multi-class, Regression, Clustering*) dan merencanakan urutan langkah preprocessing.
3. **Step-by-Step Interactive Pipeline Execution (Human-in-the-Loop)**:
   - Setiap langkah (*Imputation, Outlier Handling, Encoding, Scaling, Feature Selection*) disajikan sebagai **Step Card**.
   - Setiap Step Card berisi: penjelasan alur, pemilih teknik, usulan kode Python, pratinjau data sebelum/sesudah, serta alasan pemilihan teknik.
   - Pengguna memiliki kendali penuh: **Approve**, **Skip**, **Edit Code**, **Insert Custom Step**, atau **Ask Chat AI** untuk memperbaiki kode.
4. **AST Sandbox Execution & Kernel Execution**:
   - Sebelum kode Python dieksekusi, Rust & Python Sidecar memeriksa keamanan sintaks AST (mencegah akses `os`, `sys`, `subprocess`, `pickle`, `socket`).
   - Kode dieksekusi di *In-Memory Python Kernel*, mempertahankan state DataFrame secara kontinu.
5. **Model Training, Evaluation & Metrics Visualization**:
   - Pengguna dapat memilih model secara otomatis (rekomendasi AI) atau manual.
   - Pelatihan model dilakukan di Python Sidecar.
   - Hasil evaluasi ditampilkan secara intuitif: *Confusion Matrix, ROC-AUC Curve, Classification Report, Feature Importance Plot, Loss Curves*.
6. **AI Memory & Self-Learning Loop**:
   - Hasil eksekusi (*success/fail*, nilai metrik akhir, pilihan teknik) disimpan ke dalam database SQLite memory (`cases`, `lessons`, `skill_ratings`).
   - Saat menjalankan dataset baru di masa mendatang, sistem menggunakan RAG (*Retrieval-Augmented Generation*) untuk menginjeksi pelajaran dari sesi lalu ke dalam prompt AI.
7. **Code & Dataset Export**:
   - Pengguna dapat mengunduh dataset yang sudah bersih (*cleaned CSV*) dan file script Python mandiri (*reproducible `.py` script*) yang siap dijalankan di luar aplikasi.

---

## 5. Keunggulan & Novelty Ilmiah (Nilai Tambah Skripsi)

| Aspek | Aplikasi AutoML Konvensional | MLFlow Studio (Proyek Ini) |
|---|---|---|
| **Interaksi User** | Black-box (Input Data -> Output Model) | White-box / Human-in-the-Loop (Step-by-Step Approval & Code Transparency) |
| **Privasi Data** | Cloud-dependent (Upload CSV ke server luar) | Local Desktop First (Data tetap di PC user, hanya metadata/schema ke LLM) |
| **Keamanan Kode AI** | Tanpa pengujian keamanan lokal | AST Syntax Security Validation Sandbox |
| **Adaptabilitas AI** | Static Prompt / Tanpa memori | Self-Learning RAG Memory (Meningkat kualitas rekomendasinya seiring waktu) |
| **Arsitektur App** | Heavy Electron App / Web Only | Tauri v2 + Rust Shell + FastAPI Sidecar (Ringan & Cepat) |

---

## 6. Pertanyaan Evaluasi untuk Claude / Dosen Pembimbing

*Salin dan gunakan bagian di bawah ini saat berkonsultasi dengan Claude atau Dosen Pembimbing:*

```text
Halo Claude / Dosen Pembimbing,

Saya sedang mengembangkan proyek akhir / skripsi berupa aplikasi desktop bernama MLFlow Studio. 
Berikut ringkasan proyek saya:

[Sertakan isi dokumen di atas dari bagian 1 sampai 5]

Berdasarkan spesifikasi dan arsitektur proyek di atas, mohon bantu saya menganalisis:

1. KELAYAKAN AKADEMIS:
   - Apakah proyek ini sudah memenuhi standar kelayakan skripsi untuk program studi Teknik Informatika / Ilmu Komputer / Data Science?
   - Aspek keilmuan / novelty utama mana yang paling kuat untuk diangkat (misal: Software Engineering/Orchestration, AI Agent Memory/RAG, Human-in-the-Loop Machine Learning, atau Data Security/Privacy)?

2. REKOMENDASI JUDUL SKRIPSI:
   Berikan 5-7 alternatif judul skripsi yang spesifik, ilmiah, dan menarik, baik dalam Bahasa Indonesia maupun Bahasa Inggris, yang dikategorikan berdasarkan fokus penelitiannya:
   - Kategori A: Fokus pada AI Agent, RAG Memory & Self-Learning System.
   - Kategori B: Fokus pada Human-in-the-Loop Orchestration & Transparency AutoML.
   - Kategori C: Fokus pada Arsitektur Desktop High-Performance (Tauri v2 + Rust + Sidecar) & Security Sandbox.
   - Kategori D: Kategori Gabungan (Hybrid / End-to-End System).

3. RUMUSAN MASALAH & KONTRIBUSI ILMIAH:
   - Apa saja 3 rumusan masalah utama yang cocok diajukan berdasarkan proyek ini?
   - Metodologi pengujian apa yang disarankan untuk menguji sistem ini (misal: Usability System Usability Scale/SUS, Execution Benchmark, Accuracy Improvement via Memory Engine, atau AST Security Validation Coverage)?
```

---
*Dokumen ini dibuat secara otomatis sebagai panduan penyusunan Skripsi MLFlow Studio.*
