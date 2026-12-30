# TICK-970 — Konfirmasi User untuk Kandidat Leakage (Korelasi Data Latih) Tanpa Memblokir Token Teks

**Status:** Planned
**Prioritas:** High
**Domain:** Diagnostics / Anti-Leakage / Evaluation
**Tanggal dibuat:** 2026-12-27
**Dependency:** [[TICK-965-Data-Labeling-NaN-Dan-Validasi-Parameter]], [[TICK-966-Kontrak-Metrik-Evaluasi-Seragam]], [[TICK-969-Test-Set-Integrity-Dan-Metrik-Terpercaya]].

## Tujuan

Mengganti pemblokiran otomatis berbasis korelasi dengan **konfirmasi user** untuk kandidat leakage, menghitung korelasi hanya dari data latih, tidak memblokir kata hasil vektorisasi teks, dan memastikan evaluasi menghasilkan `prediction_*`. Pengecualian invariant fitur sumber label numerik/kategori dan `prediction_*` dimiliki TICK-965; tiket ini memakai daftar fitur hasil pengecualian tersebut.

## Jalur Aktif UI (Acuan Wajib)

Step preprocessing/training/evaluasi berjalan di kernel: `pipeline.service.ts:177` → `cmd_run_step` (`execution.rs:1447`) → `run_step_core` → `execute_step_script` (`execution.rs:1303`, sesi `:871`) → `routers/session.py:40-51` → `engine.py:28-42` → `session_manager.py:68-100` → `jupyter_kernel_adapter.py:390-556` → stdout/`execution_output` (`execution.rs:905-921`) → `finalize_current_session` (`:1088`).

`trainer.py`/`trainer_cv.py`/`trainer_diagnostics.py` tidak dipanggil jalur UI; diagnostik/konfirmasi harus bekerja pada jalur aktif (script/template kernel + state sesi + prompt/parameter review).

## Masalah

- `python-engine/core/trainer_diagnostics.py:131-146` hanya warning `leakage_risk`; tidak ada alur konfirmasi user, dan modul ini tidak dipakai UI.
- `ai-reference/preprocessing/evaluation-guide.md:66` hanya mencontohkan `prediction_*`; tidak mewajibkan output prediksi untuk audit.
- Belum ada aturan bahwa pemeriksaan leakage mengecualikan token hasil vektorisasi teks; kata fitur (`tfidf_*`/`count_*`) dapat dianggap kandidat dan memblokir pipeline teks.
- (Pengecualian fitur sumber label numerik/kategori dan `prediction_*` dari daftar fitur dipindah ke TICK-965.)

## Bukti

| File:baris | Bukti |
| --- | --- |
| `python-engine/core/trainer_diagnostics.py:131-146` | Hanya warning `leakage_risk`; tanpa enforcement/konfirmasi. |
| `ai-reference/preprocessing/evaluation-guide.md:66` | `prediction_*` hanya contoh. |
| `src-tauri/src/commands/pipeline/execution.rs:1303` | Step aktif dieksekusi di kernel. |
| `src-tauri/src/commands/pipeline/execution.rs:1447,1088` | Jalur `cmd_run_step` → finalisasi; konfirmasi harus masuk jalur ini. |

Status verifikasi: **TERBUKTI**.

## Dampak

- Fitur turunan target (`Mental_Health_Index` korelasi ≈ -0.503 dengan high pada `>=27`, ≈ -0.471 pada `>27`; `Overall_Impact = Negative` 146/165 ≈ 88% high pada `>=27`, 134/165 ≈ 81% high pada `>27`) bisa memberi skor semu.
- Tanpa `prediction_*`, prediksi tidak bisa diaudit.
- Pemeriksaan leakage yang memblokir token teks menghentikan pipeline sentimen yang sah.

## Ruang Lingkup

1. **Hapus pemblokiran otomatis berbasis korelasi 0,45.** Korelasi hanya memicu **konfirmasi user**; tidak ada fitur yang otomatis di-drop hanya karena korelasi.
2. Korelasi dihitung dari **data latih saja** (`split_set == "train"`), bukan seluruh data/`y_test`; laporkan nama fitur + statistik kandidat.
3. Alur konfirmasi user: kandidat leakage ditampilkan dengan statistik; user memilih pertahankan atau buang. Tanpa konfirmasi, step training/evaluasi berhenti meminta keputusan (bukan auto-drop). Keputusan disimpan di state/parameter review.
4. **Pengecualian fitur memakai kontrak TICK-965:** sumber label numerik/kategori yang langsung menentukan label dan `prediction_*`/`prediction_proba_*` sudah dikeluarkan sebelum pemeriksaan kandidat; kolom teks sumber label tetap fitur. Tiket ini tidak mendefinisikan ulang invariant tersebut.
5. `Daily_Usage_Hours` **tidak boleh terhapus otomatis**; bila muncul sebagai kandidat korelasi, hanya memicu konfirmasi user.
6. **Token hasil vektorisasi teks tidak diblokir:** kolom token (`tfidf_*`, `count_*`, atau prefix vectorizer lain) dikecualikan dari kandidat leakage yang memicu stop/konfirmasi dan tidak boleh dihapus otomatis oleh pemeriksaan leakage; pipeline teks tetap berjalan tanpa konfirmasi palsu.
7. Kasus uji `Social_media_impact_on_life.csv`: `Mental_Health_Index` dan `Overall_Impact` diperiksa sebagai kandidat leakage (korelasi dari data latih) dan memicu konfirmasi; `Daily_Usage_Hours` tetap ada kecuali user membuangnya.
8. `prediction_*` wajib dihasilkan evaluasi (kontrak TICK-966/969).

