# TICK-967 — Quality Gate Macro F1 vs `DummyClassifier` (Fit `y_train`, Nilai `y_test`)

**Status:** 🟡 Implementasi selesai (verifikasi otomatis lulus; commit menunggu review pengguna)
**Prioritas:** High
**Domain:** Quality Gate / Evaluation / Memory Promotion
**Tanggal dibuat:** 2026-12-27
**Dependency:** [[TICK-966-Kontrak-Metrik-Evaluasi-Seragam]]. Terkait [[TICK-969-Test-Set-Integrity-Dan-Metrik-Terpercaya]].

## Tujuan

Memastikan status `verified` hanya diberikan jika model mengalahkan `DummyClassifier(strategy="most_frequent")` pada **macro F1**; dummy di-fit pada `y_train` dan dinilai pada `y_test`. Model yang selalu menebak kelas normal tidak boleh `verified`.

## Jalur Aktif UI (Acuan Wajib)

Gerbang dipanggil otomatis setelah step `evaluation` sukses: `cmd_run_step` (`src-tauri/src/commands/pipeline/execution.rs:1447`) → `record_step_outcomes_and_memory` (`:1472`) → `finalize_current_session` (`:1088`) → `evaluation_service.rs:57-151` → `quality_gate.rs:152-204` → `classify_status` (`src-tauri/src/db/memory/evaluations.rs:40-48`).

Metrik saat ini berasal dari stdout script evaluasi (`execution.rs:905-921`) karena `jupyter_kernel_adapter.py:548-556` tidak mengembalikan `metrics`; `trainer.py`/`trainer_cv.py`/`trainer_diagnostics.py` tidak dipanggil jalur UI. Baseline dummy harus dihitung lewat jalur aktif/artifact test-set, bukan CSV atau modul trainer yang tidak dipakai.

## Masalah

- `quality_gate.rs:28-32` memakai formula analitik `2p²/(1+p)` untuk F1 weighted dan `p` untuk accuracy, bukan `DummyClassifier` yang di-fit pada `y_train` dan dinilai pada `y_test`. Pada distribusi yang sama, formula F1 weighted ini setara dengan F1 weighted dummy majority-class; masalah utamanya adalah tidak adanya dummy eksplisit, tidak adanya baseline macro F1, dan baseline dapat berasal dari distribusi CSV.
- `quality_gate.rs:107-145` mengambil proporsi kelas dari CSV, bukan distribusi `y_test` aktual.
- `quality_gate.rs:152-156` hanya `f1_weighted` lalu fallback `accuracy`; tidak ada `DummyClassifier` maupun macro F1.
- `evaluation_service.rs:142-151` memakai resolusi yang sama.

## Bukti

| File:baris | Bukti |
| --- | --- |
| `src-tauri/src/workspace/quality_gate.rs:28-32` | `majority_baseline` formula analitik. |
| `src-tauri/src/workspace/quality_gate.rs:107-145` | Proporsi kelas dari CSV sumber. |
| `src-tauri/src/workspace/quality_gate.rs:152-156` | Hanya `f1_weighted` lalu `accuracy`; tanpa dummy. |
| `src-tauri/src/workspace/evaluation_service.rs:142-151` | Gate finalisasi memakai resolver tersebut. |
| `src-tauri/src/commands/pipeline/execution.rs:1088` | Finalisasi otomatis dipanggil jalur UI. |

Status verifikasi: **SEBAGIAN**.

Bagian yang **terbukti**: `quality_gate.rs:28-32,107-145,152-156` memakai formula analitik, mengambil proporsi kelas dari CSV, dan hanya memakai `f1_weighted`/`accuracy` tanpa `DummyClassifier` maupun baseline macro F1; `evaluation_service.rs:142-151` memakai resolver yang sama.

Bagian yang **tidak terbukti**: klaim bahwa model yang selalu menebak `normal` pada dataset stres benar-benar lolos `verified`. `classify_status` (`src-tauri/src/db/memory/evaluations.rs:40-48`) mensyaratkan `test_score > baseline_score` secara ketat. Untuk distribusi `y_test` yang sama, prediksi konstan majority-class menghasilkan skor sama dengan baseline sehingga menjadi `low_quality`; lolos `verified` hanya mungkin bila baseline CSV/estimasi lebih rendah dari distribusi `y_test` aktual (mis. setelah split/drop NaN) atau metrik tidak setara, dan skenario itu belum dibuktikan dari kode statis.

## Dampak

