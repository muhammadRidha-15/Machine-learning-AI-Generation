# TICK-949-2 — Hapus Regresi dari Rust Backend dan Prompt

**Status:** ✅ Selesai — commit `1afa9f3`; cargo test 270 lulus  
**Prioritas:** High  
**Domain:** Rust Commands / Planner / Prompt Engine / Prompt Assets  
**Tanggal dibuat:** 2026-12-03  
**Dependency:** TICK-949

## Tujuan

Menjadikan Rust sebagai batas otoritatif yang menolak regresi/clustering/anomaly detection, menghapus cabang non-klasifikasi dari planner dan prompt engine, serta membersihkan prompt/guide agar AI hanya mengusulkan klasifikasi.

> **Revisi (2026-12-05):** clustering dan anomaly detection ikut dihapus (DEC-049); `target_required` dan `plot_residuals` hilang dari registry.

## Ruang Lingkup

### 1. Validasi objective — `src-tauri/src/workspace/pipeline_semantics.rs`

Tambahkan helper dan konstanta di modul yang sudah memiliki semantik pipeline:

```rust
pub(crate) const MAX_CLASSIFICATION_UNIQUE: i64 = 20;
pub(crate) const MAX_CLASSIFICATION_UNIQUE_RATIO: f64 = 0.05;

pub(crate) fn is_supported_problem_type(problem_type: &str) -> bool;
pub(crate) fn validate_objective_target(
    profile: &DatasetProfile,
    problem_type: &str,
    target_column: &str,
    transform_type: Option<&str>,
) -> Result<(), String>;
```

Aturan:

- Izinkan `classification`, `binary_classification`, `multiclass_classification`, `clustering`, `unsupervised`, `anomaly_detection`, `anomaly`.
- Tolak `regression` dengan pesan: `"Regresi belum didukung. Pilih klasifikasi, atau ubah target kontinu menjadi label dengan transformasi ambang/pemetaan."`
- Tolak problem type kosong atau tidak dikenal dengan pesan yang menyebut nilai yang didukung.
- Untuk klasifikasi dengan target terisi:
  - bila `transform_type` adalah `binary_threshold` atau `mapping`, izinkan;
  - bila target bertipe numerik dan `unique_counts[target] > 20` **dan** `unique_count / rows >= 0.05`, tolak dengan saran transformasi label;
  - selain itu izinkan.
- Untuk clustering/anomaly, target boleh kosong.
- Untuk klasifikasi, target kosong ditolak.
- Jika `shape` kosong atau jumlah baris 0, lewati guard kontinu dan biarkan validasi dataset lain yang menangani.
- Jangan memakai `unwrap()` atau `expect()` di jalur validasi; map error ke `String`.

### 2. Command boundary

- `src-tauri/src/commands/pipeline/objective.rs`
  - `cmd_finalize_objective`: panggil validasi **sebelum** `save_session_objective`, `set_problem_type`, `set_target_column`, atau `set_objective_spec`.
  - `cmd_interpret_objective`: validasi `ObjectiveResult` sebelum mengubah state sesi. Jika AI mengembalikan regresi atau target kontinu tanpa transformasi, kembalikan `Err` dan jangan set `problem_type`.
- `src-tauri/src/commands/pipeline/interview.rs`
  - Setelah `parse_markdown_and_meta`, bila `spec` ada dan gagal validasi, kosongkan `spec`, set `is_complete = false`, dan tambahkan pesan koreksi ke `reply`. Jangan mengembalikan spec regresi ke frontend.
  - Perbarui tes yang memakai spec regresi menjadi klasifikasi.
- `src-tauri/src/commands/registry.rs` tidak berubah; tidak ada command baru.

### 3. Fixture tes Rust

- `src-tauri/src/commands/chat/context.rs`: fixture `problem_type: Some("regression")` diubah menjadi `classification`.
- `src-tauri/src/db/memory/tests.rs`: fixture eksperimen `"regression"`/`LinearRegression` diubah menjadi klasifikasi; sesuaikan assertion `find_similar_experiments`.
- `src-tauri/src/db/memory/templates/tests/retrieval.rs`: fixture evaluasi `verified(..., "regression", ...)` diubah menjadi `classification`.
- `src-tauri/src/commands/pipeline/interview.rs`: tes spec regresi diubah menjadi klasifikasi.
- `src-tauri/src/models/pipeline.rs`, `src-tauri/src/commands/pipeline/export.rs`, dan `src-tauri/src/workspace/pipeline_preview_tests.rs` hanya memakai `Logistic Regression` atau klasifikasi; tidak perlu diubah.

### 4. Rekomendasi dan planner

- `src-tauri/src/commands/pipeline/algorithm_service.rs`: hapus cabang `"regression"`; `_` tetap berisi kandidat klasifikasi. Untuk nilai `"regression"` yang masih muncul dari data lama, kembalikan daftar kosong atau error eksplisit, jangan jatuh ke kandidat klasifikasi.
- `src-tauri/src/commands/pipeline/planning.rs`:
  - hapus `PLOT_STEPS_REGRESSION`;
  - `plot_steps_for` hanya mencabang ke clustering atau klasifikasi; nilai `"regression"` mengembalikan katalog kosong, bukan katalog klasifikasi;
  - hapus `.chain(PLOT_STEPS_REGRESSION.iter())` pada `ensure_recommended_technique` dan `ensure_technique_reason`;
  - hapus fallback kandidat regresi; selalu gunakan kandidat klasifikasi.
