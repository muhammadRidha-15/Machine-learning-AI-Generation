# TICK-937 — Jalur Template per Step dengan Fallback AI

**Status:** ✅ Selesai — implementasi di commit `db09a90`; jalur template terverifikasi di desktop pada 2026-12-06.

**Verifikasi:** `cargo test` masih melaporkan `dead_code` untuk lima operasi penyimpanan template TICK-935 yang saat ini hanya dipanggil oleh tes. Warning tidak menggagalkan tes dan tidak mengubah jalur retrieval TICK-938.  
**Prioritas:** High  
**Domain:** Rust Pipeline Execution  
**Tanggal dibuat:** 2026-11-25  
**Dependency:** TICK-933, TICK-934, TICK-936, TICK-938

## Tujuan

Membuat setiap step mencoba template lebih dulu. Jika template valid, kode dirender tanpa LLM. Jika tidak, AI membuat **step itu saja**. Planning Step A/B tidak diubah dan token planning tidak dihitung.

## Ruang Lingkup

- Ekstrak pembuatan kode di `src-tauri/src/commands/pipeline/execution.rs` menjadi satu fungsi `generate_step_code(...)`.
- Urutan:
  1. muat step dan parameter;
  2. cari template aktif yang layak;
  3. render;
  4. validasi AST;
  5. sukses: pakai kode template, `render_mode = template`, `llm_calls = 0`, token `0`;
  6. gagal: panggil AI hanya untuk step ini, `render_mode = ai`, `fallback_used = true`, alasan dicatat.
- Alasan fallback: `no_match`, `incompatible`, `render_failed`, `validation_failed`.
- Simpan provenance dan token ke `pipeline_steps` segera setelah hasil didapat.
- Jalur template tidak boleh memanggil `format_memories_for_prompt`.
- Jalur AI tetap memakai perilaku sekarang, termasuk injeksi memori prompt.
- Jika AI pembuat skrip gagal, step berstatus `failed`; kode tidak dieksekusi.

### Pemeriksaan parameter skrip AI (dari TICK-943)

- Setelah skrip lolos validasi kode, panggil AI kedua hanya untuk skrip buatan AI pada step `tracked` yang belum punya daftar parameter tepercaya untuk versi skrip tersebut. Lewati `none`, `optional`, dan template valid. Terapkan kebijakan akses data proyek; jika skrip tidak boleh dikirim, lewati pemeriksaan.
- AI hanya mengusulkan nama, nilai, dan lokasi kandidat; tidak mengubah skrip. Verifikasi kandidat terhadap skrip yang sama dan kontrak TICK-934. Abaikan kandidat ambigu, tidak cocok, atau tidak valid; jangan menandai temuan AI sebagai `user`.
- Pakai ulang hasil pemeriksaan yang selesai, termasuk daftar kosong, untuk versi skrip yang sama. Jika skrip berubah, periksa ulang hanya bila tetap memenuhi syarat. Pemeriksaan gagal atau kosong tidak menghalangi run normal dan bukan perintah hapus parameter.
- Serahkan kandidat terverifikasi ke penyimpanan TICK-934 setelah versi skrip yang sama berhasil dijalankan. Sertakan pemakaian token, jumlah panggilan, durasi, dan jumlah kandidat yang lolos untuk pencatatan TICK-939.

## Di Luar Ruang Lingkup

- Mengubah planning Step A/B.
- Menghitung atau mengukur token planning.
- Template seluruh pipeline sekaligus.
- Perubahan UI step card.
- `step_mutation` regenerate; ticket terpisah bila diperlukan setelah jalur utama stabil.

## Acceptance Criteria

1. Step dengan template valid tidak memanggil provider AI.
2. Step tanpa template tetap menghasilkan kode lewat AI seperti sebelumnya.
3. Pemeriksaan kedua hanya berjalan jika memenuhi syarat; menjalankan ulang skrip yang sama setelah hasil kosong atau berisi kandidat tidak memanggil AI lagi. Kandidat tidak valid tidak disimpan; kegagalan pemeriksaan tidak menggagalkan eksekusi.
4. Setiap hasil menyimpan `render_mode`, template id/versi bila ada, `fallback_used`, dan `fallback_reason`.
5. Token yang tersimpan berasal dari respons provider nyata; nilai tidak diketahui disimpan `NULL`, bukan `0`.
6. Kode template yang gagal validasi tidak pernah dieksekusi.
7. Pipeline campuran (sebagian template, sebagian AI) berjalan sampai selesai.
8. Tidak ada perubahan pada output planning Step A/B.

