	# TICK-938 — Retrieval Template yang Layak Render

**Status:** Selesai di commit `00cf500` — review dan tes retrieval lulus; integrasi eksekusi di TICK-937.  
**Prioritas:** High  
**Domain:** Rust AI Memory / SQLite  
**Tanggal dibuat:** 2026-11-25  
**Dependency:** TICK-933, TICK-935

## Tujuan

Memilih template yang benar-benar kompatibel dengan step dan dataset saat ini, secara fail-closed. Template yang tidak dapat dipastikan cocok tidak dipakai.

## Ruang Lingkup

- Fungsi baru `retrieve_step_template(...)` di `src-tauri/src/ai/memory/`.
- Filter SQL, bukan pemeriksaan record satu per satu:
  - `step_type` sama;
  - `status = 'active'`;
  - `problem_type` cocok;
  - `feature_version` cocok;
  - capability yang dibutuhkan tersedia;
  - ada record evaluasi `verified` untuk template tersebut.
- Urutan deterministik: skor evaluasi menurun, lalu `template_version` menurun, lalu `id`.
- Kembalikan `None` jika tidak ada kandidat lengkap.
- Alasan `no_match` dan `incompatible` dibedakan agar tercatat di provenance.
- Tes: template tanpa evaluasi tidak terpilih; capability kurang tidak terpilih; urutan stabil.

## Di Luar Ruang Lingkup

- Embedding, cosine similarity, atau reranking.
- Memakai `trigger_condition` teks bebas sebagai penentu kompatibilitas.
- LODO di jalur produksi. Benchmark memakai database terpisah per rotasi (TICK-940).
- Perubahan `procedural_memory` lama.

## Acceptance Criteria

1. Template dengan tipe step berbeda tidak pernah terpilih.
2. Template tanpa evaluasi `verified` tidak terpilih.
3. Kekurangan capability menghasilkan `incompatible`, bukan pemakaian paksa.
4. Hasil sama untuk input sama; tidak ada pemilihan acak.
5. Query memakai index yang ditambahkan TICK-933.
6. Dataset uji benchmark tidak dapat masuk hasil karena database rotasi terpisah.

## Catatan Teknis

- Jangan memakai `avg_improvement` sintetis sebagai skor ranking.
- Bootstrap library lama (`inject_validated_library_steps`) tetap berjalan sampai TICK-937 stabil; jangan hapus pada ticket ini.
- Konteks: DEC-045, DEC-048.
