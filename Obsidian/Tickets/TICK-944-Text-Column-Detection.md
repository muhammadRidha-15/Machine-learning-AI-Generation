# TICK-944 — Deteksi Kolom Teks di Profiler

**Status:** ✅ Selesai di commit `25fbf2b` (2026-12-11) — pytest `test_profiling.py` 56 lulus, pytest penuh 191 lulus, `cargo check` bersih, `cargo test --lib` 281 lulus, `tsc --noEmit` bersih, Vitest 49 file / 413 tes lulus; uji visual UI `Teks` di desktop opsional.  
**Prioritas:** High  
**Domain:** Python Profiling / Rust Model / Dataset Access  
**Tanggal dibuat:** 2026-12-03  
**Dependency:** TICK-932

## Tujuan

Mengenali kolom teks bebas (ulasan, komentar, deskripsi) sebagai `text`, bukan `categorical`, agar planner dan trainer tidak menerapkan One-Hot pada ribuan nilai teks unik.

## Ruang Lingkup

- `python-engine/core/profiling.py`:
  - Tambah dtype `text` pada `analyze_columns` dan `build_profile`.
  - Deteksi lokal tanpa AI: kolom string yang (a) namanya mengandung kata utuh `review`, `ulasan`, `komentar`, `comment`, `feedback`, `text`, `deskripsi`, `caption`, `content`, `tweet`, atau `post`; atau (b) rata-rata kata ≥ 3 dan rasio unik ≥ 0.3. Cocokkan kata utuh, bukan substring (mis. `context` bukan `text`). Ambang disimpan sebagai konstanta bernama.
  - Tambah metadata agregat per kolom: `avg_chars`, `avg_words`, `unique_ratio`, `empty_ratio`. Tidak menambah sampel mentah baru.
  - Tambah `text_cols` pada payload profil.
- `src-tauri/src/models/dataset.rs`: tambah `text_cols` dengan `#[serde(default)]`; tambah field advisor opsional `avg_chars`, `avg_words`, `unique_ratio`.
- `src-tauri/src/ai/dataset_access.rs`: pastikan mode `structure_only` tetap hanya mengirim nama kolom dan agregat, bukan teks mentah; perbarui test sentinel.
- `src/types/index.ts`: tambah `text_cols` pada `DatasetProfile`; sesuaikan fixture dan test yang membangun profil.
- Ringkasan profil di UI boleh menampilkan jumlah kolom teks bila polanya sudah ada; tidak menambah komponen baru.

## Di Luar Ruang Lingkup

- Pembersihan dan vektorisasi teks (TICK-945).
- Deteksi bahasa, stemming, embedding, atau klasifikasi teks.
- Mengirim contoh teks mentah ke provider AI.
- Mengubah skema database.

## Acceptance Criteria

1. Kolom ulasan panjang terdeteksi sebagai `text`; kategori pendek tetap `categorical`; numerik dan datetime tidak berubah.
2. Kolom bernama `review` dengan komentar pendek tetap terdeteksi sebagai `text`; kolom seperti `product_name` tidak.
3. `text_cols` tersedia pada profil tersimpan dan payload; profil lama tanpa `text_cols` tetap dapat dimuat.
4. Mode `structure_only` tidak mengirim teks mentah; test sentinel privasi lulus.
5. Ambang deteksi memakai konstanta bernama dan diuji pada nilai batas.
6. `pytest python-engine/tests/test_profiling.py` dan tes Rust terkait lulus.

## Catatan Teknis

- Titik: `python-engine/core/profiling.py` (`analyze_columns` sekitar baris 105–188), `src-tauri/src/models/dataset.rs:6`, `src-tauri/src/ai/dataset_access.rs`, `src/types/index.ts`.
- Tipe pandas `object` mencakup kategori dan teks; jangan menyimpulkan `text` hanya dari dtype.
- Kolom target pendek seperti `sentiment` tidak boleh menjadi `text`.
- Profil dipakai di banyak fixture Rust/TS; perubahan harus aditif dan kompatibel.
