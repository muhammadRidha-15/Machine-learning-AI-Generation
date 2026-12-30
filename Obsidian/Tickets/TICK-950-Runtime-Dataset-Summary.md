# TICK-950 — Ringkasan Dataset Runtime per Step

**Status:** ✅ Selesai 2026-12-05 (TICK-950-0, TICK-950-1, TICK-950-2). Verifikasi desktop dikonfirmasi pengguna. TICK-950-3 tertunda karena belum ada cache generasi.  
**Prioritas:** Medium  
**Domain:** Python Engine / Rust Backend / Prompt / Benchmark  
**Tanggal dibuat:** 2026-12-05  
**Dependency:** [[TICK-949-Hapus-Regresi-Fokus-Klasifikasi]] (klasifikasi-only), [[TICK-932-AI-Dataset-Access-Consent]] (izin data), [[TICK-934-Step-Parameter-Contract]] (kontrak parameter step). Terkait ADHOC-024.

## Tujuan

Mengirim ringkasan kondisi DataFrame aktual setelah sebuah step dieksekusi ke prompt step berikutnya dan ke prompt regenerate-step, sehingga AI memilih kolom berdasarkan state nyata, bukan hanya profil CSV awal.

## Latar Masalah

Saat ini AI hanya menerima:

- `profile_json` dari CSV awal,
- target column,
- `step_history` berisi nama, tipe, status, dan script step,
- `candidate_spec`,
- memory.

AI tidak menerima state `df` aktual setelah step berjalan: shape baru, kolom hasil one-hot encoding atau feature engineering, dtype baru, sisa missing, dan distribusi kelas setelah balancing. Tidak ada re-profiling pasca-step; `/profile` hanya memproses CSV awal.

Akibatnya step turunan rawan salah kolom: scaling yang seharusnya hanya mengenai kolom hasil encoding, feature selection setelah feature engineering, dan class balancing yang mengubah komposisi target. AI dapat merujuk kolom yang sudah dihapus, melupakan kolom baru, atau memakai dtype yang salah.

## Desain

### Ringkasan dari Python

Python mengembalikan ringkasan setelah eksekusi step berhasil:

| Field | Isi |
| --- | --- |
| `shape` | jumlah baris dan kolom aktual |
| `columns` | daftar nama kolom |
| `dtypes` | dtype per kolom |
| `missing_ratio` | rasio missing per kolom |
| `n_unique` | jumlah nilai unik per kolom (opsional, lihat batas dataset besar) |
| `head` | 5 baris awal `df` |

Ringkasan disimpan sebagai JSON di kolom baru `pipeline_steps.runtime_summary`, maksimal 64 KB. Sample mentah tidak disimpan; hanya `head(5)`.

`head(5)` dipilih agar konsisten dengan sample profil yang sudah dikirim hari ini, sehingga bentuk data yang dilihat AI tidak berubah antar sumber.

### Izin Data

Alur impor sekarang: upload → review kolom → CSV proyeksi → mode `reviewed_columns`. Ringkasan runtime dibaca dari `df` kernel yang berasal dari CSV proyeksi, jadi bukan kelas kebocoran baru. Tiket ini tidak merancang cabang `structure_only` baru dan tidak mengubah perilaku izin data.

### Dataset Besar

Ukuran ringkasan O(kolom), bukan O(baris):

| Jumlah baris | Perlakuan |
| --- | --- |
| ≤ 50.000 | hitung penuh |
| 50.000–1.000.000 | hitung penuh, lewati `n_unique` untuk kolom teks |
| > 1.000.000 | statistik dari sampel 50.000 baris `random_state=42`, set `estimated: true`; `head(5)` tetap dari baris awal `df` |

### Delta ke Prompt

Bandingkan ringkasan dengan profil awal dan ringkasan step sebelumnya. Kirim hanya:

- kolom baru,
- kolom hilang,
- dtype berubah,
- perubahan shape.

### Batas Token

