# TICK-949 — Hapus Dukungan Regresi, Fokus Klasifikasi

**Status:** ✅ Implementasi selesai di commit `1afa9f3` (TICK-949-0 s/d TICK-949-3). Uji desktop alur klasifikasi-only dijalankan 2026-12-06: 11 step selesai tanpa permukaan regresi, dengan tiga step memakai skrip hasil edit pengguna.  
**Prioritas:** High  
**Domain:** Python Engine / Rust Backend / Prompt / UI / Benchmark  
**Tanggal dibuat:** 2026-12-03  
**Dependency:** Tidak bergantung pada TICK-944–948. Harus selesai sebelum TICK-940 dijalankan.

## Tujuan

Menghapus regresi, clustering, dan anomaly detection sebagai jenis masalah dari seluruh jalur aplikasi: deteksi profil, pemilihan algoritma, planner, trainer, evaluasi, ekspor, prompt, dan UI. Setelah tiket ini, aplikasi hanya melayani klasifikasi sebagai tugas terbimbing.

> **Revisi (2026-12-05):** pengguna memilih **klasifikasi saja**. Draf awal tiket mempertahankan clustering/anomaly detection; keputusan itu dibatalkan dan ketiganya dihapus (DEC-049).

## Definisi Ruang Lingkup

**Dihapus:**

- Nilai `problem_type = "regression"` sebagai pilihan yang sah.
- Seluruh algoritma regresor: Linear/Ridge/Lasso/ElasticNet, Decision Tree Regressor, Random Forest Regressor, Gradient Boosting Regressor, SVR, KNeighbors Regressor, XGBoost/LightGBM/CatBoost Regressor, MLP Regressor.
- Metrik regresi (`r2`, `mae`, `mse`, `rmse`), plot residual, plot prediction-vs-actual, dan cabang ekspor regresi.
- Instruksi, contoh, kandidat model, dan guide algoritma khusus regresi.
- 50 dataset dan 8 template regresi pada rencana benchmark TICK-940/TICK-942.

**Dipertahankan:**

- Klasifikasi biner dan multikelas, termasuk **Logistic Regression** sebagai classifier.
- `target_label_transform` (`binary_threshold` atau `mapping`) sebagai cara sah mengubah target kontinu menjadi label klasifikasi.
- Kolom numerik sebagai fitur; larangan ini hanya soal jenis target dan jenis model.

**Tidak boleh terjadi:**

- Target kontinu dengan ratusan nilai unik diam-diam diperlakukan sebagai klasifikasi ratusan kelas.
- Nama regresor dipetakan ke classifier terdekat tanpa peringatan.
- Sesi atau proyek lama dengan regresi membuat aplikasi gagal dibuka atau crash saat training.

## Sub-Tiket

| Tiket | Cakupan | Dependency |
| --- | --- | --- |
| [[TICK-949-0-Task-Type-Registry]] | Ekstraksi deskriptor jenis tugas di Rust/Python/TS, tanpa perubahan perilaku | TICK-949 |
| [[TICK-949-1-Python-Regression-Removal]] | Profiling, registry, trainer, CV, diagnostik, visualizer, ekspor, tes Python | TICK-949, TICK-949-0 |
| [[TICK-949-2-Rust-Prompt-Regression-Removal]] | Validasi objective, planner, prompt engine, prompt/guide, tes Rust | TICK-949, TICK-949-0 |
| [[TICK-949-3-UI-Benchmark-Regression-Removal]] | Tipe TS, komponen objective/training, tes UI, revisi TICK-940/942, dokumentasi struktur | TICK-949, TICK-949-1, TICK-949-2 |

## Urutan Implementasi

0. **TICK-949-0** memusatkan metadata jenis tugas ke satu deskriptor per lapisan. Perilaku tidak berubah; regresi masih terdaftar. Ini yang membuat penghapusan cukup satu entri dan penambahan kembali murah.
1. **TICK-949-1** menghapus entri regresi dari deskriptor Python dan memastikan `/trainer/train` menolak regresi.
2. **TICK-949-2** memasang batas otoritatif di Rust, menghapus entri regresi dari deskriptor Rust, dan membersihkan prompt/guide.
3. **TICK-949-3** membersihkan UI serta merevisi benchmark dan dokumentasi.

Keempatnya adalah satu perubahan breaking. Jangan merilis tahap yang masih menampilkan pilihan regresi tetapi gagal saat dijalankan. Kerjakan di satu branch dan gabungkan setelah seluruh tes hijau.

Regresi tidak dikembalikan lewat flag, kode dorman, atau cabang `if`. Kode regresi dihapus; yang dipertahankan adalah **bentuk ekstensi** di TICK-949-0, sehingga penambahan kembali kelak berupa tiket baru dengan deskriptor, aset, dan tes baru.

## Acceptance Criteria

