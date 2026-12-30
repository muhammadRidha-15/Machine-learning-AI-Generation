# TICK-968 — Preprocessing, Split, dan Evaluasi Terdeterminasi di Jalur Aktif

**Status:** Planned
**Prioritas:** High
**Domain:** Pipeline Execution / Preprocessing / Model Comparison
**Tanggal dibuat:** 2026-12-27
**Dependency:** [[TICK-964-Target-Encoding-Train-Only]], [[TICK-966-Kontrak-Metrik-Evaluasi-Seragam]], [[TICK-969-Test-Set-Integrity-Dan-Metrik-Terpercaya]].

## Tujuan

Memindahkan logika step kritis (labeling, split, preprocessing, evaluasi, model comparison) dari kode bebas AI ke template/helper deterministik yang **benar-benar dipanggil jalur UI** (`cmd_run_step` → kernel), sehingga invarian anti-leakage dan konsistensi split tidak bergantung pada kepatuhan LLM.

## Jalur Aktif UI (Acuan Wajib)

`pipeline.service.ts:177` → `cmd_run_step` (`execution.rs:1447`) → `prepare_phase`/`generation::try_template` (`execution.rs:496`, `generation.rs:15-103`) → jika tidak ada template, AI `router.route` (`execution.rs:655-656`) → `execute_step_script` (`execution.rs:1303`) → `/session/{id}/execute` (`routers/session.py:40-51`) → `session_manager.py:68-100` → `jupyter_kernel_adapter.py:390-556`.

**Temuan bypass:** `trainer.py`, `trainer_cv.py`, `trainer_diagnostics.py` tidak pernah dipanggil `cmd_run_step`; `/trainer/train` hanya dipanggil `commands/model.rs:7-34` → `sidecar/client.rs:591-608` (tidak ada pemanggil frontend). Perbaikan harus menyasar template/script di jalur kernel dan `try_template`/`render_template`, bukan hanya modul trainer.

## Masalah

- `ai-reference/prompts/pipeline/run-step.system.md:102-108` masih menginstruksikan `model_comparison` dengan `cross_val_score(candidate, X_train, y_train)` pada data terpraproses → potensi kebocoran CV.
- Step `data_labeling`, `split_data`, preprocessing, evaluasi, `model_comparison` masih kode bebas AI di kernel; kepatuhan hanya bergantung prompt/guard.
- `python-engine/core/trainer_cv.py:112-120` sudah punya pola benar `Pipeline([preprocessor, model])` + `cross_val_score`, tetapi modul itu tidak dipakai UI.

## Bukti

| File:baris | Bukti |
| --- | --- |
| `ai-reference/prompts/pipeline/run-step.system.md:102-108` | `model_comparison` memakai `cross_val_score(candidate, X_train, y_train)` pada data terpraproses. |
| `python-engine/core/trainer_cv.py:112-120` | Pola benar `Pipeline([preprocessor, model])` + CV (tidak dipanggil UI). |
| `src-tauri/src/commands/pipeline/execution.rs:496,655-656,1303` | Jalur aktif: template atau AI → kernel. |
| `src-tauri/src/commands/model.rs:7-34` | `train_model` command terpisah, tanpa pemanggil frontend. |

Status verifikasi: **TERBUKTI (bypass trainer)**.

## Dampak

- Implementasi berbeda antar run (split tidak reproducible, encoding bocor, metrik beda).
- Guard harus mengejar banyak pola kode AI; sulit diaudit.
- Hasil skripsi sulit direproduksi.

## Ruang Lingkup

1. Template/helper deterministik yang dirender jalur aktif (`try_template`/`render_template` di `execution.rs`/`generation.rs`) untuk step kritis:
   - `split_data`: stratified split reproducible dengan seed tersimpan; menyimpan `split_set` dan indeks.
   - `data_labeling`: threshold/mapping/keyword/lexicon sesuai ObjectiveSpec (TICK-965).
   - Preprocessing (imputation, scaling, encoding): fit hanya pada train (Pipeline/OOF; frequency/target encoding train-only sesuai TICK-964).
   - `evaluation`: memakai metrik terpusat di luar kernel (TICK-966/969), output `prediction_*`.
   - `model_comparison`: CV memakai `Pipeline([preprocessor, model])`; prompt tidak lagi memberi contoh data terpraproses.
2. Jalur AI tetap ada untuk step eksperimental/custom, tetapi step kritis default memakai template deterministik; fallback AI tercatat provenance.
3. Parameter template berasal dari ObjectiveSpec/parameter review.
4. Tes end-to-end melalui `cmd_run_step`/kernel: split reproducible, encoding train-only, CV fit preprocessing per fold.

## Di Luar Ruang Lingkup

- Menghapus editor kode StepCard untuk user manual.
- Menulis ulang arsitektur eksekusi Jupyter.
- Mengubah katalog algoritma (TICK-959/960 sudah selesai).

## Rancangan Solusi & File Diubah

- `python-engine/core/` — helper/template deterministik untuk split, labeling, preprocessing, evaluasi, comparison (dipanggil via script yang dirender atau trusted helper kernel).
- `src-tauri/src/commands/pipeline/execution/generation.rs`, `ai/memory/template_render.rs`, `commands/pipeline/execution.rs` — render template deterministik step kritis sebelum fallback AI.
- `ai-reference/prompts/pipeline/run-step.system.md` — perbaiki contoh `model_comparison` (Pipeline + CV per fold).
- Tes: `python-engine/tests/test_trainer.py` (referensi), tes E2E `cmd_run_step`/kernel.

## Acceptance Criteria (Teruji Otomatis)

1. **Tes end-to-end jalur aktif:** step kritis (`split_data`, `data_labeling`, preprocessing, `evaluation`, `model_comparison`) dirender dari template deterministik lewat `try_template` dan dieksekusi di kernel; fallback AI tidak dipakai bila template tersedia.
2. Prompt/guide tidak lagi menyarankan `cross_val_score(candidate, X_train, y_train)` pada data terpraproses; contoh memakai `Pipeline`.
3. Split reproducible: seed sama → `split_set` identik; seed berbeda → berbeda (diuji via `cmd_run_step`).
4. Mengubah label baris uji tidak mengubah fitur/preprocessing train (invarian E2E).
5. CV `model_comparison` memfit preprocessing di dalam fold (tes spy: baris fit = baris fold train).
6. `pytest python-engine/tests -q`, `cargo test --lib`, `npx tsc --noEmit`, `npm test -- --run` lulus.

## Test yang Harus Ditambahkan

- Tes E2E `cmd_run_step`/kernel: pipeline kecil labeling → split → preprocessing → evaluasi; ubah label test → fitur train identik.
- Tes E2E `model_comparison`: preprocessor pencatat fit hanya pada fold train, bukan seluruh X.
- Tes Rust: `try_template` merender template step kritis; parameter dari ObjectiveSpec; fallback AI tidak dipakai.
- Tes determinisme split.

## Risiko, Pengaruh Data Lama, Rollback

- **Risiko:** perubahan jalur generasi mengubah bentuk script tersimpan; pertahankan kompatibilitas parameter/`split_set` dan error jelas.
- **Data lama:** proyek lama tetap menjalankan script tersimpan; regenerasi memakai template baru. Tidak ada migrasi DB wajib.
- **Rollback:** feature flag/konstanta untuk kembali ke jalur AI bila template gagal; revert file template/render.

## Ketergantungan & Ukuran

- Dependency: TICK-964, TICK-966, TICK-969.
- Ukuran: **L** (template Python + jalur generasi Rust + tes E2E kernel).
