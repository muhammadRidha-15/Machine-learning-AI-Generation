# TICK-934 — Kontrak Parameter Step Bertipe

**Status:** ✅ Selesai — commit `7ab1ee5`; acceptance criteria diverifikasi ulang lewat tes otomatis pada 2026-12-06
**Prioritas:** High  
**Domain:** Rust DB / Pipeline Step  
**Tanggal dibuat:** 2026-11-25  
**Dependency:** TICK-933

## Tujuan

Membuat nilai parameter dapat dipercaya sebagai input renderer: bertipe, tervalidasi, dan memiliki penanda asal. Tanpa ini, template tidak dapat dirender deterministik.

## Ruang Lingkup

- Kolom baru pada `step_parameters`: `source` (`ai`/`user`/`script`/`template`) dan `ignored` (`0`/`1`).
- Kolom `value` yang sudah ada tetap dipakai sebagai JSON; tidak perlu rename menjadi `value_json`.
- Validasi di Rust sebelum simpan:
  - tipe harus cocok dengan `param_type`;
  - `min`/`max` ditegakkan untuk number;
  - nilai harus ada di `options` untuk select;
  - nilai kosong/tidak sah ditolak, bukan diubah menjadi `0`.
- Terapkan kebijakan per `step_type` sesuai bagian **Kebijakan parameter**.
- Perubahan parameter mempertahankan `source = user` dan tidak menghapus parameter yang tidak berubah.
- Parameter yang sengaja dikeluarkan dari daftar pengganti benar-benar dihapus. Tidak ada kandidat saat menjalankan step bukan perintah untuk menghapus parameter lama.
- Pada alur **Jalankan**, validasi kandidat yang akan dicatat. Jika kandidat tersedia tetapi tidak valid, hentikan sebelum skrip berjalan dan tampilkan error yang menyebut nama parameter serta alasan penolakan. Parameter lama tidak berubah. Jika tidak ada kandidat, lanjutkan ke pemeriksaan keamanan skrip tanpa mengubah parameter lama. Untuk kandidat valid, simpan perubahan hanya setelah skrip yang diperiksa dilaporkan berhasil; jika eksekusi gagal, pertahankan parameter terakhir yang tersimpan.
- Baris lama mendapat `source = 'ai'`, `ignored = 0`.
- Panel parameter step dihapus dari UI; data parameter dan kode step tetap dipertahankan.

## Kebijakan parameter

| Kebijakan | Jenis langkah | Aturan pada alur **Jalankan** |
| --- | --- | --- |
| `tracked` | Training, split data, serta preprocessing dan feature engineering yang memengaruhi hasil model. | Simpan kandidat valid setelah skrip berhasil. Masuk cakupan pemeriksaan parameter AI di TICK-937. Tidak adanya kandidat tidak menghapus nilai lama. |
| `none` | Muat CSV (`load_data`) dan langkah khusus plot. | Jangan simpan parameter baru meski kandidat tersedia. Jangan otomatis hapus nilai lama. |
| `optional` | Jenis langkah lain. | Simpan kandidat valid setelah skrip berhasil bila tersedia. Tidak masuk cakupan pemeriksaan parameter AI di TICK-937. Tidak adanya kandidat tidak menghapus nilai lama. |

Contoh parameter `tracked` (ilustrasi, bukan daftar wajib):

- Training: `max_depth`, `n_estimators`, `learning_rate`.
- Split data: `test_size`.
- Preprocessing: metode pengisian nilai kosong, metode scaling (`StandardScaler` atau `MinMaxScaler`) dan opsi seperti `feature_range`, metode encoding kategori (one-hot, label, atau target encoding), serta ambang penanganan outlier.
- Feature engineering, seleksi fitur, dan reduksi dimensi: `k`, ambang variansi, `n_components` untuk PCA, serta `max_features` jika langkah yang sudah didukung memakai TF-IDF.

`tracked` tidak berarti semua parameter wajib ada. TICK-934 memvalidasi kandidat yang diterima, tanpa mengambil parameter yang belum tercatat dari skrip atau mencocokkan nilai kandidat dengan literal skrip. Kebijakan hanya berlaku pada jenis langkah yang sudah didukung; ukuran resize dan augmentasi gambar bukan bagian tiket ini, dan tidak ada penambahan dukungan pipeline gambar atau teks.

## Di Luar Ruang Lingkup

