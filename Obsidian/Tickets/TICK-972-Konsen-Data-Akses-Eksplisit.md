# TICK-972 — Izin Eksplisit Akses Data untuk AI (Hentikan Auto `ReviewedColumns`)

**Status:** Planned
**Prioritas:** High
**Domain:** Privacy / Dataset Access / Frontend & Rust Command
**Tanggal dibuat:** 2026-12-27
**Dependency:** Tidak ada (boleh paralel dengan TICK-973/974/975).

## Tujuan

Memastikan data baris (bukan hanya struktur/kolom) tidak pernah dikirim ke AI tanpa persetujuan eksplisit user; status akses default aman dan setiap perubahan ke mode berbagi data harus disengaja.

## Masalah

- `src-tauri/src/ai/dataset_access.rs:24-25` menjadikan `ReviewedColumns` sebagai default.
- `src-tauri/src/ai/dataset_access.rs:47-52` hanya `StructureOnly` yang membuang sample data; `ReviewedColumns` diperlakukan sebagai izin berbagi baris.
- `src/stores/pipeline/datasetSlice.ts:108-126` langsung men-set `reviewed_columns` setelah review kolom, tanpa persetujuan eksplisit pengiriman baris contoh.
- `src/features/dataset-access/DatasetAccessConsentModal.tsx:99-113` hanya menawarkan opsi `structure_only`/`sample_data`, tidak ada alur consent eksplisit untuk `reviewed_columns`.
- `src-tauri/src/commands/pipeline/dataset_access.rs` menolak set `ReviewedColumns` manual, sehingga consent tidak bisa diekspresikan lewat command.
- `DatasetReviewModal.tsx` menyatakan kolom dipertahankan dapat dibaca AI tanpa meminta izin eksplisit pengiriman baris contoh.

## Bukti

| File:baris | Bukti |
| --- | --- |
| `src-tauri/src/ai/dataset_access.rs:24-25` | `#[default] ReviewedColumns`. |
| `src-tauri/src/ai/dataset_access.rs:47-52` | Hanya `StructureOnly` yang membuang sample. |
| `src/stores/pipeline/datasetSlice.ts:108-126` | Review kolom langsung set `reviewed_columns`. |
| `src/features/dataset-access/DatasetAccessConsentModal.tsx:99-113` | Hanya opsi `structure_only`/`sample_data`. |
| `src-tauri/src/commands/pipeline/dataset_access.rs` | Command menolak set `ReviewedColumns` manual. |

Status verifikasi: **TERBUKTI**.

## Dampak

- Baris data sensitif bisa terkirim ke provider AI eksternal hanya karena user menyetujui pemilihan kolom.
- Tidak ada jejak consent; sulit diaudit.

## Ruang Lingkup

1. Default akses aman: `StructureOnly` (tanpa baris) sebagai default; `ReviewedColumns` bukan default implisit.
2. Pisahkan keputusan: (a) review kolom (metadata/struktur) dan (b) consent eksplisit mengirim contoh baris kolom terpilih ke AI.
3. UI `DatasetAccessConsentModal` + `DatasetReviewModal`:
   - Tampilkan data yang dikirim (kolom terpilih, jumlah baris contoh).
   - Minta aksi eksplisit "Izinkan kirim contoh baris" sebelum mode `reviewed_columns` aktif.
4. Command `dataset_access.rs` menerima set consent eksplisit dengan validasi (hanya setelah review kolom ada dan user mengonfirmasi).
5. Persist consent di state proyek; perubahan kolom terpilih yang menambah kolom/baris memerlukan konfirmasi ulang.
6. Tes Rust (default, mapping mode, consent command) + Vitest (slice + modal).

## Di Luar Ruang Lingkup

- Mengubah provider AI atau format prompt yang menerima sample.
- Enkripsi data lokal.
- Kebijakan retensi data di sisi provider.

## Rancangan Solusi & File Diubah

- `src-tauri/src/ai/dataset_access.rs` — default aman; mapping mode.
- `src-tauri/src/commands/pipeline/dataset_access.rs` — command consent eksplisit + validasi.
- `src/stores/pipeline/datasetSlice.ts` — review kolom tidak auto-set `reviewed_columns`; state consent terpisah.
- `src/features/dataset-access/DatasetAccessConsentModal.tsx` — alur consent `reviewed_columns` eksplisit.
- `src/features/dataset-access/DatasetReviewModal.tsx` — teks & aksi consent.
- Tes: `src-tauri/src/ai/dataset_access.rs` (tes modul), tes command, Vitest slice/modal.

## Acceptance Criteria (Teruji Otomatis)

1. Mode akses default proyek baru = aman (tanpa pengiriman baris) dan bukan `ReviewedColumns`.
2. Review kolom saja tidak mengubah state menjadi pengiriman baris; `reviewed_columns` hanya aktif setelah consent eksplisit.
3. Command menolak aktivasi `reviewed_columns` tanpa consent eksplisit/review kolom.
4. Saat mode tanpa consent, payload ke AI tidak memuat baris sample (tes unit mapping).
5. Modal menampilkan opsi/teks consent jelas dan tes komponen memastikan tombol consent diperlukan.
6. `cargo test --lib`, `npx tsc --noEmit`, `npm test -- --run` lulus.

## Test yang Harus Ditambahkan

- Tes Rust: `DatasetAccessMode::default()` bukan `ReviewedColumns`; mapping payload tiap mode; command consent valid/invalid.
- Vitest `datasetSlice`: review kolom tidak mengubah mode; aksi consent mengubah mode; reset saat ganti dataset.
- Vitest `DatasetAccessConsentModal`: opsi baru muncul, consent harus dikonfirmasi, teks menjelaskan data yang dikirim.

## Risiko, Pengaruh Data Lama, Rollback

- **Risiko:** proyek lama tersimpan `reviewed_columns` diminta consent ulang (aman, disengaja). Mode legacy `structure_only`/`sample_data` tetap terdeserialisasi.
- **Data lama:** nilai enum legacy dipertahankan; mode turun ke aman bila consent tidak tercatat.
- **Rollback:** revert default & UI; enum lama tetap kompatibel.

## Ketergantungan & Ukuran

- Dependency: tidak ada.
- Ukuran: **M** (Rust + Zustand + modal + tes).
