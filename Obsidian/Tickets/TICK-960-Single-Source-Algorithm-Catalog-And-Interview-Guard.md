# TICK-960 — Single-Source Algorithm Catalog (`catalog.json`) & Guard Dinamis Interview/Objective

**Status:** ✅ Selesai — commit `2710505` (2026-12-15); verifikasi desktop dikonfirmasi pengguna 2026-12-18  
**Prioritas:** High  
**Domain:** Architecture / Python Engine / Rust Backend / Prompts / Frontend UI  
**Tanggal dibuat:** 2026-12-15  
**Dependency:** Lanjutan langsung dari [[TICK-959-Consolidate-Five-Core-Algorithms]] (`ADHOC-032`). Terkait `ADHOC-033`.

## Latar Masalah (Hasil Uji Desktop 2026-12-15)

1. **Interview masih menyarankan algoritma terhapus (`Gradient Boosting`) dan lolos masuk ke pemilihan algoritma:**
   - `ai-reference/prompts/chat/interview.system.md` tidak mencantumkan daftar algoritma yang didukung sistem, dan `src-tauri/src/commands/pipeline/interview.rs` merendernya dengan `&[]` tanpa menyuntikkan katalog aktif.
   - `cmd_interview_chat` (`interview.rs`) dan `cmd_finalize_objective` (`objective.rs`) meneruskan dan menyimpan `spec.algorithm` serta `spec.multi_model_candidates` mentah tanpa validasi/sanitasi terhadap allowlist `task_registry`.
   - Frontend (`useAlgorithmDraft.ts`) langsung memuat nilai tersebut ke state draft pilihan algoritma sehingga algoritma yang sudah dihapus tetap muncul sebagai kandidat.
2. **Penambahan/pengubahan algoritma saat ini tersebar di banyak file:**
   - Daftar algoritma, alias, `default_candidates`, `requires_scaling`, `init_snippet`, `guide_file`, penjelasan UI, dan daftar prompt terduplikasi di `src/types/algorithms.ts`, `src/shared/types/taskTypes.ts`, `src-tauri/src/workspace/task_registry.rs`, `src-tauri/src/ai/engine/prompt_engine.rs`, `python-engine/core/algorithm_registry.py`, `python-engine/core/task_types.py`, `python-engine/core/trainer.py`, serta 3 file prompt (`interview.system.md`, `recommend.system.md`, `validate.system.md`).

## Tujuan

1. Menjadikan **satu file tunggal** — `ai-reference/algorithms/catalog.json` — sebagai **Single Source of Truth (SSOT)** untuk seluruh katalog algoritma di **Frontend (TypeScript/Vite)**, **Backend (Rust)**, **Sidecar (Python)**, dan **AI Prompts** (Interview, Recommend, Validate).
2. Menutup kebocoran algoritma tidak didukung pada jalur **Interview** (`cmd_interview_chat`) dan **Finalisasi Objective** (`cmd_finalize_objective`) dengan injeksi dinamis `{{supported_algorithms}}` + sanitasi/validasi berbasis katalog tunggal.
3. Memastikan di masa depan menambah/menghapus algoritma cukup dengan **mengedit `ai-reference/algorithms/catalog.json`** (opsional menambah file guide `.md` dan memasang library bila 3rd-party), tanpa harus menyinkronkan banyak file kode secara manual.

## Desain Arsitektur — Satu File Sumber Tunggal

### 1. File Katalog Tunggal: `ai-reference/algorithms/catalog.json`

