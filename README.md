# MLFlow Studio

**MLFlow Studio** adalah aplikasi desktop *no-code machine learning* untuk membantu pengguna membangun, menjalankan, mengevaluasi, dan mengekspor pipeline machine learning dari dataset CSV. Aplikasi ini dibuat sebagai proyek skripsi dan menempatkan pengguna sebagai pengambil keputusan pada setiap tahap pipeline yang direkomendasikan AI.

> Nama aplikasi tidak berafiliasi dengan MLflow dari Databricks.

## Tujuan

Membangun pipeline machine learning seharusnya tidak mengharuskan pengguna menulis seluruh kode Python dari awal. MLFlow Studio menyediakan alur visual untuk:

1. mengunggah dan memprofilkan data CSV;
2. menentukan tujuan analisis dan kolom target melalui asistensi AI;
3. menyusun pipeline preprocessing secara bertahap;
4. meninjau, menjalankan, menyetujui, melewati, atau mengubah setiap langkah;
5. melatih dan membandingkan model; serta
6. mengekspor dataset, kode, model, dan proyek.

AI berperan sebagai asisten pembuat rekomendasi dan generator draft kode—bukan pengganti keputusan pengguna. Kode yang dihasilkan tetap divalidasi sebelum dieksekusi, dan setiap langkah pipeline dapat ditinjau pengguna.

## Fitur Utama

- **Impor dan profiling CSV** — membaca struktur dataset, tipe kolom, statistik, pratinjau data, dan rekomendasi kolom.
- **Objective interview** — percakapan AI untuk merumuskan target, tipe masalah, strategi pelatihan, dan kandidat algoritma.
- **Pipeline preprocessing bertahap** — perencanaan langkah, rekomendasi teknik, parameter yang dapat diubah, serta kontrol setujui/lewati/regenerasi/tambah/hapus langkah.
- **Eksekusi stateful** — setiap sesi dapat menggunakan kernel Jupyter terisolasi agar transformasi data berlanjut antar-langkah dan dapat dipulihkan saat gagal.
- **Pelatihan dan evaluasi model** — mendukung perbandingan beberapa model, metrik, tuning, peringatan kualitas data, dan visualisasi evaluasi.
- **Visualisasi** — termasuk confusion matrix, ROC curve, precision–recall curve, feature importance, dan residual plot sesuai tipe masalah.
- **Multi-provider AI** — konfigurasi 9Router, Gemini, Claude, atau OpenAI dari pengaturan aplikasi.
- **Memori AI dan library langkah** — menyimpan konteks chat, memori episodik/prosedural, diagnosis kegagalan, prompt patch, dan langkah kustom.
- **Project persistence** — ekspor/impor proyek `.mlflow`, termasuk pemeriksaan konflik target dan mekanisme publish yang lebih aman.
- **Diagnostik dan notifikasi** — pencatatan kejadian aplikasi, korelasi pipeline, notifikasi kesalahan, dan akses ke direktori log.
- **Manajemen paket Python** — melihat, memasang, atau menghapus paket melalui aplikasi.

## Alur Pengguna

1. Pengguna mengunggah satu atau lebih file CSV.
2. Python Engine membuat profil dataset dan menampilkan pratinjau data.
3. Pengguna menjelaskan tujuan analisis; AI membantu menyusun *objective specification*.
4. Pengguna memilih target, strategi pelatihan, dan/atau algoritma yang direkomendasikan.
5. Rust backend meminta AI membuat rencana pipeline preprocessing.
6. Setiap kartu langkah menampilkan tujuan, teknik, parameter, dan draft kode Python.
7. Pengguna menjalankan lalu menyetujui, melewati, mengubah, atau meregenerasi langkah tersebut.
8. Setelah data siap, pengguna melatih model dan meninjau metrik serta visualisasi.
9. Hasil dapat diekspor sebagai data, kode/model, atau arsip proyek `.mlflow`.

## Arsitektur