- maksimal 80 kolom,
- string dipotong 40–60 karakter,
- teks panjang dikirim sebagai panjang rata-rata + 1 contoh terpotong,
- bila melewati batas, `head` hanya untuk kolom yang berubah,
- cap total 64 KB.

### Regenerate

Prompt regenerate-step menyertakan stderr ringkas: 1–3 baris terakhir traceback, agar AI memperbaiki penyebab kegagalan, bukan menebak.

### Cache dan Reproduksibilitas

Fingerprint ringkasan masuk cache key generasi; seed tetap. Dua arm benchmark menerima ringkasan yang sama sehingga perbandingan tetap sah, tetapi token naik sehingga baseline H1 harus dihitung ulang.

## Sub-Tiket

| Tiket | Cakupan | Status | Dependency |
| --- | --- | --- | --- |
| TICK-950-0 | Kontrak ringkasan Python: builder ringkasan (`shape`, `columns`, `dtypes`, `missing_ratio`, `n_unique` opsional, `head(5)`), aturan sampling 50.000/1.000.000 baris, cap 64 KB, tanpa baca ulang CSV; unit test termasuk dataset 2 juta baris | ✅ Selesai (2026-12-05) | TICK-950 |
| TICK-950-1 | Persistensi dan transport: migrasi kolom `pipeline_steps.runtime_summary`, model Rust, tulis hanya setelah step sukses, kembalikan ringkasan dari endpoint eksekusi step | ✅ Selesai (2026-12-05) | TICK-950, TICK-950-0 |
| TICK-950-2 | Injeksi prompt: delta terhadap profil awal dan ringkasan sebelumnya, batas token, stderr 1–3 baris di prompt regenerate | ✅ Selesai (2026-12-05) | TICK-950, TICK-950-1 |
| TICK-950-3 | Fingerprint ringkasan di cache key generasi, penyesuaian benchmark H1, tes jalur ringkasan (Rust dan pytest) serta pemeriksaan perilaku izin data | ⏸ Tertunda: belum ada cache generasi di kode | TICK-950, TICK-950-1, TICK-950-2 |

## Urutan Implementasi

1. **TICK-950-0** menetapkan bentuk ringkasan dan aturan biaya; tanpa penyimpanan dan tanpa prompt.
2. **TICK-950-1** menyimpan ringkasan per step dan mengembalikannya ke Rust.
3. **TICK-950-2** memakai ringkasan di prompt step berikutnya dan prompt regenerate.
4. **TICK-950-3** mengunci reproduksibilitas, menghitung ulang baseline benchmark, dan menutup jalur dengan tes.

## Acceptance Criteria

1. Step kedua menerima ringkasan step pertama di prompt.
2. Prompt regenerate memuat stderr.
3. Dataset 2 juta baris menghasilkan ringkasan < 64 KB tanpa membaca ulang CSV.
4. Perilaku izin data tidak berubah.
5. Tes Rust dan pytest menutup jalur ringkasan.

## Dampak yang Disengaja

- Prompt step dan regenerate bertambah panjang; baseline token arm H1 harus dihitung ulang.
- Kedua arm benchmark menerima ringkasan yang sama, sehingga perbandingan kualitas dan token antar-arm tetap sah.
- Ringkasan hanya untuk konsumsi AI; UI tidak menampilkan ringkasan ini pada tiket ini.

## Catatan Teknis

- `head(5)` diambil dari baris awal `df`, bukan dari sampel, agar sama dengan sample profil.
- Statistik sampel memakai `random_state=42`; nilai seed lain tidak sah untuk reproduksibilitas benchmark.
- Ringkasan adalah turunan `df` kernel; jangan membaca ulang CSV dari disk.
- `n_unique` untuk kolom teks dilewati di rentang 50.000–1.000.000 baris karena biayanya O(baris); jangan menggantinya dengan pembacaan kolom penuh.
- Cap 64 KB adalah batas keras setelah serialisasi; turunkan `n_unique`, lalu `head`, lalu daftar kolom bila melewati batas. Jangan memotong JSON di tengah struktur.
- Delta dihitung terhadap profil awal dan ringkasan step sebelumnya, bukan hanya salah satunya.
- Jangan mengubah perilaku `reviewed_columns` atau menambah cabang `structure_only`.