- Model "selalu normal" pada dataset stres (4226 normal / 228 high) bisa tampak sangat baik; lolos `verified` hanya jika baseline CSV/estimasi lebih rendah dari distribusi `y_test` aktual, bukan pada distribusi identik (lihat batas verifikasi di atas).
- Baseline CSV tidak sama dengan distribusi test setelah split/drop NaN.
- Procedural memory bisa menyimpan script yang tidak lebih baik dari dummy.

## Ruang Lingkup

1. Hitung baseline dengan `DummyClassifier(strategy="most_frequent")`:
   - **fit pada `y_train`** (bukan seluruh data / bukan `y_test`),
   - prediksi dan evaluasi pada `y_test`,
   - nilai baseline = macro F1 dummy pada `y_test`.
2. Gate memakai **macro F1** (`f1_macro`, TICK-966) sebagai metrik utama: `verified` hanya jika `f1_macro_model > f1_macro_dummy` secara ketat. `f1_weighted`/accuracy tidak dipakai sebagai fallback gate.
3. Baseline dan skor dummy disimpan sebagai artifact/output evaluasi (aditif) agar bisa diaudit; finalisasi membaca artifact tersebut (bukan menghitung dari CSV).
4. Tolak model dengan prediksi konstan/identik dummy (skor ≤ baseline → `low_quality`).
5. Kasus uji wajib: `Social_media_impact_on_life.csv` threshold `>= 27` (228 high, 4226 normal, 46 dibuang) dan `> 27` (181 high, 4273 normal, 46 dibuang); model yang selalu menebak normal harus bukan `verified`.
6. Catatan integrasi: perhitungan metrik & `y_test` di luar kernel Jupyter diselesaikan TICK-969; tiket ini mendefinisikan kontrak dummy & gate yang dipakai bersama.

## Di Luar Ruang Lingkup

- Mengubah UI promosi step catalog.
- Filter procedural memory/template (TICK-971).
- Metrik regresi.

## Rancangan Solusi & File Diubah

- `src-tauri/src/workspace/quality_gate.rs` — `TestMetric::F1Macro` utama; baseline dummy dari artifact `y_test`/dummy, bukan formula CSV; strict >; tolak prediksi konstan.
- `src-tauri/src/workspace/evaluation_service.rs` — konsumsi baseline dummy dari output evaluasi; simpan baseline/metrik aditif.
- `src-tauri/src/commands/pipeline/execution.rs` — teruskan output evaluasi (baseline dummy) ke penyimpanan/finalisasi.
- `ai-reference/preprocessing/evaluation-guide.md` — instruksi dummy fit train, nilai test.
- Tes: `quality_gate` modul tes, `evaluation_service/tests.rs`, tes E2E jalur `cmd_run_step`.

## Acceptance Criteria (Teruji Otomatis)

1. **Tes end-to-end jalur aktif (`cmd_run_step` step evaluation → finalize):** model yang selalu menebak `normal` pada dataset uji (kedua threshold) tidak `verified`.
2. `DummyClassifier` di-fit pada `y_train` dan dinilai pada `y_test` (tes spy/assert `fit` hanya melihat y_train; baseline = macro F1 dummy pada y_test).
3. Baseline tidak diambil dari proporsi CSV; tes dengan proporsi CSV ≠ y_test memastikan y_test/dummy yang dipakai.
4. `verified` mensyaratkan `f1_macro` model > `f1_macro` dummy secara ketat; `f1_weighted`/accuracy bukan fallback gate.
5. Baseline dan metrik tercatat di record evaluasi (aditif).
6. Model yang benar-benar lebih baik dari dummy tetap `verified`.
7. `cargo test --lib` dan `pytest python-engine/tests -q` lulus.

## Test yang Harus Ditambahkan

- Tes E2E jalur `cmd_run_step`: pipeline klasifikasi dataset uji → evaluation → finalize; assert status bukan `verified` untuk prediksi konstan normal; assert `verified` untuk model lebih baik.
- Tes Python dummy: `DummyClassifier.fit(y_train)` + `f1_score(y_test, pred, average="macro")` cocok dengan baseline Rust untuk distribusi y_test sama; assert fit tidak melihat y_test.
- Tes Rust `quality_gate`: CSV ≠ y_test → y_test menang; skor ≤ dummy → low_quality.

## Risiko, Pengaruh Data Lama, Rollback

- **Risiko:** model yang sebelumnya `verified` dengan skor tipis bisa berubah tidak verified. Disengaja; catat di log.
- **Data lama:** record `experience_evaluations` lama tetap; kolom/artifact baru aditif.
- **Rollback:** revert gate/dummy; skema aditif aman ditinggalkan.

## Ketergantungan & Ukuran

- Dependency: TICK-966 (kontrak macro F1 + metrik per kelas/PR-AUC).
- Ukuran: **M** (Rust gate + kontrak dummy + tes E2E).
