# TICK-948 — Guardrail dan Bukti Klasifikasi Teks

**Status:** ✅ Selesai di commit `8a25047` — tes otomatis lulus; uji desktop belum  
**Prioritas:** High  
**Domain:** Evaluation / QA  
**Tanggal dibuat:** 2026-12-03  
**Tanggal implementasi:** 2026-12-13  
**Dependency:** TICK-945, TICK-946; TICK-939 untuk pencatatan metrik

## Tujuan

Memastikan pipeline teks menghasilkan evaluasi yang benar (F1 weighted), tidak bocor, dan terbukti pada dataset contoh sentimen.

## Ruang Lingkup

- Aturan evaluasi teks pada `ai-reference/prompts/pipeline/run-step.system.md` dan guide evaluasi:
  - Klasifikasi biner/multikelas memakai `f1_weighted` sebagai metrik utama; tampilkan precision, recall, accuracy, dan confusion matrix.
  - Hanya klasifikasi teks; regresi tidak termasuk ruang lingkup (TICK-949).
  - Peringatan untuk class imbalance, kelas dengan kurang dari 2 sampel, teks kosong, dan jumlah fitur melewati batas.
- Guardrail langkah:
  - `text_vectorization` ditolak atau diperingatkan jika `split_set` belum ada.
  - `max_features` default 2000 dan maksimum 5000.
  - Larangan `fit` pada seluruh `df`.
  - Teks kosong diisi atau dihapus sebelum vektorisasi.
  - Kolom teks tidak boleh menjadi target kecuali dipilih eksplisit.
- Metrik:
  - Label metrik diselaraskan dengan TICK-939 (`f1_weighted`, bukan `accuracy` generik untuk klasifikasi teks).
  - Tidak ada skor sintetis pada jalur yang disentuh.
- Bukti:
  - Fixture CSV `review_text,label` berisi minimal 60 baris dan 2–3 kelas, dalam bahasa Indonesia dan/atau Inggris.
  - Test Python: cleaning → split → TF-IDF → training (model linear) → evaluation; assert metrik `f1` terhitung (0..1, bukan NaN), vectorizer hanya fit pada train, dan skrip berjalan.
  - Test Rust: planner dengan profil teks menghasilkan urutan yang benar; parameter `max_features` divalidasi.
  - Skenario desktop manual: impor CSV komentar, pilih target sentimen, rencanakan, jalankan, lalu periksa F1 dan confusion matrix.
- Catat batas: tanpa stemming/embedding, hanya Indonesia/Inggris, dan hasil tidak stabil pada dataset kecil.

## Di Luar Ruang Lingkup

- Benchmark formal (TICK-940).
- Klaim akurasi produksi atau generalisasi lintas domain.
- Dukungan bahasa di luar Indonesia dan Inggris.
- Penulisan record evaluasi (TICK-939).

## Acceptance Criteria

1. Evaluasi klasifikasi teks melaporkan `f1_weighted` dan confusion matrix.
2. Pipeline tidak memanggil `fit` TF-IDF pada seluruh data.
3. `text_vectorization` sebelum `split_data` ditolak atau diperingatkan dengan pesan jelas.
4. `max_features` di atas 5000 ditolak atau dipotong dengan pesan jelas.
5. Fixture sentimen berjalan end-to-end, menghasilkan metrik `f1` dan confusion matrix, serta artifact model.
6. Tes regresi memastikan langkah non-teks tidak berubah.
7. Tidak ada skor `0.01` atau metrik sintetis pada jalur yang disentuh.

## Catatan Teknis

- `python-engine/core/trainer_diagnostics.py:127-166` sudah memakai `f1_weighted`.
- Aturan evaluasi saat ini ada di `ai-reference/prompts/pipeline/run-step.system.md`.
- TICK-939 bertanggung jawab menulis record; tiket ini memastikan nilai yang ditulis benar.
- Jangan menjanjikan hasil mutlak; F1 bergantung pada data dan pemisahan kelas.

## Status Verifikasi (2026-12-13, commit `8a25047`)

