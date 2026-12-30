# TICK-966 — Kontrak Metrik Evaluasi Seragam: Macro F1 Utama + Metrik Per Kelas + PR-AUC

**Status:** 🟡 Implementasi selesai (verifikasi otomatis lulus; commit menunggu review pengguna)
**Prioritas:** High
**Domain:** Evaluation / Metrics / Trainer
**Tanggal dibuat:** 2026-12-27
**Dependency:** [[TICK-964-Target-Encoding-Train-Only]], [[TICK-965-Data-Labeling-NaN-Dan-Validasi-Parameter]]. Terkait [[TICK-967-Quality-Gate-Baseline-Dummy]], [[TICK-969-Test-Set-Integrity-Dan-Metrik-Terpercaya]].

## Tujuan

Menyamakan kontrak metrik di jalur evaluasi aktif: **macro F1** menjadi metrik utama untuk memilih model dan gerbang; wajib melaporkan precision/recall/F1 per kelas dan PR-AUC; `f1_weighted` hanya pelengkap. Metrik dihitung di luar kernel Jupyter pada data uji terkunci (lihat TICK-969).

## Jalur Aktif UI (Acuan Wajib)

UI tidak memanggil `trainer.py`/`trainer_cv.py`/`trainer_diagnostics.py`. Jalur aktif: `pipeline.service.ts:177` → `cmd_run_step` (`execution.rs:1447`) → `run_step_core` → `execute_step_script` (`execution.rs:1303`, sesi `:871`) → `routers/session.py:40-51` → `engine.py:28-42` → `session_manager.py:68-100` → `jupyter_kernel_adapter.py:390-556` (kernel; `execution_output` hanya berisi diagnostics stdout/plots, lihat `:548-556`) → metrik diparsing dari stdout (`execution.rs:905-921`) → disimpan (`execution.rs:940-945`) → `finalize_current_session` (`execution.rs:1088`) → `evaluation_service.rs:142-151`.

Konsekuensi: kontrak metrik harus ditegakkan pada output step `evaluation` di jalur ini (script/template + parser + finalisasi), bukan hanya di modul trainer yang tidak dipakai UI.

## Masalah

- `ai-reference/preprocessing/evaluation-guide.md:15-26` dan `ai-reference/prompts/pipeline/run-step.system.md:102-113` membolehkan `accuracy` sebagai metrik utama; tidak ada kewajiban macro F1, metrik per kelas, atau PR-AUC.
- `python-engine/core/trainer_cv.py:100` memilih `f1_weighted` atau `accuracy`; `trainer_diagnostics.py:159-167` hanya `f1_weighted` + `accuracy` — dan keduanya tidak dipanggil jalur UI.
- `execution.rs:29-124` `extract_metrics_from_stdout` tidak membaca macro F1, per-kelas, atau PR-AUC; F1 tanpa label dianggap weighted (`:60-80`).

## Bukti

| File:baris | Bukti |
| --- | --- |
| `ai-reference/preprocessing/evaluation-guide.md:15-26` | Aturan metrik longgar (`f1_weighted` atau `accuracy`). |
| `ai-reference/prompts/pipeline/run-step.system.md:102-113` | Instruksi evaluasi membolehkan metrik tunggal accuracy. |
| `python-engine/core/trainer_cv.py:100` | Metrik CV bercabang `f1_weighted`/`accuracy`. |
| `python-engine/core/trainer_diagnostics.py:159-167` | Hanya `f1_weighted` dan `accuracy`. |
| `src-tauri/src/commands/pipeline/execution.rs:29-124,905-921` | Parser stdout jadi sumber metrik jalur UI; tanpa macro F1/per-kelas/PR-AUC. |
| `src-tauri/src/workspace/evaluation_service.rs:142-151` | Gate memakai `resolve_test_metric` (f1_weighted/accuracy). |

Status verifikasi: **TERBUKTI**.

## Dampak

- Model yang selalu menebak kelas mayoritas tampak akurat tinggi; macro F1 menangkap kelas minoritas.
- Metrik tidak konsisten antara evaluasi, CV, dan gerbang; perbandingan model tidak adil.
- PR-AUC untuk kelas minoritas tidak tersedia untuk menilai ranking/threshold.

## Ruang Lingkup

