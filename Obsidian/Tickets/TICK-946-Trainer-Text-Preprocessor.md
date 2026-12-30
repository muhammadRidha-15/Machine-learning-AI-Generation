# TICK-946 — Cabang Teks di Trainer dan Ekspor Standalone

**Status:** ✅ Implementasi selesai & di-commit `b961e44` — tes otomatis lulus  
**Prioritas:** Medium  
**Domain:** Python Trainer / Export  
**Tanggal dibuat:** 2026-12-03  
**Tanggal implementasi:** 2026-12-11  
**Dependency:** TICK-944

## Tujuan

Membuat `/trainer/train` dan skrip ekspor tidak meng-One-Hot kolom teks, tetapi memakai TF-IDF yang fit hanya pada data latih. Ini menyelaraskan jalur API trainer dengan pipeline step yang sudah berjalan di kernel.

## Ruang Lingkup

- `python-engine/core/trainer.py`:
  - Ubah `_build_preprocessor(numeric_cols, categorical_cols, text_cols, model_cls, text_params)`.
  - Tambah `TfidfVectorizer` di dalam `ColumnTransformer`; `fit` otomatis hanya pada `X_train` karena berada di dalam pipeline.
  - Parameter teks: `max_features` (default 2000), `ngram_range` dari `ngram_min`/`ngram_max`, `min_df`, `lowercase`, `stop_words` (khusus `indonesian`, gunakan daftar lokal karena bukan opsi bawaan scikit-learn).
  - `train_model`: pisahkan `text_cols` dari `categorical_cols` berdasarkan `text_columns` yang dikirim atau deteksi lokal yang sama dengan profiler; jangan menebak hanya dari dtype.
  - Tangani keluaran sparse: tentukan `sparse_threshold` dan strategi aman untuk model yang tidak menerima sparse, dengan batas fitur yang jelas.
  - Pastikan `get_clean_feature_names` dan `feature_names` tetap benar untuk kolom TF-IDF.
- `src-tauri/src/sidecar/client.rs` dan `src-tauri/src/commands/model.rs`: kirim `text_columns` dari profil sesi ke `/trainer/train`.
- `python-engine/routers/trainer.py`: teruskan parameter teks baru.
- `python-engine/core/trainer_export.py`: tambah cabang `text` pada `transformers` dan import `TfidfVectorizer`; jangan memakai daftar `categorical_cols` lama untuk kolom teks.
- Test `python-engine/tests/test_trainer.py`: CSV ulasan, assert pipeline berisi `TfidfVectorizer`, bukan `OneHotEncoder` untuk kolom teks; assert skrip ekspor memuat cabang teks dan dapat dijalankan ulang.

## Di Luar Ruang Lingkup

- Planner dan guide langkah teks (TICK-945).
- Template experience (TICK-947).
- Embedding, BERT, atau model bahasa.
- Tuning hyperparameter teks.
- Mengubah jalur eksekusi step training yang saat ini berupa skrip kernel.

## Acceptance Criteria

1. `train_model` dengan kolom teks menghasilkan pipeline berisi `TfidfVectorizer`, bukan `OneHotEncoder`, untuk kolom tersebut.
2. TF-IDF hanya fit pada data latih; tidak ada `fit` pada seluruh `X`.
3. `max_features` default 2000 dan dapat diubah lewat parameter tervalidasi.
4. Model linear/sparse dan model tree/dense sama-sama dapat dilatih, atau gagal dengan pesan yang menjelaskan batasan.
5. Skrip standalone memuat cabang teks dan berjalan pada CSV yang sama.
6. `feature_names` tidak error untuk keluaran TF-IDF.
7. Tes Python terkait lulus.

## Catatan Teknis

- Jalur desktop saat ini mengeksekusi `training` sebagai step skrip di kernel, bukan lewat `cmd_train_model`; tiket ini menjaga API trainer dan ekspor tetap konsisten.
- Titik: `python-engine/core/trainer.py:54-69` (`_build_preprocessor`), `train_model` sekitar baris 126–226, `python-engine/core/trainer_export.py`.
- Jangan memakai `pd.get_dummies` untuk teks; hasilnya akan meledak pada kolom unik.

## Status Verifikasi (2026-12-11, `local/uncommitted`)

- **Implementasi:** `python-engine/core/trainer.py` (`DEFAULT_TEXT_MAX_FEATURES = 2000`, `MAX_TEXT_MAX_FEATURES = 5000`, `INDONESIAN_STOPWORDS` lokal, `_resolve_text_params`, `_split_feature_columns` memakai `_is_text_column`, cabang `TfidfVectorizer` per kolom teks di `ColumnTransformer` dengan `sparse_threshold = 0.0`), `core/trainer_cv.py`, `core/trainer_export.py` (cabang teks + import `TfidfVectorizer` + `fillna("")` + pengecualian dari `categorical_cols`), `models/training_schemas.py`, `routers/trainer.py`, `src-tauri/src/sidecar/client.rs`, `src-tauri/src/commands/model.rs` (kirim `text_cols` dari profil sesi tanpa mengubah signature command Tauri), dan tes baru di `python-engine/tests/test_trainer.py` (termasuk eksekusi skrip ekspor via `subprocess`).
- **Verifikasi otomatis:** `pytest python-engine/tests -q` **208 lulus** (`test_trainer.py` 42 lulus), `cargo check` 0 error, `cargo test --lib` **310 lulus**. Belum di-commit.
