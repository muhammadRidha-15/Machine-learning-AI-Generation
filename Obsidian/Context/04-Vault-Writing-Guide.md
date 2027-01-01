# Vault Writing Guide

> Standar kerja agen saat memperbarui dokumentasi vault. Baca saat mengubah tracker, progress log, roadmap, context, atau catatan keputusan.

## Prinsip

- **Single source of truth:** kode, konfigurasi, test, dan Git menyatakan perilaku aktual. Vault menyimpan konvensi, alasan, keputusan, gotcha, status proyek, dan ringkasan yang membantu navigasi. Jangan salin daftar konfigurasi yang mudah dibaca dari source.
- **Progressive disclosure:** file index tetap ringkas dan menunjuk ke dokumen domain. Simpan detail hanya di dokumen pemilik topik; tautkan, jangan salin.
- **Context pointers:** setiap pointer menyatakan isi target dan kondisi kapan agen perlu membukanya.
- **Demand-driven completion:** selesaikan hanya pembaruan yang diminta atau diwajibkan oleh perubahan; jangan menambah ringkasan sesi tanpa fakta yang diverifikasi.
- **Pruning:** hapus angka, status, path, instruksi, dan bagian usang saat menemukannya. Contoh path vault yang benar: `/mnt/D/Obsidian/Project1/SkripsiML/`; `C:/Obsidian/...` usang.

## Code-First Recency Check (SOP Wajib)

Jalankan sebelum setiap perubahan dokumentasi yang menyatakan status atau perilaku codebase:

1. Periksa `git status --short` untuk mengenali perubahan worktree dan jangan menimpa pekerjaan yang belum commit.
2. Baca `git log -n 10 --oneline` atau log yang dibatasi path relevan untuk menemukan perubahan terakhir.
3. Buka file implementasi, konfigurasi, atau test yang menjadi dasar klaim; gunakan path dan simbol aktual. Untuk penghapusan/perubahan perilaku, periksa diff atau commit terkait.
4. Cocokkan klaim dokumen terhadap fakta tersebut. Jika fakta tidak bisa diverifikasi, tandai belum diketahui dan jangan menulisnya sebagai status terkini.
5. Setelah edit, cek semua pointer/path dan hitung ulang counter dari baris aktual; pastikan hanya perubahan yang diminta masuk.

`git log` saja tidak membuktikan status saat ini; file riil dan perubahan worktree tetap wajib diperiksa. Untuk dokumen vault di luar repository, baca file target aktual sebelum mengubahnya; gunakan Git hanya jika vault memang repository.

## `11-Bug-Feature-Tracker.md`

Tracker adalah sumber status item; jangan menduplikasi daftar itemnya di `10-Progress-Log.md`.

### Active Bugs

Kolom wajib sesuai tabel aktif: `ID`, `Tanggal`, `Priority`, `Deskripsi`, `Reproduksi`, `Status`, `Assigned To`, `Notes`.

- Satu bug per baris. ID `BUG-NNN` unik; tanggal format `YYYY-MM-DD`.
- Priority memakai level konvensional tracker: Critical, High, Medium, Low. Status mencerminkan keadaan aktual (mis. Planned, In Progress, Investigating); jangan tandai Done selagi belum diperbaiki dan diverifikasi.
- Tulis reproduksi ringkas dan dapat diulang; jika belum diketahui, isi `Belum diketahui`. Notes mencatat konteks atau referensi relevan, bukan salinan kronologi.

### Fixed Bugs

Pertahankan kolom aktual: `ID`, `Tanggal Found`, `Priority`, `Deskripsi`, `Fixed In`, `Solution Summary`, `PR/Commit`.

- Pindahkan baris dari Active setelah fix diverifikasi; isi `Fixed In` dengan tanggal verifikasi dan `Solution Summary` dengan perubahan nyata.
- Cantumkan hash commit/PR bila tersedia. Jangan mengarang referensi; tulis `local/uncommitted` bila belum ada commit.

### Ad-Hoc Features

Gunakan tabel `Ad-Hoc Features & Enhancements` yang sudah ada: `ID`, `Tanggal Requested`, `Priority`, `Deskripsi`, `Status`, `Target Phase`, `Solution Summary / Plan`.

- ID `ADHOC-NNN` unik. Pisahkan permintaan baru dari bug; status dan target phase mengikuti keputusan yang telah dikonfirmasi.
- Ringkas rencana atau hasil. Perubahan ruang lingkup/prioritas memerlukan konfirmasi pengguna.

### Counter dan bagian lain

Setelah menambah, memindah, atau menghapus item, hitung ulang statistik dengan menghitung baris pada kategori yang dinyatakan. Counter harus menyebut basis hitung yang jelas dan sinkron dengan tabel; jangan mempertahankan snapshot sprint/sesi lama seperti `Current Sprint (Sesi 14)` sebagai statistik aktif. Jangan mengubah kategori Investigation atau Known Issues kecuali itemnya berubah; bila counter tersedia, hitung dari tabel terkait.

## `10-Progress-Log.md`

Dokumen ini mencatat kronologi perubahan signifikan; bukan dump commit atau daftar tiket.

- Pertahankan tabel `Ringkasan Status Roadmap` sebagai ringkasan per fase. Ubah status/ringkasan hanya setelah memeriksa dokumen roadmap dan bukti implementasi.
- Tambahkan entri baru ke `Progress History` dalam urutan kronologis. Kolom: `Tanggal` (`YYYY-MM-DD`), `Roadmap` (phase/domain/tiket), `Progress` (hasil terverifikasi dan file/domain penting), `Status`.
- Satu entri merangkum satu hasil terkait; gunakan bahasa faktual, bukan rencana sebagai hasil. Hindari mengulang seluruh deskripsi tracker.
- Sertakan commit hash dan hasil test/build yang benar-benar dijalankan jika relevan. Jangan klaim test lulus tanpa output verifikasi; jika belum dijalankan, nyatakan belum diverifikasi.
- Perbarui log hanya jika pekerjaan mengubah status, keputusan, milestone, atau struktur yang layak dicatat; jangan tambahkan baris untuk edit dokumentasi rutin.

## Pemeliharaan dan pointer

Saat mengedit dokumen, periksa bagian terkait untuk sediment: status lama, jumlah test usang, sesi historis yang disajikan seolah aktif, path `C:\Obsidian\...`, dan instruksi yang bertentangan dengan source. Hapus atau koreksi hanya bagian yang sudah diverifikasi; pertahankan sejarah yang masih bernilai dengan label tanggal/konteks yang jelas.

- `04-Bug-Tracker-Guide.md`: prosedur operasional tracker; standar format dan counter dirujuk ke sini.
- `10-Progress-Log.md`: sejarah perubahan; tidak menjadi sumber status item.
- `11-Bug-Feature-Tracker.md`: status bug dan fitur saat ini.
- `00-Quick-Reference.md`: ringkasan/pointer; bukan salinan panduan lengkap.