- `src-tauri/src/commands/pipeline/execution.rs`: hapus fallback kandidat regresi pada `model_comparison`.
- `src-tauri/src/ai/engine/prompt_engine.rs`:
  - hapus `is_regression` dari `resolve_algorithm_guide_file`, `generate_compact_candidate_spec`, dan `get_algorithm_init_snippet`;
  - hapus pemetaan guide `regression/*`, `Ridge`, `Lasso`, `LinearRegression`, `SVR`, dan `MLPRegressor`;
  - pertahankan `LogisticRegression` sebagai classifier;
  - hapus tes `test_get_algorithm_init_snippet_regression`.
- `src-tauri/src/ai/memory/memory_retriever.rs` dan `template_retrieval.rs`: audit agar tidak ada filter atau template khusus regresi. Tidak perlu perubahan struktur bila tidak ada cabang khusus.

### 5. Prompt dan guide aktif

Hapus regresi sebagai pilihan, contoh, kandidat, metrik, dan plot dari:

- `ai-reference/prompts/pipeline/interpret-objective.system.md`
  - `problem_type` hanya `classification` atau `clustering`;
  - target kontinu diarahkan ke transformasi label, bukan regresi.
- `ai-reference/prompts/chat/interview.system.md`
  - nilai yang diizinkan hanya varian klasifikasi dan clustering;
  - larang AI menawarkan regresi.
- `ai-reference/prompts/pipeline/plan-pipeline-steps.system.md`
  - ganti contoh `Ridge`/regressor dengan kandidat klasifikasi;
  - hapus langkah `plot_residuals` dan `plot_prediction_vs_actual`.
- `ai-reference/prompts/pipeline/plan-pipeline-methods.system.md`
  - hapus blok contoh regresi dan aturan kandidat regresi;
  - gunakan metrik klasifikasi.
- `ai-reference/prompts/pipeline/plan-pipeline.system.md`
  - hapus `Linear/Ridge/Lasso` dari daftar scaling dan `mutual_info_regression`/`f_regression` dari feature selection.
- `ai-reference/prompts/pipeline/run-step.system.md`
  - hapus `KFold`/`r2` untuk regresi, `plot_residuals`, `plot_prediction_vs_actual`, dan instruksi `df['residual']`;
  - pertahankan aturan leakage, `StratifiedKFold`, dan evaluasi klasifikasi.
- `ai-reference/prompts/algorithm/recommend.system.md`
  - hapus daftar dan kriteria regresi.
- `ai-reference/prompts/algorithm/validate.system.md`
  - ganti peringatan “classification pada target regresi” dengan penolakan target kontinu dan saran transformasi label.
- `ai-reference/prompts/chat/extract-memory.system.md`
  - ganti contoh “regresi” dengan klasifikasi.
- `ai-reference/skills/specialized-model-qa.md`
  - hapus regresi dari daftar tipe model dan contoh QA.
- `ai-reference/preprocessing/method-selection-guide.md`
  - hapus kandidat regresi dan `Ridge/Lasso` dari contoh scaling;
  - pertahankan panduan klasifikasi.
- `ai-reference/preprocessing/data-splitting-leakage-guide.md`, `feature-selection-guide.md`, `scaling-normalization-guide.md`, `class-balancing-guide.md`, `preprocessing-guide.md`
  - hapus penyebutan regresi yang menyiratkan dukungan; `mutual_info_regression` diganti `mutual_info_classif` bila konteksnya klasifikasi;
  - pada `preprocessing-guide.md`, hapus baris tabel `Regression`.
- `ai-reference/algorithms/regression/`
  - hapus seluruh folder. Jangan membuat folder arsip baru; git history adalah arsip.
- `ai-reference/algorithms/deep-learning/mlp-neural-network.md`
  - hapus bagian MLP Regressor.

## Di Luar Ruang Lingkup

- Perubahan Python Engine (TICK-949-1).
- Perubahan UI (TICK-949-3).
- Menghapus clustering atau anomaly detection.
- Menulis ulang seluruh prompt; hanya hapus/mengganti bagian regresi.

## Acceptance Criteria

1. `cmd_finalize_objective` dan `cmd_interpret_objective` menolak regresi sebelum mengubah state sesi.
2. Target numerik kontinu tanpa `binary_threshold`/`mapping` ditolak dengan pesan yang dapat ditindaklanjuti.
3. Interview tidak mengembalikan spec regresi ke frontend.
4. Tidak ada fallback kandidat regresi di planner atau execution; nilai `"regression"` lama tidak jatuh diam-diam ke kandidat/plot klasifikasi.
5. Prompt engine tidak lagi memetakan guide regresi atau membuat snippet regresor.
6. Prompt/guide aktif tidak menawarkan regresi; folder guide regresi dihapus.
7. Tes Rust lulus, termasuk tes batas 20 nilai unik dan rasio 0,05.
8. `Logistic Regression` tetap dikenali sebagai classifier.

## Catatan Teknis

- Titik: `pipeline_semantics.rs`, `objective.rs`, `interview.rs`, `algorithm_service.rs`, `planning.rs:79-205`, `execution.rs:270-300`, `prompt_engine.rs:209-380`.
- `ObjectiveSpec.problem_type` tetap `String`; validasi runtime adalah sumber kebenaran.
- Jangan menolak `clustering` hanya karena target kosong.
- Jangan menggunakan `unwrap()` pada `unique_counts` atau `dtypes`; nilai bisa tidak ada untuk profil lama.
- Batas 20/0,05 harus sama dengan TICK-949-1. Jika salah satu diubah, ubah keduanya dalam tiket yang sama.
- `plot_prediction_vs_actual` dan `plot_residuals` tidak lagi masuk katalog plot mana pun.
