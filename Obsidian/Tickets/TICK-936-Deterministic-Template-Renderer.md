# TICK-936 — Renderer Template Deterministik dan Validasi AST

**Status:** ✅ Selesai — implementasi di commit `26f02f8`, disempurnakan di `db09a90`; tes integrasi dan desktop dikonfirmasi pengguna pada 2026-11-27  
**Prioritas:** High  
**Domain:** Rust AI Memory / Python Sidecar  
**Tanggal dibuat:** 2026-11-25  
**Dependency:** TICK-934, TICK-935

## Tujuan

Mengubah template dan parameter bertipe menjadi kode Python deterministik tanpa LLM, lalu memeriksanya secara lokal tanpa menjalankan kode. Belum ada perubahan yang terlihat oleh pengguna; integrasi ke alur pipeline masuk TICK-937.

## Ruang Lingkup

- **Rust:** modul baru `src-tauri/src/ai/memory/template_render.rs` menerima template versi eksplisit. Gunakan ID dan versi saat mengambil template dari penyimpanan; jangan memilih versi terbaru secara implisit.
- **Skema:** tetapkan format `params_schema` di TICK-936: nama parameter dipetakan ke tipe dan, bila relevan, `min`/`max` atau `options`. TICK-935 menyimpannya sebagai teks per versi; tidak perlu migrasi. Terapkan aturan TICK-934 yang relevan dengan memakai skema template, bukan metadata dari pemanggil. Tolak skema tidak sah, parameter kurang atau berlebih, nilai salah tipe, dan angka non-finite. Jangan konversi nilai atau isi default diam-diam. Pertahankan batas angka inklusif, pencocokan opsi string secara persis, dan penolakan string kosong atau hanya spasi.
- **Placeholder:** gunakan format `{{param_key}}` dengan nama `[a-z][a-z0-9_]*`. Setiap kemunculan harus cocok dengan tepat satu posisi ekspresi nilai. Tolak penanda tidak dikenal, penanda di dalam string atau komentar, nama fungsi atau variabel, atribut, dan target penugasan. Rust mengganti penanda dalam satu lintasan dengan literal Python utuh; jangan memindai ulang hasil substitusi.
- **Python sidecar:** tambahkan rute lokal **`POST /validate`**. Rute ini belum ada. Dalam satu permintaan, periksa posisi setiap placeholder pada template asli dengan AST, lalu periksa kode akhir dengan `utils/validator.py:validate_script`. Jangan jalankan kode atau ubah perilaku rute eksekusi yang sudah ada. Router eksekusi saat ini dipasang di `/execute`; pastikan rute baru benar-benar tersedia di `/validate`, bukan `/execute/validate`.
- **Hasil:** Rust hanya mengembalikan kode dengan status `rendered` jika kedua pemeriksaan lolos secara eksplisit. Kesalahan template atau parameter menjadi `render_failed`; penolakan kode, timeout, sidecar tidak tersedia, atau respons rusak/tidak lengkap menjadi `validation_failed`. Kedua kegagalan tidak mengembalikan kode. Sertakan alasan terstruktur agar TICK-937 tidak perlu mengurai pesan teks.

## Di Luar Ruang Lingkup

- Eksekusi kode hasil render, perubahan UI, dan fallback AI per step (TICK-937).
- Retrieval template (TICK-938) dan pembuatan katalog (TICK-942).
- Penguatan aturan validator Python: tindak lanjut terpisah, bukan syarat implementasi tiket ini.

## Acceptance Criteria

1. Template versi eksplisit dan parameter valid menghasilkan byte kode yang identik pada render berulang. Versi yang tidak ditemukan gagal dengan jelas; uji integrasi memakai penyimpanan TICK-935.
2. Parameter kurang, berlebih, salah tipe, di luar rentang, atau di luar opsi ditolak. Metadata pemanggil tidak dapat menggantikan aturan skema.
3. Placeholder tidak dikenal atau di luar posisi nilai menggagalkan render. Kutip, backslash, baris baru, Unicode, dan karakter kontrol tetap menjadi isi literal, bukan kode. String kosong ditolak sesuai TICK-934.
4. Kode hanya dikembalikan jika pemeriksa yang ada menyatakan lolos. Tes memastikan impor dan builtin yang sudah ditolak pemeriksa tetap ditolak lewat rute baru. Lolos bukan jaminan bahwa semua perilaku terlarang terdeteksi.
5. Penolakan kode, sidecar tidak tersedia, timeout, atau respons tidak valid menghasilkan `validation_failed` tanpa mengembalikan kode. Tes membedakannya dari `render_failed`.
6. Tes Python membuktikan `/validate` tidak menjalankan kode. Renderer tidak memanggil provider AI atau mencatat pemakaian token.

## Catatan Teknis

- Python tetap satu-satunya pemilik pemeriksaan AST. Pemeriksaan posisi placeholder terpisah dari aturan `validate_script`; jangan membuat parser AST kedua di Rust.
- Konteks: DEC-045, DEC-048. Batas kriteria validator disetujui pengguna pada 2026-11-27.