Berisi metadata lengkap per algoritma klasifikasi (saat ini tepat 5 model inti hasil TICK-959):
- `id` (mis. `"xgboost"`, `"random_forest"`, `"logistic_regression"`, `"svm"`, `"mlp_classifier"`)
- `name` (nama kanonik resmi di UI & prompt)
- `category` (`"classification"`)
- `description` (deskripsi lengkap UI)
- `short_explanation` (penjelasan ringkas kandidat & rekomendasi)
- `icon` (nama ikon UI)
- `base_score` (skor dasar heuristik `algorithm_service.rs`)
- `default_candidate` (`boolean` — menentukan keikutsertaan di default multi-model)
- `requires_scaling` (`boolean` — dibaca oleh UI dan `trainer.py` untuk `StandardScaler`)
- `handles_categorical_natively` (`boolean`)
- `availability` (`"stable" | "beta" | "experimental"`)
- `python_module` & `python_class` (mis. `"xgboost"` / `"XGBClassifier"`)
- `required_package` (`string | null`, mis. `"xgboost"` untuk pesan error jelas bila belum terpasang)
- `init_snippet` (snippet inisialisasi Python ringkas untuk multi-model prompt)
- `guide_file` (path relatif di bawah `ai-reference/algorithms/`, mis. `"classification/xgboost.md"`)
- `aliases` (array string normalisasi, satu sumber untuk Rust, Python, dan TypeScript)

### 2. Konsumen Per Lapisan (Zero New Dependencies)

- **Rust Backend:**
  - `src-tauri/src/workspace/task_registry.rs`: memuat `include_str!("../../../ai-reference/algorithms/catalog.json")` sekali lewat `std::sync::OnceLock` + `serde_json` (tertanam saat compile, aman untuk dev, unit test, maupun installer desktop).
  - Menjadi sumber tunggal untuk: `algorithm_candidates`, `default_candidates`, `canonical_algorithm_name`, `is_supported_algorithm`, `supported_algorithms_prompt_block()` (teks terformat untuk prompt AI), lookup `guide_file`, dan lookup `init_snippet`.
  - `src-tauri/src/ai/engine/prompt_engine.rs`: `resolve_algorithm_guide_file()` dan `get_algorithm_init_snippet()` membaca dari katalog Rust (bukan `if/else` hardcoded).
  - `src-tauri/src/commands/pipeline/interview.rs`:
    - Suntikkan `{{supported_algorithms}}` dari katalog aktif ke `chat/interview.system.md` saat `cmd_interview_chat`.
    - Saat mem-parse `meta.spec`, sanitasi `spec.algorithm` dan `spec.multi_model_candidates` terhadap katalog: normalisasi alias ke nama kanonik, **buang** kandidat di luar katalog (seperti `Gradient Boosting`), dan bila `spec.algorithm` tidak valid, kosongkan (`None`) atau jangan loloskan nama terhapus ke UI (dan bila `training_mode == "multi"` menyisakan `< 2` kandidat valid, jangan biarkan kandidat terhapus tertinggal).
  - `src-tauri/src/commands/pipeline/objective.rs`:
    - `cmd_finalize_objective` memvalidasi `spec.algorithm` (jika ada) dan seluruh `spec.multi_model_candidates` terhadap `task_registry` (dengan pesan error Bahasa Indonesia jelas bila mengandung algoritma tidak didukung), serta menormalisasi ke nama kanonik sebelum disimpan ke DB & session.
  - `src-tauri/src/commands/pipeline/algorithm.rs`:
    - Suntikkan `{{supported_algorithms}}` ke `algorithm/recommend.system.md` dan `algorithm/validate.system.md`.
- **AI Prompts (`ai-reference/prompts/`):**
  - `chat/interview.system.md`: gunakan `{{supported_algorithms}}`, tegaskan AI **hanya** boleh menyarankan & mengisi `spec.algorithm` / `spec.multi_model_candidates` dari daftar tersebut (dilarang menyarankan algoritma di luar daftar seperti `Gradient Boosting`, `LightGBM`, `CatBoost`, `Decision Tree`, `KNN`, `Naive Bayes`), dan perbarui acuan jumlah kandidat multi-model (minimal 2 hingga seluruh algoritma yang tersedia, bukan terpaku 3).
  - `algorithm/recommend.system.md` & `algorithm/validate.system.md`: gunakan `{{supported_algorithms}}` alih-alih daftar hardcoded.