- **Guardrail eksekusi (baru):** `python-engine/utils/step_guards.py` memeriksa skrip `text_vectorization` sebelum eksekusi: `TfidfVectorizer`/`CountVectorizer` wajib ada, `fit`/`fit_transform` harus memakai gerbang latih (`split_set == 'train'`, `is_train`, atau `X_train`) termasuk saat argumen dikirim sebagai keyword (`fit(raw_documents=...)`, `fit_transform(X=...)`), `max_features` 100–5000 (hilang/`None`/negatif ditolak; nama variabel hasil clamp tetap diterima), dan skrip tanpa `split_set`/gerbang latih ditolak.
- **Wiring:** `POST /validate` menerima `step_type` opsional (`models/validate_schemas.py`, `routers/validate.py`, alasan `step_guard`); `SidecarClient::validate_script` meneruskan `step_type` dari `commands/pipeline/execution.rs`, `ai/memory/template_render.rs`, dan `workspace/step_catalog_service.rs`.
- **Batas parameter Rust:** `validate_step_parameters` (`models/step_parameters.rs`) menolak `max_features` di luar 100–5000, `ngram_min`/`ngram_max` di luar 1–3, `min_df` di luar 1–10, dan `ngram_min > ngram_max`; kini ditegakkan di semua jalur tulis parameter (`create_pipeline_steps`, `save_regenerated_step` via `step_type_for`) dan render template (`execution/generation.rs`), bukan hanya `run_parameter_candidates` pada jalur generasi AI.
- **Diagnostik trainer:** `generate_quality_warnings` menambah peringatan `small_class` (< 2 sampel uji), `empty_text` (rasio teks kosong per kolom), dan `text_feature_limit` (total fitur TF-IDF > 5000); `count_text_features` dipakai `trainer.py` dan `trainer_cv.py`.
- **Evaluasi:** guide baru `ai-reference/preprocessing/evaluation-guide.md` (F1 weighted utama, precision/recall/accuracy, confusion matrix, format `print` yang dibaca `extract_metrics_from_stdout`, larangan skor sintetis) dipetakan untuk `evaluation`/`model_qa` di `prompt_engine.rs`; `run-step.system.md` v7 memuat aturan metrik dan output yang sama.
- **Fixture & bukti:** `python-engine/tests/fixtures/sentiment_reviews.csv` (66 baris, `review_text,label`, 3 kelas, Indonesia + Inggris). `tests/test_text_evaluation.py` menjalankan cleaning → split → TF-IDF (dengan `RecordingTfidfVectorizer`) → LogisticRegression → evaluasi di Jupyter kernel: assert `fit_rows == train_rows < 66`, `f1_weighted` 0..1 bukan NaN, precision/recall/accuracy, dan confusion matrix menjumlah ke jumlah baris uji; kasus kedua memakai `train_model` untuk memastikan artifact `.joblib`, metrik, dan confusion matrix.
- **Tes regresi:** `tests/test_step_guards.py` menguji fit train-gated diterima, fit seluruh `df`/`fit_transform` ditolak, `max_features=6000` ditolak, skrip pre-split ditolak, `text_cleaning`/tanpa `step_type` tidak berubah, dan route hanya menegakkan guard saat `step_type` dikirim; `models/step_parameters.rs` menambah tes batas parameter; `planning.rs` menambah tes `finalize_planned_steps` yang mengurutkan `text_cleaning` sebelum `split_data`, `text_vectorization` setelah split dan sebelum `train_test_data`, plus peringatan pemindahan.
- **Verifikasi dijalankan:** `python -m pytest python-engine/tests -q` → **242 lulus**; `pytest tests/test_text_evaluation.py` → **2 lulus**; binary tes Rust lib → **360 lulus** (termasuk `step_parameters`, `planning`, `prompt_engine`, `template_render`, dan tes baru `regenerated_text_vectorization_parameters_enforce_step_bounds`); mutasi guard Python (4) dan mutasi jalur validasi DB Rust tertangkap.
- **Belum diverifikasi:** uji desktop dengan provider AI nyata (impor CSV komentar, rencanakan, jalankan, periksa F1 + confusion matrix); regenerasi otomatis setelah penolakan guard bergantung pada TICK-952.
