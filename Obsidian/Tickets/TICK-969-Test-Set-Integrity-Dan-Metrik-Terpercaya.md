# TICK-969 — `y_test` dan Perhitungan Metrik di Luar Kernel Jupyter

**Status:** Planned
**Prioritas:** High
**Domain:** Pipeline Execution / Evaluation / Metrics Trust
**Tanggal dibuat:** 2026-12-27
**Dependency:** [[TICK-966-Kontrak-Metrik-Evaluasi-Seragam]], [[TICK-967-Quality-Gate-Baseline-Dummy]].

## Tujuan

Mengunci `y_test` dan menghitung metrik evaluasi **di luar kernel Jupyter** (di proses sidecar tepercaya), karena kode user/AI di dalam kernel bisa mengubah variabel, `y_test`, atau output apa pun.

## Jalur Aktif UI (Acuan Wajib)

`pipeline.service.ts:177` → `cmd_run_step` (`execution.rs:1447`) → `run_step_core` → `execute_step_script` (`execution.rs:1303`) → `state.python_client.execute_in_session` (`:871`, `sidecar/client.rs:464`) → `/session/{id}/execute` (`routers/session.py:40-51`) → `engine.py:28-42` → `session_manager.py:68-100` → `jupyter_kernel_adapter.py:390-556` (kernel) → hasil `stdout`/`execution_output` (`execution.rs:905-921`; `execution_output` hanya diagnostics) → `finalize_current_session` (`:1088`) → `evaluation_service.rs:142-151`.

`trainer.py`/`trainer_cv.py`/`trainer_diagnostics.py` **tidak dipanggil** jalur ini. Metrik saat ini diambil dari stdout script (`execution.rs:29-124`) dan tidak terikat pada data uji terkunci.

## Masalah

- `execution.rs:29-...` `extract_metrics_from_stdout` mem-parsing metrik dari stdout; `:905-921` fallback ke stdout bila `metrics` tidak ada.
- Tidak ada penguncian indeks/label uji di engine; kode di kernel bebas mengubah `y_test`, `df`, atau mencetak metrik palsu.
- `jupyter_kernel_adapter.py:548-556` hanya mengembalikan stdout/plots/diagnostics; metrik dihitung di dalam kernel (rentan dimanipulasi).

## Bukti

| File:baris | Bukti |
| --- | --- |
| `src-tauri/src/commands/pipeline/execution.rs:29-124` | Metrik diparsing dari stdout. |
| `src-tauri/src/commands/pipeline/execution.rs:905-921` | Fallback stdout mengisi `metrics`. |
| `python-engine/core/jupyter_kernel_adapter.py:390-556` | Eksekusi dan perhitungan di dalam kernel user. |
| `python-engine/core/session_manager.py:68-100` | Tidak ada penyimpanan/lock `y_test` di luar kernel. |

Status verifikasi: **TERBUKTI**.

## Dampak

- Skor bisa dipalsukan lewat `print("f1_macro: 0.99")` atau dihitung pada data train.
- Quality gate (`TICK-967`) bisa memberi `verified` pada model yang tidak diuji pada test set sebenarnya.
- Integritas bukti skripsi rusak.

## Ruang Lingkup

1. Saat `split_data` dieksekusi, engine di **luar kernel** (proses FastAPI sidecar) menyimpan test lock: indeks baris test, `y_test` asli dari CSV/sumber terpercaya (bukan dari variabel kernel), dan hash-nya.
2. Prediksi test dikeluarkan kernel sebagai artifact terstruktur (mis. `prediction_test`/`prediction_proba_test`); perhitungan metrik (macro F1, per kelas, PR-AUC, confusion matrix, dummy baseline) dilakukan di **luar kernel** terhadap `y_test` terkunci.
3. Kode kernel tidak bisa mengubah `y_test` lock; perubahan pada DataFrame/variabel di kernel tidak memengaruhi metrik final. Metrik dari stdout hanya kompatibilitas bertanda dan tidak dipercaya untuk gate.
4. Baseline `DummyClassifier` (fit `y_train`, nilai `y_test`) dihitung di luar kernel (TICK-967).
5. Evaluasi yang memakai baris train atau mengubah panjang/urutan prediksi ditolak; hash/length `y_test` diverifikasi.
6. Kasus uji: `print` metrik palsu di stdout tidak mengubah metrik tersimpan; ubah `y_test`/`df` di kernel tidak mengubah metrik final; evaluasi train ditolak; ubah label uji tidak mengubah encoding train (bersama TICK-964).