## Verifikasi desktop — Imputation

- Pengujian desktop menemukan `Parameter 'strategy': nilai tidak ada dalam pilihan`. Respons awal provider belum diperiksa, jadi belum diketahui apakah `options` hilang atau nilainya tidak cocok.
- Commit `52cc05f` memperjelas kontrak `select` di prompt generasi. Tes regresi parser dan validator lulus: metadata valid diterima; pilihan hilang atau tidak cocok ditolak. Chat otomatis tidak diubah.
- Pengguna mengonfirmasi pipeline desktop berjalan lancar. Skrip Imputation yang diperiksa memakai median pandas, bukan `SimpleImputer` dengan `strategy` bertipe `select`; skenario itu dibuktikan oleh tes regresi, bukan run desktop tersebut.
- Uji desktop rerun Encoding dengan skrip tersimpan lulus setelah perbaikan BUG-052 (`57a76fb`). Ini bukan verifikasi pemilihan template. Uji jalur template di desktop masih memerlukan database uji berisi template aktif, terverifikasi, dan kompatibel; katalog benchmark tidak otomatis masuk ke database desktop.

## Verifikasi desktop jalur template (2026-12-06)

Probe lokal dipasang ke `app.db` desktop: template no-op `df = df.copy()` untuk tujuh jenis step preprocessing plus evaluasi `verified` untuk tiga nama problem type klasifikasi. Katalog benchmark memang tidak masuk ke DB desktop, jadi probe ini yang membuat jalur template bisa diuji.

Hasil pada sesi `ff8ced55` (satu run, campuran):

| Step | `render_mode` | Template | `fallback_reason` | `llm_calls` | Token |
| --- | --- | --- | --- | --- | --- |
| `imputation` | `template` | id 1 v1 | — | 0 | 0 / 0 |
| `encoding` | `template` | id 2 v1 | — | 0 | 0 / 0 |
| `feature_engineering` | `template` | id 5 v1 | — | 0 | 0 / 0 |
| `scaling` (template invalid) | `ai` | id 8 v2 | `validation_failed` | 1 | 12319 / 1225 |
| `drop_columns`, `split_data` | `ai` | — | `no_match` | 1 | token provider nyata |

Pemetaan AC:

- AC 1 lulus: tiga step template berjalan dengan `llm_calls = 0` dan token 0; tidak ada respons provider untuk step itu.
- AC 2 lulus: step tanpa template tetap `render_mode = ai`.
- AC 4 lulus: `render_mode`, `template_id`/`template_version`, `fallback_used`, dan `fallback_reason` tersimpan per step.
- AC 5 lulus: token template 0; token run AI berasal dari provider; nilai tidak diketahui tersimpan NULL.
- AC 6 lulus: template berisi `import os` menghasilkan `validation_failed`, kode tidak dieksekusi, dan step jatuh ke AI.
- AC 7 lulus: satu pipeline berisi empat step template dan beberapa step AI selesai berurutan.
- AC 3 tetap diverifikasi lewat tes Rust; desktop tidak menguji pemeriksaan parameter karena step template melewati pemeriksaan itu.
- AC 8 (planning Step A/B tidak berubah) bersifat desain dan tidak diukur lewat run ini.

Catatan: probe no-op membuat step template tidak mengubah data, jadi sesi uji ini bukan analisis nyata dan metriknya tidak dipakai. Probe dihapus kembali dengan `--clean` setelah pengujian.

Temuan sampingan: DB desktop memiliki trigger `pipeline_template_content_immutable` yang menolak `UPDATE` isi template, sedangkan trigger itu tidak ada di source worktree ini. Perlu dicek apakah `app.db` dibuat oleh build dari worktree lain; tidak memblokir verifikasi.

## Catatan Teknis

- Titik hook saat ini: `execution.rs:268`.
- `memory_used = "library"` tetap dipertahankan untuk kompatibilitas UI lama; provenance baru menjadi sumber utama.
- Konteks: DEC-041, DEC-046, DEC-048.