- **Python Engine:**
  - `python-engine/core/algorithm_registry.py`: baca `ai-reference/algorithms/catalog.json` (mendukung path repo & fallback `sys._MEIPASS` PyInstaller), impor kelas model secara dinamis dengan `importlib.import_module` (hanya dari file katalog terpercaya, bukan input pengguna), tangkap `ImportError` per entry dengan pesan jelas menyebut `required_package` (tetap mempertahankan semantik L3 untuk `xgboost`), bangun peta normalisasi dari `id` + `name` + `aliases`, dan sediakan helper `get_scale_sensitive_models()` / `is_scale_sensitive()` dari field `requires_scaling`.
  - `python-engine/core/task_types.py`: turunkan `TASK_TYPES[0].candidates` langsung dari entri `default_candidate == true` di `catalog.json`.
  - `python-engine/core/trainer.py`: turunkan `SCALE_SENSITIVE_MODELS` dari katalog (`requires_scaling == true`).
- **Frontend TypeScript:**
  - `src/types/algorithms.ts`: impor langsung `../../ai-reference/algorithms/catalog.json` (`resolveJsonModule: true` sudah aktif di `tsconfig.json`), bangun `ALGORITHMS`, `SUPPORTED_ALIASES`, dan helper lookup secara dinamis dari JSON tanpa menduplikasi daftar algoritma. (Pertahankan tipe publik & export yang ada agar tidak merusak consumer.)
  - `src/shared/types/taskTypes.ts`: turunkan `defaultCandidates` dari katalog JSON.
  - `src/features/objective/getAlgorithmOptions.ts`: gunakan `short_explanation` & `base_score` dari katalog JSON sebagai fallback (bukan `if (lowerName.includes(...))` hardcoded).

## Di Luar Ruang Lingkup

- Menambah algoritma baru di luar 5 model inti saat ini (tiket ini memindahkan 5 model inti ke katalog tunggal yang siap diperluas dengan 1 edit file).
- Mengubah file `LOCK-TICK-940` / benchmark terkunci.
- Mengubah perilaku cancel/timeout dari `TICK-958`.
- Menambah dependency baru (crate/pip/npm).

## Acceptance Criteria

1. `ai-reference/algorithms/catalog.json` menjadi satu-satunya sumber daftar algoritma untuk Frontend TS, Rust Backend, Python Engine, dan AI Prompts (`interview`, `recommend`, `validate`).
2. Menambah 1 entri klasifikasi baru yang valid di `catalog.json` (diuji via unit test katalog/loader) otomatis terbaca oleh registry Python, registry & prompt builder Rust, serta parser katalog TS tanpa mengubah kode cabang `if/else` per algoritma.
3. Prompt `chat/interview.system.md`, `algorithm/recommend.system.md`, dan `algorithm/validate.system.md` menerima `{{supported_algorithms}}` secara dinamis dari `catalog.json` (tanpa daftar nama algoritma hardcoded yang bisa drift).
4. `cmd_interview_chat` menyaring/menormalisasi `spec.algorithm` dan `spec.multi_model_candidates` sehingga jika AI tetap mengeluarkan `"Gradient Boosting"` (atau algoritma terhapus lain), algoritma tersebut **tidak pernah lolos** ke frontend / `ObjectiveSpec`.
5. `cmd_finalize_objective` menolak `ObjectiveSpec` yang mengandung algoritma di luar katalog dengan pesan error Bahasa Indonesia yang jelas.
6. Tidak ada nama command Tauri lama yang diubah dan tidak ada dependency baru.
7. Seluruh tes lulus: `pytest python-engine/tests -q`, `cargo test --manifest-path src-tauri/Cargo.toml --lib`, `npx tsc --noEmit`, `npm test`, `npm run build`, dan `graphify update .`.

## Hasil Implementasi (2026-12-15, commit `2710505`)