1. `problem_type = "regression"` ditolak di batas Rust dengan pesan Bahasa Indonesia yang menyebut regresi belum didukung dan menyarankan klasifikasi atau transformasi label.
2. Target numerik kontinu tanpa `target_label_transform` yang sesuai ditolak; `binary_threshold` dan `mapping` tetap berfungsi.
3. Tidak ada regresor yang muncul di rekomendasi algoritma, pilihan manual, planner, registry Python, atau katalog prompt. **Logistic Regression tetap tersedia.**
4. `/trainer/train` menolak regresi, clustering, dan anomaly detection dengan `ValueError` yang jelas.
5. Tidak ada metrik, plot, atau cabang ekspor regresi yang tersisa; keluaran klasifikasi tidak berubah.
6. Prompt dan guide aktif tidak lagi menawarkan regresi sebagai problem type; folder `ai-reference/algorithms/regression/` dihapus.
7. Sesi lama dengan `problem_type = "regression"` atau nama regresor tidak crash; aplikasi menampilkan status tidak didukung dan menolak training, bukan menjalankannya sebagai klasifikasi.
8. TICK-940 dan TICK-942 direvisi menjadi klasifikasi-only: 50 dataset klasifikasi dan 10 template klasifikasi dasar, tanpa arm regresi; template teks dari TICK-947 dihitung terpisah di atas katalog itu.
9. Tes Python, Rust, dan Vitest lulus; audit `grep` hanya menyisakan penyebutan yang diizinkan (lihat Catatan Teknis).
10. Tidak ada cabang `if problem_type == "regression"` yang tersisa di luar deskriptor TICK-949-0; penghapusan dilakukan dengan menghapus entri deskriptor dan asetnya.
11. `Memory/03-Memory-System.md` §Hipotesis dan DEC-048 diselaraskan: H2 hanya `f1_weighted` ≤ 0,02 absolut, protokol menjadi 50 dataset klasifikasi (seed 500, arm 300, penjelasan 100).

## Dampak yang Disengaja

- Benchmark kehilangan 50 dataset regresi dan 8 template regresi. Jumlah evaluasi seed, arm, dan penjelasan di TICK-940 harus dihitung ulang, bukan dipertahankan sebagai angka lama.
- Regresi tidak dikembalikan lewat feature flag atau kode dorman. Git history menjadi arsip; bila regresi dibutuhkan lagi, buat tiket baru dengan desain dan bukti baru.
- Tidak ada migrasi database. Sesi lama tetap ada, tetapi jalur regresinya tidak dapat dijalankan.

## Catatan Teknis

- **Jangan menghapus** `LogisticRegression` atau `logistic_regression`; keduanya classifier.
- **Jangan menyamakan** regresi sebagai problem type dengan `mutual_info_regression` (fungsi feature selection) atau `mean_squared_error` (fungsi metrik). Untuk klasifikasi, gunakan `mutual_info_classif`; metrik regresi dihapus karena tidak lagi dipakai.
- Batas klasifikasi harus konsisten antara Python dan Rust: maksimum 20 nilai unik atau rasio unik < 0,05. Simpan sebagai konstanta bernama di kedua sisi dan uji nilai batas.
- Batas otoritatif ada di Rust (`cmd_finalize_objective` dan `cmd_interpret_objective`), bukan hanya di prompt atau UI.
- `ObjectiveSpec.problem_type` tetap `String` karena berasal dari AI; validasi dilakukan saat masuk, bukan dengan mengandalkan tipe.
- Data lama dengan `problem_type = "regression"` harus diperlakukan sebagai data historis yang tidak didukung, bukan dinormalisasi diam-diam menjadi klasifikasi.
- Jangan mengubah nama command Tauri yang dipakai frontend tanpa persetujuan breaking change. Tiket ini tidak menambah atau mengganti nama command.

## Verifikasi

```bash
pytest python-engine/tests
cargo test --manifest-path src-tauri/Cargo.toml
npm test
npm run build
```

Audit manual:

```bash
grep -rn "regression\|regresi\|Regressor" \
  python-engine/core python-engine/routers \
  src-tauri/src src ai-reference/prompts ai-reference/preprocessing \
  --include=*.py --include=*.rs --include=*.ts --include=*.tsx --include=*.md
```

Keluaran audit harus hanya berisi penyebutan yang diizinkan: `logistic_regression`, `LogisticRegression`, istilah “regression test” untuk uji regresi bug, istilah statistik umum yang tidak menawarkan regresi sebagai fitur, dan komentar historis yang tidak dieksekusi.

### Uji desktop klasifikasi (2026-12-06)

Target `Sleep_Quality_Score` (5 kelas, tanpa `target_label_transform`), algoritma Random Forest, dataset `Social_media_impact_on_life.csv`.

- Sesi `f27306b0`: 11 step `success` (`load_data → drop_columns → imputation → split_data → encoding → train_test_data → training → evaluation → plot_confusion_matrix → plot_roc_curve → plot_feature_importance`). Tidak ada `plot_residuals`, `plot_prediction_vs_actual`, regresor, atau cabang regresi. `encoding`, `plot_confusion_matrix`, dan `plot_roc_curve` berstatus `user_edit`.
- Sesi `69a0e4c7` (proyek baru): 11 step `success`, semuanya `render_mode='ai'`, termasuk `scaling` dan `model_comparison`.
- Evaluasi memakai `Average='weighted'` dan `macro`; `secondary_targets = {'Overall_Impact'}` dibuang dari fitur sehingga tidak bocor.
- Batasan: `execution_output` tidak dipersistensi (`execution.rs`), jadi metrik hanya terlihat di UI; tampilan gambar plot belum dikonfirmasi pengguna. Pesan `Validasi skrip AI gagal` yang muncul di tengah pengujian ditelusuri ke BUG-054/BUG-055.

## Di Luar Ruang Lingkup

- Menambah algoritma klasifikasi baru.

- Pekerjaan teks/NLP pada TICK-944–948.
- Menambah algoritma klasifikasi baru.
- Migrasi atau penghapusan data sesi lama.
- Menghapus tiket, progress log, atau catatan historis yang menyebut regresi.
