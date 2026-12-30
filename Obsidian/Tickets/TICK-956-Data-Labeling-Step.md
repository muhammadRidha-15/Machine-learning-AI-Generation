# TICK-956 — Step `data_labeling` Lokal (Rule, Threshold, Keyword & Lexicon Sentimen) untuk Dataset Berlabel Maupun Belum Berlabel

**Status:** ✅ Implementasi selesai & di-commit `76d23a4` — lolos `/code-review-and-quality` & tes otomatis (pytest 217, `cargo test --lib` 324, `tsc` bersih, Vitest 52/424); verifikasi desktop belum  
**Prioritas:** High  
**Domain:** Objective Interview / Pipeline Semantics / Python Library Catalog / Preprocessing Guide  
**Tanggal dibuat:** 2026-12-11  
**Dependency:** [[TICK-953-Dynamic-Step-Catalog-Orchestration]], [[TICK-945-Text-Step-Types]], [[TICK-954-Inline-Preprocessing-Diagnostic-Plots]], [[TICK-955-Curated-Library-Catalog]]. Terkait `ADHOC-030`.

## Tujuan

Memungkinkan aplikasi membangun pipeline klasifikasi **bahkan ketika dataset CSV pengguna belum memiliki kolom label/target** (mis. CSV komentar/ulasan mentah, atau data tabular numerik yang perlu dikelompokkan jadi kelas sesuai keinginan pengguna), menggunakan **pelabelan lokal 100% di Python** (0 token AI per baris, cepat, dan aman secara privasi `TICK-932`).

## Latar Masalah

