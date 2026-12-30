# [LOCK] TICK-942 — Katalog Template Awal

> 🔒 **LOCKED (2026-12-11):** Jangan dikerjakan dulu. Katalog ini khusus *seed pass* benchmark headless (bukan template bawaan aplikasi desktop); buka kunci (`rename` hapus prefix `LOCK-`) bersamaan dengan [[LOCK-TICK-940-Experience-Bench-Harness]] setelah fitur app selesai.

**Status:** 🔒 LOCKED (ditunda sampai fitur app selesai) — belum ada kode  
**Prioritas:** High  
**Domain:** Template Library / Python  
**Tanggal dibuat:** 2026-11-25  
**Dependency:** TICK-936

## Tujuan

Menyediakan pustaka template khusus seed pass benchmark: 10 template klasifikasi, semuanya dapat dirender dan divalidasi tanpa AI. Katalog bukan template bawaan aplikasi desktop.

> **Revisi (2026-12-05, DEC-049):** hanya klasifikasi; 8 template regresi tidak dibuat.
>
> **Sinkronisasi (2026-12-13, Proposal Bab III v6 & batas tahap berkode):** Katalog benchmark **hanya mencakup 4 zona tahap berkode** (`initial_preprocessing`, `split_data`, `feature_preprocessing`, dan `model_training` bersama 3 algoritma tetap: *Random Forest*, *Gradient Boosting*, *SVC* dengan `try/except`). Tahap **`evaluation`** (4 metrik uji resmi) dijalankan deterministik oleh harness `evaluate` (0 token AI di kedua arm) sehingga **tidak dibuatkan template benchmark**; langkah visualisasi metrik (`plot_*`) juga tidak masuk katalog karena benchmark berjalan headless tanpa grafik. (Untuk aplikasi desktop interaktif, template deterministik `evaluation` dan `plot_*` tetap didukung secara terpisah melalui jalur runtime.)

## Ruang Lingkup

- 10 template, masing-masing dengan:
  - `step_type`;
  - schema parameter bertipe;
  - kode template dengan placeholder;
  - capability yang dibutuhkan;
  - fingerprint.
- Setiap template masuk sebagai versi 1 berstatus `active` setelah lolos render dan validasi.
- Cakupan hanya mencakup **tahap berkode** klasifikasi sesuai [[LOCK-TICK-940-Experience-Bench-Harness]] & Proposal Bab III v6: pembersihan awal (`initial_preprocessing` / `drop_columns`), pemisahan data (`split_data` 80:20 terstratifikasi *seed* `42`), prapemrosesan fitur (`imputation`, `encoding`, `scaling`, *fit* hanya pada data latih), dan pelatihan bersama (`training` untuk 3 algoritma tetap: *Random Forest*, *Gradient Boosting*, *SVC* dengan hiperparameter tetap & `try/except`). Tahap `evaluation` (hitung 4 metrik uji) dijalankan deterministik oleh harness `evaluate` (0 token AI) dan langkah `plot_*` tidak disertakan.
- Seed hanya ke database benchmark lewat fungsi repository, bukan INSERT ad-hoc. Harness serta isolasi database benchmark tetap tanggung jawab [[TICK-940-Experience-Bench-Harness]].
- Semua template deterministik: parameter sama menghasilkan kode sama.

## Di Luar Ruang Lingkup

- Mencari template terbaik atau menyetel hyperparameter.
- Template untuk clustering.
- Template `evaluation` benchmark (perhitungan 4 metrik uji deterministik di harness `evaluate`, 0 token AI di kedua arm) dan template visualisasi/plot (`plot_*`, benchmark headless tanpa grafik).
- Template seluruh pipeline dalam satu baris.
- Evaluasi kualitas (dilakukan TICK-940).

## Acceptance Criteria

1. Tepat 10 template klasifikasi tersedia; tidak ada template regresi.
2. Semua template lolos render dan `/validate`.
3. Tidak ada template yang membutuhkan import terlarang.
4. Semua parameter template mengikuti kontrak TICK-934.
5. Template dapat di-seed ulang tanpa membuat duplikat versi.
6. Kode hasil render identik pada dua kali render.
7. Membuka aplikasi desktop dengan database pengguna baru tidak mengimpor katalog benchmark.

## Catatan Teknis

- Jangan memakai LLM untuk menghasilkan katalog; tulis sebagai aset yang ditinjau.
- Pilihan algoritma dan preprocessing dibekukan sebelum eksperimen; perubahan setelah seed pass membuat versi baru.
- Konteks: DEC-045, DEC-048.