- Renderer dan template.
- Input interaktif atau tampilan parameter di panel step.
- Menulis ulang literal skrip saat parameter berubah; itu bagian ticket renderer/jalur step.
- Perubahan kontrak AI prompt dan pengenalan parameter dari edit skrip.
- Pemeriksaan parameter oleh AI kedua: [[TICK-937-Per-Step-Template-Fallback]]. TICK-934 menyediakan kontrak validasi dan aturan simpan setelah run sukses.
- Jalur perbaikan atau pembuatan ulang kandidat, termasuk perubahan chat dan akses MCP ke StepCard. TICK-934 hanya melaporkan error validasi lewat alur **Jalankan** yang sudah ada.

## Acceptance Criteria

1. Nilai number di luar rentang ditolak dengan pesan jelas.
2. Input tidak sah tidak pernah tersimpan sebagai `0`.
3. Parameter select hanya menerima nilai dari `options`.
4. `source` mencatat asal nilai terbaru; edit pengguna menjadi `user`, sedangkan parameter yang tidak berubah mempertahankan asalnya.
5. Langkah dengan kebijakan `none` tidak menyimpan parameter baru.
6. Simpan ulang daftar parameter yang sama tidak menghasilkan duplikat dan tidak menghapus provenance.
7. Tes round-trip membuktikan `source` dan `ignored` bertahan setelah reload database.
8. Pada alur **Jalankan**, kandidat yang tersedia tetapi tidak valid menghentikan eksekusi sebelum skrip berjalan. Error menyebut nama parameter dan alasan penolakan. Parameter lama tidak berubah.
9. Kandidat valid baru tersimpan setelah skrip berhasil. Jika tidak ada kandidat, skrip tetap boleh dijalankan setelah lolos pemeriksaan keamanan. Eksekusi gagal atau tidak adanya kandidat tidak mengubah parameter lama.
10. Tes pemetaan kebijakan mencakup training, split data, dan contoh preprocessing/feature engineering sebagai `tracked`; muat CSV dan plot sebagai `none`; jenis lain sebagai `optional`.

## Catatan Teknis

- Titik utama: `src-tauri/src/db/pipeline_steps.rs`, `src-tauri/src/models/pipeline.rs`.
- Jangan memakai `unwrap()` pada parsing JSON; map error ke `Result`.
- Keputusan asal: DEC-041. Keputusan fallback per step: DEC-048.

## Riwayat

- 2026-11-26: Kontrak Rust, migrasi SQLite, aturan simpan setelah eksekusi berhasil, dan penghapusan panel StepCard diterapkan di worktree. Editor skrip tetap tersedia.
- Verifikasi lokal: 243 tes Rust, `cargo check`, build frontend, dan 384 tes Vitest lulus. Tes fokus dialog file gagal pada run awal, lalu lulus pada run terarah dan pengulangan suite penuh tanpa perubahan kode. Uji desktop dengan provider nyata belum dijalankan.

## Verifikasi 2026-12-06

Tiket ini tidak punya permukaan UI khusus (panel parameter step sudah dihapus), jadi acceptance criteria diverifikasi lewat tes otomatis di HEAD `1afa9f3`, bukan uji desktop.

| AC | Bukti |
| --- | --- |
| 1–3 | `models::step_parameters::tests::validates_numbers_options_and_ranges_without_coercion` — number di luar rentang, select di luar `options`, dan input tidak sah ditolak tanpa koersi ke `0`. |
| 4 | `commands::pipeline::step_mutation::tests::test_merge_parameters_user_edits_win_and_keep_provenance` — edit pengguna menjadi `source = user`, parameter yang tidak berubah mempertahankan asalnya. |
| 5 | `commands::pipeline::execution::tests::run_rejects_invalid_candidates_but_allows_missing_candidates` — step `plot_*` (`none`) mengembalikan `None`; `save_executed_step_parameters` juga menolak kebijakan `none`. |
| 6–7 | `db::connection::tests::legacy_step_parameters_keep_provenance_and_support_explicit_replacement` — simpan ulang tidak menduplikasi, `source`/`ignored` bertahan setelah reload. |
| 8 | `run_rejects_invalid_candidates_but_allows_missing_candidates` — kandidat tidak valid menghentikan run sebelum skrip dan error menyebut nama parameter. |
| 9 | `reconcile_executed_parameters` menyimpan kandidat hanya ketika `success` bernilai true (`pending.filter(|_| success)`), dan eksekusi gagal tidak mengubah parameter lama. Ini bukti inspeksi kode, bukan tes tersendiri. |
| 10 | `maps_only_supported_steps_to_tracked_and_skips_load_and_plots` |

Perintah verifikasi: `cargo test --lib -- template parameter` → 23 lulus, 0 gagal.
