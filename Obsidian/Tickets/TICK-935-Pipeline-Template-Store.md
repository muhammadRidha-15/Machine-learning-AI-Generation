# TICK-935 — Penyimpanan Template Pipeline Versioned

**Status:** ✅ Selesai — commit `7ab1ee5`; acceptance criteria diverifikasi lewat tes dan skema pada 2026-12-06
**Prioritas:** High  
**Domain:** Rust DB / Memory  
**Tanggal dibuat:** 2026-11-25  
**Dependency:** TICK-933

## Tujuan

Menyimpan template per jenis step sebagai objek immutable dan versioned, sehingga perubahan tidak menimpa bukti evaluasi lama.

## Ruang Lingkup

- Modul baru `src-tauri/src/db/memory/templates.rs`.
- Operasi:
  - `insert_template` — selalu membuat versi baru;
  - `activate_template` — hanya mengubah status;
  - `supersede_template` — hanya mengubah status;
  - `get_active_template(step_type)`;
  - `list_templates(step_type)`;
  - `get_template(id, version)`.
- `fingerprint` dihitung dari isi template, schema parameter, dan capability.
- Template aktif lama otomatis menjadi `superseded` saat versi baru diaktifkan.
- Tes memastikan isi versi lama tidak berubah setelah versi baru dibuat.

## Di Luar Ruang Lingkup

- Renderer dan validasi kode.
- Retrieval dan ranking.
- Penulisan dan seed katalog khusus benchmark ([[TICK-942-Initial-Template-Catalog]]). Aplikasi tidak mengisi penyimpanan template pengguna saat pertama dijalankan.
- Pembentukan dan promosi calon template dari sesi pengguna (tindak lanjut terpisah). Pemicunya evaluasi akhir yang berhasil dan menghasilkan metrik valid di atas *majority-class baseline* (`DEC-051`), bukan keberhasilan satu step card atau ekspor. Batas domain aplikasi desktop (2026-12-13):
  - **Pre-processing & `evaluation`:** kandidat utama template deterministik (0 token AI; menjaga format metrik `f1_weighted`/`baseline_score` konsisten).
  - **`training` / `model_comparison`:** tetap dikecualikan dari `procedural_memory` (di desktop sudah memakai `algorithm_guide`/`compact_candidate_spec`); hanya layak dipromosikan ke `pipeline_templates` bila template mendukung variasi algoritma atau kunci dibedakan per algoritma (karena `idx_templates_one_active` membatasi 1 template aktif per `step_type`).
  - **Visualisasi metrik (`plot_*`):** boleh dijadikan template deterministik 0-parameter (`ParameterPolicy::None`) untuk stabilitas UX, tetapi **tidak** dinilai dengan `f1_weighted` model di `experience_evaluations` (kelayakan cukup valid AST + eksekusi sukses + menghasilkan plot; gunakan *circuit breaker* bila gagal eksekusi).
  - Calon template yang memengaruhi model hanya boleh diaktifkan setelah detail khusus dataset dipisahkan, validasi lolos, dan template berhasil diuji pada dataset lain yang kompatibel.
- UI pengelolaan template.

## Acceptance Criteria

1. Dua versi untuk `step_type` yang sama dapat hidup berdampingan.
2. Mengaktifkan versi baru tidak mengubah baris versi lama.
3. Hanya satu template `active` per `step_type`.
4. `get_active_template` mengembalikan `None` jika tidak ada yang aktif.
5. Fingerprint berubah jika isi template, schema parameter, atau capability berubah.
6. Tidak ada jalur kode yang meng-UPDATE `code_template`.

## Catatan Teknis

- Reuse `Database` dan `rusqlite`; jangan menambah ORM.
- Jangan memakai `procedural_memory` sebagai tabel template; itu tetap menyimpan script custom step lama.
- Konteks: DEC-045 (template immutable), DEC-048 (dua arm).

## Verifikasi 2026-12-06

Penyimpanan template tidak punya permukaan UI (memang di luar ruang lingkup), jadi acceptance criteria diverifikasi lewat tes dan skema di HEAD `1afa9f3`, bukan uji desktop.

| AC | Bukti |
| --- | --- |
| 1–3 | `db::memory::templates::tests::versions_are_immutable_and_activation_is_atomic` — dua versi hidup berdampingan, versi lama tidak berubah setelah versi baru dibuat, dan versi lama menjadi `superseded` saat versi baru diaktifkan. Indeks unik parsial `idx_templates_one_active` (`src-tauri/src/db/schema.rs:248`) menegakkan satu template `active` per `step_type`. |
| 4 | Tes yang sama — `get_active_template` mengembalikan `None` sebelum aktivasi dan setelah `supersede_template`. |
| 5 | `fingerprint_covers_each_field_without_boundary_ambiguity` — fingerprint berubah saat `code_template`, `params_schema`, atau capability berubah. |
| 6 | Tidak ada pernyataan SQL `UPDATE ... code_template` di `src-tauri/src`; `code_template` hanya ditulis lewat `insert_template`. Tes imutabilitas juga memastikan baris lama identik setelah insert berikutnya. |

Perintah verifikasi: `cargo test --lib -- template parameter` → 23 lulus, 0 gagal.