## Di Luar Ruang Lingkup

- Auto-drop berbasis ambang korelasi (dihapus).
- Invariant pengecualian fitur sumber label/`prediction_*` (dimiliki TICK-965).
- Mengubah model/algoritma.
- Gate baseline dummy (TICK-967).

## Rancangan Solusi & File Diubah

- `python-engine/core/trainer_diagnostics.py` — deteksi kandidat berbasis data latih saja + statistik; status "needs_confirmation" (bukan block otomatis); pengecualian token teks dari kandidat pemblokir.
- Template/helper jalur kernel (`python-engine/core/`, `execution/generation.rs`) — memakai diagnostik pada jalur aktif; konfirmasi user; pengecualian token vektorisasi teks; memakai daftar fitur yang sudah difilter TICK-965.
- `src-tauri/src/commands/pipeline/execution.rs` / `parameter_review.rs` — meneruskan keputusan user (pertahankan/buang) ke script; menolak lanjut tanpa keputusan bila kandidat leakage ada (bukan untuk token teks).
- `ai-reference/preprocessing/evaluation-guide.md` + `run-step.system.md` — `prediction_*` wajib, aturan kandidat leakage data latih + pengecualian token teks.
- Tes: `python-engine/tests/test_trainer.py`, tes E2E jalur `cmd_run_step`.

## Acceptance Criteria (Teruji Otomatis)

1. **Tes end-to-end jalur aktif (`cmd_run_step`):** pada dataset uji, `Mental_Health_Index` dan `Overall_Impact` terdeteksi sebagai kandidat leakage dari korelasi **data latih saja** dan meminta konfirmasi user.
2. Tidak ada fitur yang otomatis di-drop karena korelasi; `Daily_Usage_Hours` tetap ada setelah pipeline berjalan tanpa keputusan buang dari user.
3. Pipeline menolak lanjut tanpa keputusan user bila kandidat leakage ada; setelah user memilih pertahankan/buang, pipeline lanjut dan mencatat keputusan.
4. **Token teks tidak diblokir:** pipeline sentimen dengan fitur `tfidf_*`/`count_*` selesai tanpa konfirmasi/stop leakage palsu; tidak ada token teks yang dihapus otomatis.
5. Korelasi dihitung hanya dari baris train; mengubah `y_test`/baris test tidak mengubah statistik kandidat.
6. Evaluasi menghasilkan `prediction_*`; evaluasi tanpa `prediction_*` gagal kontrak.
7. Daftar fitur yang diperiksa sudah mengikuti pengecualian TICK-965 (sumber label numerik/kategori dan `prediction_*` tidak ikut kandidat); kolom teks sumber label tetap ada.
8. `pytest python-engine/tests -q` dan `cargo test --lib` lulus.

## Test yang Harus Ditambahkan

- Tes E2E `cmd_run_step`: dataset uji (kedua threshold) → kandidat terdeteksi; tanpa keputusan → berhenti; konfirmasi pertahankan → `Daily_Usage_Hours` tetap; konfirmasi buang → fitur hilang.
- Tes korelasi hanya data latih (ubah baris test → statistik sama).
- Tes E2E pipeline sentimen teks: token `tfidf_*`/`count_*` tidak memicu stop/konfirmasi leakage dan tidak dihapus.
- Tes evaluasi: `prediction_*` ada; tanpa itu gagal.
- Tes integrasi: fitur yang sudah dikeluarkan TICK-965 tidak muncul sebagai kandidat leakage; kolom teks sumber label tetap diperlakukan sebagai fitur teks.

## Risiko, Pengaruh Data Lama, Rollback

- **Risiko:** alur konfirmasi menambah langkah user; default berhenti (aman). Ambang korelasi hanya pemicu tampilan, bukan auto-drop.
- **Data lama:** proyek lama tanpa keputusan akan meminta konfirmasi saat regenerasi; tidak ada migrasi DB.
- **Rollback:** revert alur konfirmasi/deteksi; invariant pengecualian fitur tetap di TICK-965.

## Ketergantungan & Ukuran

- Dependency: TICK-965 (kontrak labeling + pengecualian fitur), TICK-966 (metrik/evaluasi), TICK-969 (prediksi & metrik di luar kernel).
- Ukuran: **M** (diagnostik + alur konfirmasi + prompt + tes E2E).