Dikerjakan via worker OpenCode (`dispatch: ctx_5a895b83b2df`):

- **Katalog Tunggal:** `ai-reference/algorithms/catalog.json` (5 model inti: `xgboost`, `random_forest`, `logistic_regression`, `svm`, `mlp_classifier` lengkap dengan alias, `base_score`, `default_candidate`, `requires_scaling`, `python_module`/`python_class`, `required_package`, `init_snippet`, dan `guide_file`).
- **Rust Backend:**
  - `src-tauri/src/workspace/task_registry.rs`: embed `catalog.json` via `include_str!` + `OnceLock` (tanpa `panic!`/`unwrap()`/`expect()`), menjadi sumber tunggal `algorithm_candidates`, `default_candidates`, `canonical_algorithm_name`, `is_supported_algorithm`, `algorithm_guide_file`, `algorithm_init_snippet`, dan `supported_algorithms_prompt_block`.
  - `src-tauri/src/commands/pipeline/algorithm_service.rs` & `src-tauri/src/ai/engine/prompt_engine.rs`: delegasi ke katalog Rust (`None` untuk algoritma tidak dikenal).
  - `src-tauri/src/commands/pipeline/interview.rs`: menyuntikkan `{{supported_algorithms}}` ke `chat/interview.system.md` dan mensanitasi `meta.spec` (menormalisasi alias sah dan membuang algoritma di luar katalog seperti `Gradient Boosting` sebelum sampai ke frontend).
  - `src-tauri/src/commands/pipeline/objective.rs`: `cmd_finalize_objective` memvalidasi dan menormalisasi `spec.algorithm` + `spec.multi_model_candidates` serta menolak algoritma tidak didukung dengan pesan Bahasa Indonesia jelas.
  - `src-tauri/src/commands/pipeline/algorithm.rs`: menyuntikkan `{{supported_algorithms}}` ke `algorithm/recommend.system.md` dan `algorithm/validate.system.md`.
- **AI Prompts:** `chat/interview.system.md`, `algorithm/recommend.system.md`, dan `algorithm/validate.system.md` memakai `{{supported_algorithms}}` secara dinamis tanpa daftar hardcoded.
- **Python Engine:** `algorithm_registry.py` membaca `catalog.json` (repo + fallback `sys._MEIPASS`), dynamic import `importlib`/`getattr` dengan pesan jelas bila paket `required_package` belum terpasang, serta menyediakan `get_scale_sensitive_models`/`is_scale_sensitive_algorithm`; `task_types.py` menurunkan `default_candidates` dan `trainer.py` menurunkan `SCALE_SENSITIVE_MODELS` dari katalog.
- **Frontend TS:** `src/types/algorithms.ts`, `src/shared/types/taskTypes.ts`, dan `src/features/objective/getAlgorithmOptions.ts` diturunkan langsung dari `ai-reference/algorithms/catalog.json`.
- **Tes baru:** Rust (`task_registry`, `interview`, `objective`), Python (`python-engine/tests/test_algorithm_catalog.py`), Frontend (`src/types/algorithms.test.ts`).
- **Verifikasi otomatis:** `pytest python-engine/tests -q` **254 passed**, `cargo test --lib` **377 passed**, `npx tsc --noEmit` **0 error**, `npm test` **55 file / 441 passed**, `npm run build` **OK** (13.72s), `graphify update .` **OK** (`4520 nodes, 11362 edges`). Uji desktop manual belum dilakukan.

## Verifikasi

```bash
pytest python-engine/tests -q
cargo test --manifest-path src-tauri/Cargo.toml --lib
npx tsc --noEmit
npm test
npm run build
graphify update .
```

Uji manual desktop:
1. Jalankan Interview pada dataset klasifikasi; pastikan AI hanya menyarankan dari 5 model inti (tidak lagi menyarankan `Gradient Boosting`) dan panel pilihan algoritma hanya berisi algoritma sah dari katalog.
