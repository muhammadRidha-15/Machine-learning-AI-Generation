# TICK-945 — Step Teks First-Class: `text_cleaning` dan `text_vectorization`

**Status:** ✅ Implementasi selesai & di-commit `7e5241f` — tes otomatis lulus; uji desktop dengan provider nyata belum  
**Prioritas:** High  
**Domain:** Pipeline Semantics / Prompt / Preprocessing Guide  
**Tanggal dibuat:** 2026-12-03  
**Tanggal implementasi:** 2026-12-11  
**Dependency:** [[TICK-944-Text-Column-Detection]], [[TICK-953-Dynamic-Step-Catalog-Orchestration]] (`step_catalog` & 3 zona `phase`, sesuai `DEC-051`)

> **Penyelarasan `DEC-051` (2026-12-11):** `text_cleaning` (`phase: pre_split`) dan `text_vectorization` (`phase: post_split_feature`) didaftarkan sebagai entri built-in kanonik pada `step_catalog` (menggantikan tabel 12-rank hardcoded); panduan grafik diagnostik inline teks (distribusi panjang kata / top fitur TF-IDF train-only) mengikuti pola [[TICK-954-Inline-Preprocessing-Diagnostic-Plots]].

## Tujuan

Memberi planner dua langkah teks eksplisit dengan urutan, panduan, dan aturan leakage yang jelas, sehingga pipeline sentimen tidak bergantung pada kebetulan prompt generik.

## Ruang Lingkup

- `src-tauri/src/workspace/step_catalog.rs` & `pipeline_semantics.rs` (`DEC-051`):
  - Daftarkan `text_cleaning` sebagai entri built-in kanonik dengan `phase: pre_split` (alias kompatibilitas: `clean_text` → `text_cleaning`).
  - Daftarkan `text_vectorization` sebagai entri built-in kanonik dengan `phase: post_split_feature` (selalu setelah `split_data` dan sebelum `train_test_data`/`training`).
- `src-tauri/src/ai/engine/prompt_engine.rs`: map `text_cleaning` → `text-cleaning-guide.md`, `text_vectorization` → `text-vectorization-guide.md`.
- Guide baru di `ai-reference/preprocessing/`:
  - `text-cleaning-guide.md`: lowercase, HTML/URL/mention/hashtag, emoji, whitespace, baris kosong dan duplikat teks; stopword Indonesia/Inggris opsional; tanpa stemming sebagai default; target tidak boleh dihapus.
  - `text-vectorization-guide.md`: TF-IDF dan CountVectorizer; `max_features` default 2000 dan batas 5000; `ngram_range` lewat `ngram_min`/`ngram_max`; `min_df`; `lowercase`; `stop_words`; `fit` hanya pada `split_set == 'train'`; penamaan kolom `tfidf_...`; penanganan teks kosong.
  - `method-selection-guide.md`: tambah bagian pemilihan metode teks agar Step B punya rujukan saat mengisi `technique_reason`.
- Prompt aktif:
- `ai-reference/prompts/pipeline/plan-pipeline-steps.system.md`: keduanya otomatis tampil melalui `{{step_catalog_index}}` (`TICK-953`); tambahkan aturan pemilihan eksplisit agar keduanya dipilih hanya jika `text_cols` ada (`text_cleaning` pada `pre_split`, `text_vectorization` pada `post_split_feature`).
  - `ai-reference/prompts/pipeline/plan-pipeline-methods.system.md`: wajib menyebut kolom teks dan teknik; alasan memakai `avg_words`/`unique_ratio`.
  - `ai-reference/prompts/pipeline/run-step.system.md`: aturan eksekusi kedua step, termasuk `fit` train-only, batas fitur, dan larangan One-Hot teks mentah.
  - Selaraskan `plan-pipeline.system.md` lama agar daftar tipe tidak menyesatkan.
- Parameter:
  - `text_vectorization`: `max_features` (number), `ngram_min` (number), `ngram_max` (number), `min_df` (number), `lowercase` (boolean), `stop_words` (select: `none`/`english`/`indonesian`; `indonesian` memakai daftar stopword lokal karena scikit-learn tidak menyediakannya).
  - `text_cleaning`: `lowercase` (boolean), `remove_stopwords` (boolean), `stopword_language` (select), `deduplicate` (boolean).
  - Tidak menambah tipe parameter tuple/list.
- `ensure_required_pipeline_steps` tidak memaksa langkah teks; pemilihan tetap oleh planner.
- Test:
  - Rank dan urutan: `text_cleaning` sebelum `split_data`; `text_vectorization` setelah `split_data` sebelum `training`.
  - Planner dengan profil `text_cols` menghasilkan kedua step.
  - Profil tanpa `text_cols` tidak menghasilkan langkah teks.
  - Validasi parameter dan resolusi guide.

## Di Luar Ruang Lingkup

- Implementasi trainer (TICK-946).
- Template experience (TICK-947).
- UI editor khusus langkah teks.
- Dukungan bahasa selain Indonesia dan Inggris.
- Embedding atau model transformer.

## Acceptance Criteria

1. Profil dengan `text_cols` mengusulkan `text_cleaning` sebelum `split_data` dan `text_vectorization` setelah `split_data`.
2. Profil tanpa `text_cols` tidak mengusulkan langkah teks.
3. Step teks masuk tabel rank dan tidak melanggar `validate_pipeline_order`.
4. `read_preprocessing_guide` mengembalikan guide yang benar untuk kedua tipe.
5. Rencana eksekusi memakai `fit` hanya pada baris train dan `max_features` berbatas.
6. Parameter mengikuti kontrak TICK-934 dan lolos validasi.
7. Tes Rust dan fixture prompt lulus.

## Catatan Teknis

- Titik: `src-tauri/src/workspace/pipeline_semantics.rs:58-76`, `src-tauri/src/ai/engine/prompt_engine.rs:112-130`.
- Prompt aktif dipanggil dari `src-tauri/src/commands/pipeline/planning.rs:276-333`.
- `text_vectorization` bersifat stateful; jangan diletakkan di rank 1.
- `datetime_text` tetap ada; `text_cleaning` khusus teks bebas dan tidak menggantikannya.
- `stop_words='indonesian'` bukan opsi bawaan scikit-learn; sediakan daftar lokal di guide/template, jangan meneruskannya mentah ke `TfidfVectorizer`.
- Panel parameter UI tidak ditambahkan; nilai default dipakai dan perubahan lanjutan melalui editor skrip yang sudah ada.

## Status Verifikasi (2026-12-11, `local/uncommitted`)

- **Implementasi:** `step_catalog.rs` (`text_cleaning` `PreSplit` + alias `clean_text`, `text_vectorization` `PostSplitFeature`), `pipeline_semantics.rs`, `prompt_engine.rs`, `models/step_parameters.rs`, `commands/pipeline/planning.rs` (`text_cols` di Step A/B), `commands/pipeline/execution/parameter_review.rs`, `python-engine/utils/parameter_literals.py` (`OWNERS` untuk `text_vectorization` & `text_cleaning` konservatif) + `test_validate_route.py`, guide baru `ai-reference/preprocessing/{text-cleaning,text-vectorization}-guide.md`, pembaruan `method-selection-guide.md` & prompt `plan-pipeline-{steps,methods}.system.md`, `plan-pipeline.system.md`, `run-step.system.md`.
- **Verifikasi otomatis:** `cargo check` 0 error, `cargo test --lib` **310 lulus**, `pytest python-engine/tests -q` **208 lulus**. Belum di-commit dan uji desktop dengan provider AI nyata belum dijalankan.
