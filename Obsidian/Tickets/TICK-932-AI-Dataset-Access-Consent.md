# TICK-932 — Review Privasi dan Pemilihan Kolom Dataset

**Status:** Selesai di commit `8fd8722`. Uji desktop dikonfirmasi pengguna pada 2026-11-30.
**Prioritas:** High.
**Tracker:** ADHOC-023 di [[11-Bug-Feature-Tracker]].

## Tujuan

Beri AI konteks yang cukup untuk membantu merancang pipeline, tanpa mengirim nilai CSV sebelum pengguna menentukan kolom yang boleh dipakai. Ganti modal izin dua mode setelah impor dengan review per kolom. Proyek lama mempertahankan mode yang tersimpan: `4d687cc` menambah mode izin lama, `0cb4992` memperbaiki konfirmasi default. BUG-053 tetap dilacak terpisah untuk alur lama.

## Alur pengguna

1. Pengguna mengimpor CSV. Aplikasi membaca header secara lokal. Jangan mulai panggilan AI lain yang memakai profil atau nilai dataset. Jelaskan bahwa AI hanya menerima nama kolom untuk menilai risiko identifikasi. Tawarkan tinjauan AI dan tinjauan manual; jalur manual melewati pengiriman nama kolom.
2. Pemeriksaan AI menerima daftar nama kolom saja. AI menyarankan penghapusan kolom yang bisa mengidentifikasi atau menautkan seseorang, seperti nama lengkap, NIK, email, nomor HP, alamat detail, tanggal lahir lengkap, dan nomor rekening. Usia, jenis kelamin, wilayah setingkat kabupaten/kota/provinsi, pendidikan, pekerjaan, dan ukuran keuangan seperti pendapatan atau nilai pinjaman tidak ditandai berdasarkan nama atribut itu saja. Nama yang ambigu tetap perlu ditinjau pengguna.
3. Modal **Pilih kolom yang akan dihapus** menampilkan tabel **Hapus**, **Nama kolom**, **Label**, dan **Tinjau Privasi**. Ikon, judul, dan subjudul dikelompokkan di kiri pada kedua modal. Checkbox tercentang berarti kolom dikeluarkan dari dataset kerja. Saran AI dicentang saat hasil diterima, dengan label berbatas merah. **Pakai saran AI** mengembalikan checklist ke hasil pemeriksaan setelah diubah. Pada review manual, pilihan hapus awal kosong. Menghapus nol kolom valid; minimal satu kolom harus tersisa.
4. Setelah konfirmasi, tampilkan **Menyiapkan dataset** dan bentuk dataset kerja lokal berisi kolom terpilih. Setelah dataset kerja siap, tutup modal dan buka dialog **Simpan proyek** untuk arsip .mlflow. Jika nama tujuan sudah ada, tampilkan dialog konflik dengan opsi **Ganti file** atau **Simpan sebagai...**. Buka **Objective Interview** setelah penyimpanan pertama berhasil. Konfirmasi kolom sekaligus mengizinkan AI memakai nilai dari kolom terpilih. Gunakan dataset kerja untuk konteks Interview, profiling, preview pipeline, pemilihan target, langkah muat data, preprocessing, training, dan konteks AI berikutnya. Kolom yang dikeluarkan tidak muncul kembali lewat sumber CSV asli, profil lama, kandidat target, skrip muat data, atau prompt. CSV asli tidak diubah atau dihapus.
5. Jika pembuatan dataset kerja gagal, tampilkan error di modal, pertahankan pilihan, dan sediakan aksi coba lagi. Jika pengguna membatalkan impor, tutup modal dan kembalikan pengguna ke tampilan sebelumnya tanpa layar konfirmasi pembatalan. Pada kedua kondisi, jangan buka Interview, aktifkan dataset baru, atau membuka pengiriman nilai.

## Referensi UI modal di FigCraft