## Di Luar Ruang Lingkup

- Mengubah UI hasil evaluasi.
- Menulis ulang quality gate (TICK-967).
- Isolasi keamanan OS/container di luar sandbox AST.

## Rancangan Solusi & File Diubah

- `python-engine/core/` — penyimpanan test lock di luar kernel (sidecar state per session); helper evaluasi tepercaya di luar kernel; validasi prediksi vs `y_test` lock.
- `python-engine/core/session_manager.py` / `jupyter_kernel_adapter.py` — ekstraksi `prediction_test` dari kernel sebagai data (bukan mengeksekusi metrik di kernel); trusted code (lihat TICK-973).
- `python-engine/routers/session.py` / `engine.py` — endpoint/response metrik terstruktur dari luar kernel.
- `src-tauri/src/commands/pipeline/execution.rs` — `process_execution_metrics`: utamakan metrik terstruktur dari sidecar; stdout fallback tidak menimpa; simpan `{metrics}` dari luar kernel.
- `ai-reference/preprocessing/evaluation-guide.md` — kontrak output prediksi.
- Tes: `python-engine/tests/test_text_evaluation.py`, `test_engine.py`, tes parser Rust, tes E2E `cmd_run_step`.

## Acceptance Criteria (Teruji Otomatis)

1. **Tes end-to-end jalur aktif (`cmd_run_step` step evaluation → finalize):** metrik final dihitung di luar kernel terhadap `y_test` terkunci dan cocok dengan hitung ulang manual.
2. `print("f1_macro: 0.99")` dari script kernel tidak mengubah metrik tersimpan bila prediksi tidak cocok.
3. Mengubah `y_test`/`df` di kernel tidak memengaruhi metrik final (hash/length lock diverifikasi).
4. Evaluasi pada baris train ditolak dengan error jelas.
5. `y_test` lock tidak bisa diubah lewat kode user di kernel.
6. Baseline dummy dihitung di luar kernel dari `y_train`/`y_test` lock.
7. Invarian: ubah label test → fitur encoding train identik (tes gabungan TICK-964).
8. `pytest python-engine/tests -q`, `cargo test --lib` lulus.

## Test yang Harus Ditambahkan

- Tes E2E `cmd_run_step`/kernel: evaluasi sah → metrik = hitung ulang; stdout palsu → ditolak/diabaikan; evaluasi train → ditolak; ubah `y_test` di kernel → terdeteksi.
- Tes Rust: `process_execution_metrics` memprioritaskan metrik terstruktur dari sidecar; fallback stdout tidak menimpa.
- Tes unit lock: hash/length mismatch ditolak.

## Risiko, Pengaruh Data Lama, Rollback

- **Risiko:** proyek lama dengan script evaluasi yang mencetak metrik bebas bisa gagal/berubah status; pesan jelas + mode kompatibilitas bertanda.
- **Data lama:** record evaluasi lama tidak diubah; hanya evaluasi baru memakai lock.
- **Rollback:** revert enforcement; script tersimpan tetap jalan dengan fallback lama.

## Ketergantungan & Ukuran

- Dependency: TICK-966 (kontrak metrik), TICK-967 (kontrak dummy baseline).
- Ukuran: **L** (lock state di luar kernel + metrik terstruktur Rust/Python + tes E2E).