## Verifikasi

```bash
pytest python-engine/tests
cargo test --manifest-path src-tauri/Cargo.toml
```

Pemeriksaan manual: jalankan dua step berurutan pada dataset uji, periksa prompt step kedua memuat delta ringkasan step pertama; picu kegagalan step, periksa prompt regenerate memuat 1–3 baris traceback.

## Catatan Implementasi (2026-12-05)

Hasil yang sudah masuk commit `1afa9f3`:

- **Temuan:** `new_profile` sudah dihitung setiap step sukses oleh kernel (`__mlflow_build_profile(df)` → `build_profile`). Karena itu ringkasan tidak butuh round-trip kernel baru; ia diproyeksikan dari profil yang sudah ada.
- **Python** (`core/profiling.py`, `core/engine.py`, `core/session_manager.py`, `models/session_schemas.py`): `build_profile` menerapkan aturan biaya 50.000/1.000.000 baris; `build_runtime_summary` memproyeksikan profil ke kontrak, dengan cap 80 kolom dan 64 KB serta urutan degradasi `n_unique` → `head` 5→2→1→0 → potong kolom. Sel string dipotong 60 karakter. `runtime_summary` null saat eksekusi gagal.
- **Penyimpangan kecil dari desain:** kunci `estimated` hanya ditulis bila bernilai true (absen = false); `missing_values` juga dihitung dari sampel saat > 1.000.000 baris agar konsisten dengan `missing_ratio`; saat kolom dipotong cap, kunci pada `head` ikut difilter. `n_unique` tidak memuat kolom teks pada rentang 50.000–1.000.000 baris.
- **Rust** (`db/connection.rs`, `db/pipeline_steps.rs`, `models/pipeline.rs`, `commands/pipeline/execution.rs`, `commands/pipeline/step_mutation.rs`): migrasi aditif `pipeline_steps.runtime_summary` dan `pipeline_steps.last_error`; simpan hanya saat sukses, `last_error` berisi 1–3 baris stderr terakhir (cap 2 KB) saat gagal. Delta ringkasan dibangun dari profil awal dan step sukses terakhir, dibatasi 40 baris/2 KB.
- **Prompt:** `{{runtime_state}}` pada `run-step.user.md` plus aturan "pakai state runtime sebagai kebenaran saat berbeda dengan profil awal" di `run-step.system.md`; `{{error_context}}` pada `regenerate-step.user.md` plus instruksi memperbaiki akar penyebab di `regenerate-step.system.md`.
- **Tipe:** `StepResult.runtime_summary?: unknown` opsional; UI tidak menampilkan ringkasan.
- **TICK-950-3 tertunda:** tidak ada cache generasi di kode saat ini, jadi fingerprint cache belum punya pemilik. Penyesuaian baseline H1 tetap berlaku saat harness benchmark dijalankan.
- **Verifikasi:** pytest 172 lulus; `cargo test --lib` 279 lulus; `npx tsc --noEmit` dan `npm run build` bersih. Uji desktop dua step berurutan dan alur regenerate gagal dikonfirmasi pengguna pada 2026-12-05.
- **Batasan yang diketahui:** jalur eksekusi stateless (`/executor/step`) mengembalikan `runtime_summary`, tetapi prompt step normal memakai jalur sesi; pada jalur stateless ringkasan tidak dipersistensi per step.

## Di Luar Ruang Lingkup

- Menampilkan ringkasan runtime di UI.
- Endpoint re-profiling pasca-step atau perubahan `/profile`.
- Perubahan perilaku izin data dan cabang `structure_only`.
- Migrasi data lama; step lama tanpa `runtime_summary` diperlakukan sebagai belum punya ringkasan.