1. `step_catalog.rs` belum memiliki step built-in `data_labeling`; [run-step.system.md](file:///C:/Users/Administrator/orca/workspaces/Machine-learning-AI-Generation/Memory/ai-reference/prompts/pipeline/run-step.system.md) melarang step preprocessing mengubah/membuat `target_column` (kecuali pengecualian kecil binarisasi di `feature_engineering`).
2. `ObjectiveSpec.target_label_transform` (`models/pipeline.rs:129-144`, `src/types/index.ts:1-8`, `interview.system.md`) baru mendukung `binary_threshold` / `mapping` untuk kolom target numerik yang sudah ada, dan field tersebut **belum diteruskan** ke prompt planner Step A/B (`commands/pipeline/planning.rs`).
3. Ketika pengguna mengunggah CSV komentar tanpa kolom target, alur Objective Interview tidak memandu pembuatan kolom target baru, dan tidak ada library lexicon sentimen offline untuk auto-labeling teks.
4. Di jalur StepCard, target string hasil labeling (mis. `"positif"/"netral"/"negatif"`) belum dijamin konsisten di-`LabelEncoder` sebelum algoritma yang mensyaratkan target integer (mis. XGBoost/LightGBM).

## Ruang Lingkup

### 1. Kontrak `LabelTransform` & Objective Interview untuk Dataset Tanpa Label
- Perluas `LabelTransform` secara aditif (kompatibel mundur lewat `#[serde(default)]` di `src-tauri/src/models/pipeline.rs` dan opsional di `src/types/index.ts`):
  - Nilai `transform_type` yang didukung: `"binary_threshold" | "mapping" | "keyword_rules" | "lexicon_sentiment" | "none"`.
  - Field aditif opsional: `classes: Option<Vec<String>>` (daftar nama kelas target yang disepakati, mis. `["positif", "netral", "negatif"]`) dan `rule_summary: Option<String>` (ringkasan aturan/kata kunci/sumber pelabelan yang disepakati user).
  - Tetap pertahankan field lama (`column`, `threshold`, `operator`, `label_true`, `label_false`) agar proyek `.mlflow` & DB lama tetap terdeserialisasi bersih.
- Perbarui `ai-reference/prompts/chat/interview.system.md`:
  - Jika dataset belum punya kolom target yang cocok (mis. hanya ada kolom komentar teks atau kolom numerik tanpa kelas), AI Mentor wajib menanyakan: (a) nama kolom target baru (mis. `sentiment` / `label`), (b) daftar kelas yang diinginkan user, dan (c) metode pelabelan lokal yang disepakati (`binary_threshold`, `mapping`, `keyword_rules`, atau `lexicon_sentiment`).
  - AI Mentor tidak boleh memaksa memilih kolom teks/fitur mentah sebagai `target_column` bila user ingin membuat label baru.
- Teruskan `target_label_transform` dari `ObjectiveSpec` (`state.session.get_objective_spec()`) ke prompt Step A dan Step B di `src-tauri/src/commands/pipeline/planning.rs` (hanya bila `Some` dan `transform_type != "none"`).

### 2. Step Built-In `data_labeling` di `step_catalog` (`pre_split`)
- `src-tauri/src/workspace/step_catalog.rs`:
  - Daftarkan `data_labeling` sebagai entri built-in kanonik dengan `phase: StepPhase::PreSplit` (alias kompatibilitas: `labeling`, `target_labeling`, `auto_labeling` → `data_labeling`).
  - Urutan di zona `pre_split`: setelah `load_data` (dan setelah `text_cleaning` bila ada pembersihan teks terlebih dahulu), **selalu sebelum `split_data`** agar target sudah terbentuk sebelum stratified split.
  - Perbarui `enforce_pipeline_structure` / `pipeline_semantics.rs` agar `data_labeling` yang ditempatkan setelah `split_data` digeser ke `pre_split` (setelah `text_cleaning`, sebelum `split_data`).
- `src-tauri/src/models/step_parameters.rs` & `commands/pipeline/execution/parameter_review.rs`:
  - Tetapkan kebijakan parameter `data_labeling` secara eksplisit (mis. `ParameterPolicy::Optional` atau kontrak parameter ringan `method`, `target_column`, `source_column` yang tervalidasi tanpa merusak invarian source-proof AST).
- `src-tauri/src/ai/engine/prompt_engine.rs`:
  - Map `data_labeling` → `ai-reference/preprocessing/data-labeling-guide.md`.

### 3. Katalog Library Offline untuk Auto-Labeling Teks (`TICK-955`)
- `python-engine/utils/library_catalog.py` & `python-engine/requirements.txt`:
  - Tambah `vaderSentiment` (`import_name = "vaderSentiment"`, `pip_name = "vaderSentiment"`, `tier = "default"`, `steps = ("data_labeling",)`, `offline = True`, ~150 KB pure Python) untuk lexicon sentimen Bahasa Inggris offline.
  - Untuk Bahasa Indonesia / multibahasa (atau bila `vaderSentiment` tidak tersedia): sediakan helper lokal offline ringan di sidecar atau pola kamus polaritas + negasi Indonesia (berbasis InSet / daftar polaritas ringkas terstruktur) agar komentar Indonesia & Inggris sama-sama bisa dilabeli tanpa akses internet dan tanpa memanggil LLM.
  - Catatan PyInstaller (Phase 7): catat data lexicon `vaderSentiment` (`--collect-data vaderSentiment`) di dokumentasi bundling nanti.

### 4. Panduan & Prompt (`ai-reference/`)
- Buat `ai-reference/preprocessing/data-labeling-guide.md`:
  - Empat pola kode lokal yang bersih dan read-only terhadap kolom fitur asli:
    1. **Threshold / Binning numerik** (`pd.cut` / `np.where` / `np.select` dari kolom angka/rating).
    2. **Value Mapping** (memetakan nilai/kategori lama ke kelas target baru).
    3. **Keyword / Regex Rules** (mencocokkan kata kunci per kelas pada kolom teks dengan `re` / `.str.contains`, termasuk kelas default/fallback).
    4. **Lexicon Sentimen Offline** (`vaderSentiment.SentimentIntensityAnalyzer` untuk teks Inggris; skor polaritas kata + penanganan negasi `"tidak"/"bukan"/"kurang"` untuk teks Indonesia; threshold compound/skor menjadi `positif`/`netral`/`negatif`).
  - Wajib **menghapus kolom sumber yang menjadi rumus deterministik target** (mis. kolom `rating` yang langsung dipakai membuat label `sentiment`) agar tidak terjadi *target leakage* saat training — sedangkan kolom **teks bebas** (`review`/`komentar`) tetap dipertahankan sebagai fitur untuk `text_vectorization`.
  - Wajib menambahkan **1 grafik diagnostik inline** (`TICK-954`): bar chart distribusi jumlah sampel per kelas hasil labeling (`plt.tight_layout(); plt.show(); plt.close()`).
  - Wajib mencetak ringkasan distribusi kelas dan catatan transparan bahwa label merupakan hasil *rule/lexicon auto-labeling* (pseudo-label), bukan anotasi manual manusia.
- Perbarui `ai-reference/prompts/pipeline/plan-pipeline-steps.system.md`, `plan-pipeline-methods.system.md`, `method-selection-guide.md`, dan `run-step.system.md`:
  - Step A mengusulkan `data_labeling` di zona `pre_split` **hanya jika** `target_label_transform` aktif atau `target_column` belum ada di profil dataset (jangan diusulkan jika dataset sudah punya kolom target klasifikasi siap pakai).
  - Pengecualian eksplisit di `run-step.system.md`: step `data_labeling` diizinkan **membuat atau memperbarui `target_column`** dan memverifikasi hasil tidak kosong serta minimal memiliki 2 kelas sebelum lanjut ke `split_data`.
  - Pastikan aturan `train_test_data` / `training` di `run-step.system.md` menerapkan `LabelEncoder` pada `y_train`/`y_test` (fit hanya pada `y_train`) ketika target bertipe string/object agar algoritma seperti XGBoost/LightGBM/ROC-AUC tidak error.

### 5. Verifikasi & Tes
- Tes Rust:
  - `step_catalog.rs` & `pipeline_semantics.rs`: `data_labeling` masuk `BUILTIN_STEPS` (`PreSplit`), alias (`labeling`/`target_labeling`/`auto_labeling`) terkanonisasi, dan urutan `load_data → text_cleaning → data_labeling → split_data → text_vectorization → training` valid tanpa warning (sementara `data_labeling` pasca-split digeser ke `pre_split`).
  - `planning.rs`: `target_label_transform` diteruskan ke prompt Step A/B; profil berlabel tanpa transformasi tidak dipaksa menambah `data_labeling`.
  - `prompt_engine.rs`: `read_preprocessing_guide("data_labeling")` memuat `data-labeling-guide.md`.
  - Deserialisasi mundur `LabelTransform` lama tanpa field `classes`/`rule_summary`.
- Tes Python:
  - `test_library_catalog.py` / `test_script_validator.py`: `vaderSentiment` masuk katalog `default` dan diterima AST validator.
  - Uji eksekusi sandbox/kernel contoh skrip `data_labeling` (threshold, keyword, dan lexicon sentimen) menghasilkan kolom target baru >= 2 kelas + 1 plot distribusi kelas tanpa mengubah fitur teks.
- Tes TypeScript: `npx tsc --noEmit` & `npm test -- --run` tetap lulus.

## Di Luar Ruang Lingkup

- **Mode 2 — AI / LLM Batch-Labeling** (mengirim isi baris teks per batch ke LLM via Rust `AIRouter`): sengaja ditunda sesuai keputusan pengguna (hanya Mode 1 lokal terlebih dahulu).
- Antarmuka editor tabel interaktif untuk koreksi label baris-per-baris di UI (pengguna dapat meninjau pratinjau/distribusi kelas dan menyesuaikan aturan lewat editor kode StepCard atau ekspor CSV berlabel).
- Mengubah protokol benchmark skripsi (`DEC-050` / `LOCK-TICK-940` tetap memakai 100 dataset klasifikasi berlabel baku).
- Model transformer/zero-shot neural (HuggingFace/BERT) untuk auto-labeling.

## Acceptance Criteria

1. Objective Interview dapat menyelesaikan `ObjectiveSpec` untuk dataset tanpa kolom target dengan mengisi nama `target_column` baru dan `target_label_transform` (`binary_threshold` / `mapping` / `keyword_rules` / `lexicon_sentiment`, plus `classes` & `rule_summary`).
2. `step_catalog.rs` & `pipeline_semantics.rs` mengenali `data_labeling` pada zona `pre_split` (setelah `text_cleaning`, sebelum `split_data`) beserta aliasnya, dan memindahkan posisi bila keliru diletakkan pasca-split.
3. `planning.rs` meneruskan konteks `target_label_transform` ke prompt Step A & Step B; Step A hanya merencanakan `data_labeling` saat target belum ada atau membutuhkan transformasi label.
4. `vaderSentiment` terdaftar di `library_catalog.py` (`default`), `requirements.txt`, dan diterima `validator.py`; `data-labeling-guide.md` mencakup 4 pola lokal (threshold, mapping, keyword/regex, lexicon EN/ID), aturan anti-leakage kolom sumber numerik, dan plot distribusi kelas inline.
5. `run-step.system.md` mengizinkan pembuatan/pembaruan `target_column` khusus pada `data_labeling` dan memastikan `LabelEncoder` train-only dipakai pada target string di `train_test_data`/`training`.
6. Deserialisasi proyek/session lama dengan `LabelTransform` versi lama tetap kompatibel tanpa error.
7. `pytest python-engine/tests -q`, `cargo check`, `cargo test --lib`, `npx tsc --noEmit`, dan `npm test -- --run` lulus.

## Catatan Teknis

- Titik utama:
  - `src-tauri/src/models/pipeline.rs:129-151` (`LabelTransform`, `ObjectiveSpec`), `src/types/index.ts:1-20`
  - `src-tauri/src/workspace/step_catalog.rs`, `src-tauri/src/workspace/pipeline_semantics.rs`
  - `src-tauri/src/commands/pipeline/planning.rs`, `src-tauri/src/ai/engine/prompt_engine.rs`
  - `python-engine/utils/library_catalog.py`, `python-engine/requirements.txt`
  - `ai-reference/prompts/chat/interview.system.md`, `ai-reference/prompts/pipeline/{plan-pipeline-steps,plan-pipeline-methods,run-step}.system.md`, `ai-reference/preprocessing/data-labeling-guide.md`
- Risiko *trivial leakage*: jika label dibuat dari rumus deterministik kolom numerik (mis. `label = (rating >= 4)`), kolom `rating` **harus dibuang** setelah `data_labeling` agar model tidak sekadar menghafal kolom `rating` dengan akurasi 100% semu. Sebaliknya, pada pelabelan teks (keyword/lexicon), kolom teks **tetap dipertahankan** karena menjadi input `text_vectorization` (dengan catatan eksplisit bahwa label bersifat *weak/pseudo-label*).
- Risiko kelas tunggal: skrip `data_labeling` harus mengecek `df[target_col].nunique() >= 2`; jika aturan user menghasilkan hanya 1 kelas, tampilkan peringatan/error jelas agar user menyesuaikan threshold/kata kunci sebelum `split_data`.

## Status Implementasi (2026-12-11)

Implemented lokal (`local/uncommitted`), belum di-commit dan belum diuji desktop.

- `models/pipeline.rs` & `src/types/index.ts`, `src/features/objective/interview.types.ts`: `LabelTransform` aditif `classes`/`rule_summary`, union `keyword_rules`/`lexicon_sentiment`, field lama `#[serde(default)]` (proyek `.mlflow` lama tetap terbaca).
- `workspace/step_catalog.rs`: `data_labeling` built-in `PreSplit`, alias `labeling`/`target_labeling`/`auto_labeling`, `enforce_pipeline_structure` memindahkan labeling pasca-split ke `pre_split` dan menaruhnya setelah `text_cleaning`; `workspace/pipeline_semantics.rs` menempatkannya di zona `pre_split`.
- `commands/pipeline/planning.rs`: `target_label_transform` dibaca dari `get_objective_spec()` dan diteruskan sebagai `{{label_transform_instruction}}` (termasuk `target_column_exists`) ke prompt Step A & B.
- `ai/engine/prompt_engine.rs`: `data_labeling` → `ai-reference/preprocessing/data-labeling-guide.md`.
- `python-engine/utils/library_catalog.py` + `requirements.txt`: `vaderSentiment==3.3.2` tier `default` (`steps=("data_labeling",)`), `re` juga mencakup `data_labeling`; validator AST menerima impor dari katalog.
- Guide/prompt: `data-labeling-guide.md` baru (4 pola lokal, anti-leakage kolom numerik, plot distribusi kelas, cek minimal 2 kelas), `interview.system.md` (dataset tanpa target + `classes`/`rule_summary`, v6), `plan-pipeline-steps/methods.system.md`, `method-selection-guide.md` bagian Data Labeling, `run-step.system.md` (izin target khusus `data_labeling`, `LabelEncoder` fit train-only, v6).
- Verifikasi: `cargo test --lib` 321, `pytest python-engine/tests` 214, `tsc --noEmit` bersih, Vitest 52 file / 424 tes (satu kegagalan clipboard flaky, lolos pada run ulang).
