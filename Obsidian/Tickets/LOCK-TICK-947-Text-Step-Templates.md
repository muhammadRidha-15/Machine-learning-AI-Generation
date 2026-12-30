# [LOCK] TICK-947 — Template Experience untuk Step Teks

> 🔒 **LOCKED (2026-12-11):** Jangan dikerjakan dulu. Katalog ini khusus database benchmark headless (bukan database aplikasi desktop); buka kunci (`rename` hapus prefix `LOCK-`) bersamaan dengan [[LOCK-TICK-940-Experience-Bench-Harness]] dan [[LOCK-TICK-942-Initial-Template-Catalog]] setelah fitur app selesai.

**Status:** 🔒 LOCKED (ditunda sampai fitur app selesai) — belum ada kode  
**Prioritas:** Medium  
**Domain:** Template Library / Experience Memory  
**Tanggal dibuat:** 2026-12-03  
**Dependency:** TICK-936, TICK-942, TICK-944, TICK-945

> **Catatan `DEC-051` (2026-12-11, diselaraskan 2026-12-13):** Gunakan slug kanonik `step_catalog` (`text_cleaning`, `text_vectorization`, `training`) sesuai [[Tickets/TICK-953-Dynamic-Step-Catalog-Orchestration]]; katalog benchmark tetap beku (*frozen*), hanya mencakup **tahap berkode** (tanpa template `evaluation`—karena evaluasi 4 metrik berjalan deterministik di harness `evaluate`—dan tanpa plotting inline/`plot_*`, `TICK-954`). Template `training` selaras dengan pelatihan bersama 3 algoritma tetap (*Random Forest*, *Gradient Boosting*, *SVC*, `try/except`) pada [[LOCK-TICK-940-Experience-Bench-Harness]].

## Tujuan

Menyediakan template deterministik untuk `text_cleaning`, `text_vectorization`, dan training klasifikasi teks, sehingga langkah teks dapat dirender tanpa LLM saat katalog dan evaluasi sudah aktif.

## Ruang Lingkup

- Tambah template teks ke katalog TICK-942; katalog tetap hanya di-seed ke database benchmark, bukan database desktop pengguna.
- Template minimal:
  - `text_cleaning` versi 1 dengan parameter TICK-945.
  - `text_vectorization` versi 1: TF-IDF, `fit` train-only, `max_features` berbatas.
  - `training` klasifikasi teks versi 1: fitur hasil vektorisasi dan model linear yang sesuai.
- Setiap template memuat `step_type`, `params_schema`, `code_template`, `capabilities`, dan `fingerprint`.
- Capability yang dipakai: `text_cleaning`, `tfidf`, `text_classification`.
- Render deterministik lalu `/validate`; tidak boleh memakai import terlarang.
- Retrieval hanya boleh mencocokkan template teks jika profil memiliki `text_cols` dan masalahnya klasifikasi teks.
- Seed hanya melalui fungsi repository benchmark (TICK-940), bukan INSERT ad-hoc.
- Test: render dua kali identik; validasi AST; parameter salah ditolak; template teks tidak muncul untuk profil tanpa teks.

## Di Luar Ruang Lingkup

- Menjalankan benchmark atau menulis `experience_evaluations` (TICK-939/TICK-940).
- Mengaktifkan katalog di database desktop baru.
- Template untuk embedding, BERT, atau analisis sentimen berbasis model bahasa.
- Mengubah SQL retrieval di luar gate teks.

## Acceptance Criteria

1. Tiga template teks tersedia di katalog benchmark sebagai versi 1 berstatus `active`.
2. Semua template lolos render dan `/validate`, tanpa import terlarang.
3. Render dua kali menghasilkan kode identik.
4. Template vektorisasi memuat `fit` train-only dan `max_features` berbatas.
5. Katalog tidak di-seed ke database desktop baru.
6. Profil tanpa `text_cols` tidak pernah cocok dengan template teks.
7. Tes render, validasi, dan retrieval lulus.

## Catatan Teknis

- Ikuti pola TICK-942; jangan menambah INSERT ad-hoc.
- Tanpa TICK-939, template belum bisa berstatus `verified`; tiket ini menyiapkan katalog, bukan mengaktifkan jalur produksi.
- Titik: `src-tauri/src/ai/memory/template_retrieval.rs`, `src-tauri/src/db/memory/templates.rs`, katalog benchmark TICK-942.