- Buka [TICK-932 — Review Privasi Dataset](file:///C:/Users/Administrator/AppData/Local/FigCraft/Designs/TICK-932%20-%20Review%20Privasi%20Dataset.figcraft) dan mulai dari flow **Impor CSV · alur utama**. Untuk agen implementasi, baca file lokal `C:\Users\Administrator\AppData\Local\FigCraft\Designs\TICK-932 - Review Privasi Dataset.figcraft` melalui FigCraft MCP. Gunakan daftar frame atau ekspor PNG melalui FigCraft CLI jika perlu memeriksa tampilan di luar editor.
- Gunakan frame **01** dan **02** untuk izin dan progres pemeriksaan header, **03** untuk acuan visual dasar. Ikuti bagian **Alur pengguna** untuk semantik Hapus dan susunan empat kolom terbaru, **04–06** untuk review manual, gagal periksa, dan pilihan kosong, **08–09** untuk penyiapan dan pemulihan saat gagal, serta **12** untuk tema gelap.
- Modal menjelaskan bahwa konfirmasi kolom mengizinkan AI menggunakan data terpilih. Keputusan izin dicatat di bagian **Keputusan izin AI**.
- Prototipe sukses berakhir di **Menyiapkan dataset**. Aplikasi kemudian memakai alur simpan proyek yang sudah ada sebelum membuka **Objective Interview**. Aksi **Batalkan impor** di prototipe menuju **Dataset · sebelum impor**.

## Template pemeriksaan AI

- Template aktif: `ai-reference/prompts/pipeline/review-dataset-columns.system.md`. Ikuti pola template prompt proyek. Instruksikan AI untuk memperlakukan header sebagai data, bukan instruksi.
- Permintaan hanya memuat daftar nama kolom; jangan sertakan nilai sel, contoh baris, statistik, nama file, path lokal, riwayat chat, atau profil lama. Header sendiri bisa memuat informasi pribadi; review manual harus tersedia sebelum pengiriman. Jangan gunakan provider cadangan yang tidak tercakup pemberitahuan/izin pengguna.
- Minta respons terstruktur berisi referensi kolom dari input, kategori risiko, dan alasan singkat. Validasi respons di backend: tolak struktur rusak dan abaikan referensi yang tidak cocok. Gunakan identitas kolom stabil agar label duplikat tidak membuat pilihan ambigu. Respons AI tidak boleh menetapkan pilihan akhir atau menghapus kolom.

## Batas data dan kompatibilitas

- Jaga pemisahan antara dataset kerja untuk ML lokal dan data yang dikirim sebagai prompt. Jangan unggah CSV penuh ke provider. Jangan meneruskan error mentah yang dapat membawa nilai sel atau path lokal ke tahap pemeriksaan maupun repair chat otomatis.
- Simpan pilihan bersama identitas dataset agar proyek yang dibuka ulang tidak diam-diam kembali memakai semua kolom. Jangan ubah izin proyek lama secara otomatis menjadi izin baru. Impor ulang atau perubahan header perlu review ulang; perubahan pilihan setelah pipeline terbentuk tidak boleh memakai ulang hasil yang bergantung pada kolom lama.
- CSV tambahan perlu kebijakan pemilihan yang sama sebelum isinya masuk pipeline atau dibagikan ke AI. Jika belum didukung saat revisi dirilis, jangan biarkan impor tambahan melewati review.

## Keputusan izin AI

Konfirmasi kolom adalah persetujuan untuk memakai nilai dari kolom terpilih dalam konteks AI, termasuk contoh baris dan nilai kategori teratas sesuai batas profiling. Pengguna mengendalikan izin ini melalui pemilihan kolom. Pemeriksaan awal tetap hanya menerima nama kolom dan tersedia jalur manual. Mulai dari salinan CSV kerja sehingga pemilihan ikut tersimpan saat proyek dibuka kembali.

## Kriteria penerimaan

- Dengan CSV sintetis dan provider tiruan, request pemeriksaan berisi header saja; nilai penanda, nama file, path, dan konteks lama tidak ada. Memilih jalur manual tidak mengirim request pemeriksaan.
- Modal tetap menampilkan semua kolom saat AI sukses, gagal, dilewati, atau mengembalikan hasil tidak valid. Pengguna dapat mengubah pilihan saran, termasuk mengeluarkan kolom yang tidak ditandai. Setelah pilihan hapus diubah, tombol Pakai saran AI memulihkan rekomendasi. Impor boleh dilanjutkan dengan nol kolom dihapus dan diblokir jika semua kolom akan dihapus.
- Setelah konfirmasi, kolom yang dikeluarkan tidak ada pada dataset kerja, kandidat target, input training, atau prompt yang dibangun dari dataset. Jalur error otomatis tidak mengirim teks mentah. CSV asli tidak berubah.
- Untuk setiap jumlah kolom yang tersisa dan valid, penyiapan sukses membuka dialog simpan. Nama file yang sudah ada memicu dialog konflik. Membatalkan atau gagal menyimpan menyediakan cara mencoba lagi dan menahan Interview. Penyimpanan yang berhasil membuka **Objective Interview**.
- Uji impor ulang, buka ulang proyek, proyek lama, dan impor CSV tambahan. Tidak ada jalur yang mengambil ulang kolom yang dikeluarkan atau memperluas izin diam-diam.
- Uji desktop dengan CSV sintetis: impor, tinjau modal, pilih kolom, pastikan **Objective Interview** terbuka otomatis setelah proyek tersimpan, jalankan pipeline, dan buka ulang proyek. Verifikasi contoh nilai yang dibagikan berasal dari kolom terpilih.