1. Kontrak metrik di guide + prompt + parser + finalisasi:
   - Klasifikasi: **macro F1** (`f1_macro`) metrik utama pemilihan model dan gerbang.
   - Wajib: `precision_macro`, `recall_macro`, `f1_macro`; `precision_per_class`, `recall_per_class`, `f1_per_class`; `pr_auc` (per kelas + macro/weighted bila multikelas); `accuracy`; confusion matrix; `f1_weighted` hanya pelengkap.
   - Regresi tetap di luar cakupan.
2. `extract_metrics_from_stdout` dan/atau kanal metrik terstruktur (`TICK-969`) harus membaca kunci baru; F1 macro tidak boleh menimpa `f1_macro` dengan weighted.
3. `evaluation_service`/`quality_gate` memakai `f1_macro` sebagai metrik utama (perubahan gate di TICK-967).
4. Samakan helper metrik di `trainer_diagnostics.py`/`trainer_cv.py` sebagai referensi (dipakai tes dan endpoint non-UI), tetapi jangan mengandalkannya untuk jalur UI.
5. Warning imbalance (mayoritas ≥ 0.9) dan kelas uji < 2 sampel.

## Di Luar Ruang Lingkup

- Mengubah ambang gate/baseline dummy (TICK-967).
- Mengunci y_test di luar kernel (TICK-969).
- Metrik regresi.

## Rancangan Solusi & File Diubah

- `ai-reference/preprocessing/evaluation-guide.md` — kontrak metrik macro F1 + per kelas + PR-AUC.
- `ai-reference/prompts/pipeline/run-step.system.md` — aturan sama untuk step `evaluation`.
- `src-tauri/src/commands/pipeline/execution.rs` — parser metrik (macro F1, per kelas, PR-AUC) / konsumsi kanal terstruktur.
- `src-tauri/src/workspace/quality_gate.rs` + `evaluation_service.rs` — `TestMetric::F1Macro` sebagai utama (dilanjutkan TICK-967).
- `python-engine/core/trainer_diagnostics.py`, `trainer_cv.py` — helper metrik referensi.
- Tes: `python-engine/tests/test_trainer.py`, `test_text_evaluation.py`, tes parser Rust, tes E2E jalur `cmd_run_step`.

## Acceptance Criteria (Teruji Otomatis)

1. **Tes end-to-end jalur aktif (`cmd_run_step` → kernel → parser → finalize):** output evaluasi klasifikasi memuat `f1_macro`, `precision_macro`, `recall_macro`, `precision_per_class`, `recall_per_class`, `f1_per_class`, `pr_auc`, `accuracy`, `f1_weighted`, dan confusion matrix.
2. `f1_macro` menjadi metrik utama pemilihan model dan gerbang; `f1_weighted` hanya pelengkap.
3. Parser membaca `f1_macro` tanpa tercampur `f1_weighted` (tes string stdout macro vs weighted).
4. `trainer_cv.py`/`trainer_diagnostics.py` menghitung set metrik yang sama.
5. Warning imbalance muncul bila proporsi kelas mayoritas ≥ 0.9.
6. `pytest python-engine/tests -q`, `cargo test --lib` lulus.

## Test yang Harus Ditambahkan

- Tes end-to-end jalur `cmd_run_step`: jalankan step `evaluation` di kernel pada fixture klasifikasi tidak seimbang → assert seluruh kunci metrik tersimpan di `execution_output.metrics` dan dipakai finalisasi.
- Tes parser Rust: stdout dengan `F1-Macro`, `Precision (per class)`, `PR-AUC` → kunci benar; `F1-Macro` tidak mengisi `f1_weighted`.
- `test_trainer.py`: set metrik lengkap untuk klasifikasi biner/multikelas.
- Tes warning imbalance.

## Risiko, Pengaruh Data Lama, Rollback

- **Risiko:** kunci metrik baru mengubah ekspektasi UI/DB; pertahankan kunci lama secara aditif dan `f1_macro` sebagai utama.
- **Data lama:** record evaluasi lama tetap; tidak ada migrasi destruktif.
- **Rollback:** revert guide/prompt/parser/helper; skema aditif.

## Ketergantungan & Ukuran

- Dependency: TICK-964, TICK-965 (kontrak preprocessing/labeling stabil).
- Ukuran: **M** (guide/prompt + parser + helper + tes E2E).