| Lapisan | Teknologi | Tanggung jawab |
| --- | --- | --- |
| Desktop shell & orchestrator | Tauri v2, Rust | Menjalankan aplikasi native, command IPC, SQLite, provider AI, keamanan, persistensi proyek, dan klien sidecar. |
| Antarmuka pengguna | React 19, TypeScript, Tailwind CSS v4, Zustand | Workspace desktop, upload, pipeline cards, chat, pengaturan, editor Python, hasil pelatihan, dan notifikasi. |
| Mesin ML | FastAPI, Python | Profiling data, validasi script, session kernel Jupyter, eksekusi langkah, pelatihan, evaluasi, visualisasi, dan manajemen paket. |
| Penyimpanan lokal | SQLite | Konfigurasi provider, sesi, langkah pipeline, chat, penggunaan token, memori AI, dan metadata proyek. |
| Provider AI | 9Router, Gemini, Claude, OpenAI | Membantu interview objective, perencanaan pipeline, pembuatan/revisi kode, dan chat. |

### Komunikasi Antar-Lapisan

- Frontend memanggil command Tauri melalui IPC.
- Backend Rust memegang logika orkestrasi dan menghubungi FastAPI sidecar pada `http://127.0.0.1:47821`.
- Rust, bukan Python, menangani komunikasi dengan provider AI.
- Sidecar Python mengelola aktivitas machine learning dan menjalankan kode pengguna/AI setelah validasi AST.

## Struktur Repository

```text
.
├── src/                    # Frontend React/TypeScript
│   ├── features/           # Workflow UI per domain
│   ├── shared/             # Komponen/primitif dan utilitas lintas fitur
│   ├── stores/             # Zustand state lintas fitur
│   └── types/              # Kontrak TypeScript lintas domain
├── src-tauri/              # Desktop backend Rust/Tauri
│   └── src/
│       ├── ai/             # Router provider, prompt engine, dan memory AI
│       ├── commands/       # Tauri command boundary
│       ├── db/             # SQLite schema, migrasi, dan query
│       ├── diagnostics/    # Logging dan event diagnostik
│       ├── models/         # Kontrak domain Rust
│       ├── security/       # Enkripsi rahasia/API key
│       ├── sidecar/        # Klien Python Engine
│       └── workspace/      # Sesi, pipeline, dan format proyek
├── python-engine/          # FastAPI machine-learning sidecar
│   ├── core/               # Profiling, kernel, training, evaluator, visualizer
│   ├── models/             # Skema Pydantic
│   ├── routers/            # Endpoint FastAPI tipis
│   ├── utils/              # Validator AST dan sandbox
│   └── tests/              # Pytest unit/regression/integration tests
├── ai-reference/           # Prompt dan referensi yang dipakai AI
├── docs/                   # Spesifikasi desain dan dokumentasi agen
└── scripts/                # Helper development
```

## Keamanan dan Keandalan

- **Validasi AST sebelum eksekusi:** script Python harus lolos parsing AST, aturan import, dan pemeriksaan pola berbahaya.
- **Import terbatas:** runtime script hanya mengizinkan library analitik/ML yang disetujui, seperti `pandas`, `numpy`, `sklearn`, `matplotlib`, `seaborn`, dan `scipy`.
- **Blokir operasi berisiko:** akses seperti `open`, `exec`, `eval`, import sistem/jaringan, dan pola introspeksi berbahaya ditolak.
- **Eksekusi terisolasi:** eksekusi stateless memiliki sandbox dan batas waktu; eksekusi stateful memakai kernel Jupyter per sesi dengan pengelolaan lifecycle dan rollback data.
- **Penyimpanan API key lokal:** credential provider disimpan di SQLite dan dienkripsi AES-256-GCM dengan kunci yang diturunkan dari identitas mesin. Credential tidak dirancang untuk dipindahkan antar-mesin.
- **CSP Tauri:** aplikasi menerapkan Content Security Policy untuk membatasi sumber skrip, koneksi, gambar, dan style.
- **SQLite dengan migrasi aditif:** database aplikasi dibuat/migrasikan saat startup dan melakukan WAL checkpoint berkala.

## Teknologi Utama

### Frontend dan Desktop

- Tauri v2 dan Rust
- React 19 dan TypeScript
- Vite dan Tailwind CSS v4
- Zustand untuk state global
- CodeMirror untuk editor Python
- Vitest dan React Testing Library

### Python Engine dan Machine Learning

- FastAPI dan Uvicorn
- Pandas, NumPy, SciPy, Matplotlib, Seaborn
- scikit-learn
- XGBoost, LightGBM, dan CatBoost
- Jupyter Client, IPyKernel, dan PyZMQ
- PyInstaller untuk distribusi Python Engine

## Persyaratan Pengembangan

- Node.js dan npm
- Rust toolchain yang kompatibel dengan Tauri v2
- Python 3 dengan `venv` (disarankan)
- Dependensi sistem Tauri sesuai platform pengembangan

Proyek saat ini dikonfigurasi dan terutama dikembangkan untuk Windows.

## Instalasi

```bash
git clone https://github.com/muhammadRidha-15/Machine-learning-AI-Generation.git
cd Machine-learning-AI-Generation
npm install
```

Siapkan environment Python:

```bash
cd python-engine
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
cd ..
```

> Pada macOS/Linux, aktifkan environment dengan `source .venv/bin/activate`.

## Menjalankan Aplikasi

Jalankan Python Engine dan Vite bersama-sama melalui command berikut:

```bash
npm run dev:all
```

Lalu buka shell desktop Tauri:

```bash
npm run tauri dev
```

Alamat pengembangan yang digunakan:

| Layanan | Alamat |
| --- | --- |
| Vite | `http://localhost:51420` |
| FastAPI Python Engine | `http://127.0.0.1:47821` |
| 9Router default | `http://localhost:20128/v1` |

Konfigurasikan API key dan model AI dari menu **Settings** setelah aplikasi dibuka. Jangan menyimpan credential di source code, commit, atau file konfigurasi yang dibagikan.

## Perintah yang Tersedia

| Perintah | Fungsi |
| --- | --- |
| `npm run dev` | Menjalankan Vite saja. |
| `npm run dev:all` | Menjalankan Vite dan Python Engine. |
| `npm run tauri dev` | Menjalankan aplikasi desktop dalam mode pengembangan. |
| `npm run build` | Type-check TypeScript dan membuat build frontend. |
| `npm test` | Menjalankan test frontend dengan Vitest. |
| `npm run test:watch` | Menjalankan Vitest dalam mode watch. |
| `cd src-tauri && cargo check` | Memeriksa kompilasi Rust. |
| `pytest python-engine/tests` | Menjalankan test Python Engine dari root repository. |

## Status Pengembangan

Fondasi aplikasi, ingestion/profiling, preprocessing, refactor arsitektur, training/evaluation, AI memory, dan multi-provider AI telah diimplementasikan. Fokus berikutnya adalah penyelesaian **Phase 7**:

- browser riwayat sesi;
- packaging Python Engine sebagai binary PyInstaller mandiri; dan
- installer desktop Windows satu klik.

Pengembangan juga mencakup eksperimen lanjutan untuk template pipeline/memori AI serta lapisan penjelasan AI yang terpisah dan dapat di-cache.

## Batasan Penting

- Aplikasi membantu membangun pipeline; kualitas hasil tetap bergantung pada data, objective, evaluasi, dan keputusan pengguna.
- Generated script adalah draft yang harus ditinjau sebelum disetujui untuk workflow nyata.
- Enkripsi credential berbasis identitas mesin, sehingga database credential tidak portabel ke komputer lain.
- Dukungan distribusi lintas platform dan installer mandiri masih dalam pengembangan.

## Kontribusi

Sebelum mengubah kode, ikuti aturan pada `AGENTS.md` dan dokumentasi struktur proyek. Prinsip utamanya:

- pertahankan entry point tetap tipis;
- tempatkan fitur UI dalam `src/features/<feature>/`;
- gunakan primitive UI bersama yang tersedia;
- tempatkan command Tauri sebagai boundary tipis dan logika domain pada layer yang sesuai;
- validasi setiap script Python sebelum dieksekusi; dan
- jangan menambahkan dependency baru tanpa alasan dan persetujuan yang jelas.

## Lisensi

Belum ada lisensi publik yang ditetapkan untuk repository ini.
