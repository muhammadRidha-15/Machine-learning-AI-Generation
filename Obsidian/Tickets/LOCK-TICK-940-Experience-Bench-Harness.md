# [LOCK] TICK-940 — Harness `experience_bench` Headless

> 🔒 **LOCKED (2026-12-11):** Jangan dikerjakan dulu. Fokus menyelesaikan seluruh fitur aplikasi terlebih dahulu; buka kunci (`rename` hapus prefix `LOCK-`) setelah fitur app selesai agar pembuatan harness eksperimen tidak perlu bongkar-pasang berulang.

**Status:** 🔒 LOCKED (ditunda sampai fitur app selesai) — belum ada kode  
**Prioritas:** High  
**Domain:** Rust Binary / Python Trainer  
**Tanggal dibuat:** 2026-11-25  
**Dependency:** TICK-937, TICK-938, TICK-939, TICK-942, TICK-952

## Tujuan

Mengukur token dan kualitas dua kondisi (`ai_only` vs `memory_fallback`) secara reproducible tanpa UI, memakai service aplikasi yang sama sesuai protokol final Proposal Bab III ([[Decisions/00-Decision-Log|DEC-050]]).

> **Revisi (2026-12-13, sinkron Proposal Bab III v6 & batas tahap berkode):** Protokol benchmark diselaraskan dengan Proposal Bab III v6 (`DEC-050`): **100 dataset klasifikasi terbuka** (tabular numerik/kategorikal dan/atau teks bebas + TF-IDF berbatas) dengan rotasi LODO, **3 algoritma tetap** (*Random Forest*, *Gradient Boosting*, *SVC*) dalam **1 tahap prapemrosesan bersama + 1 tahap pelatihan bersama** (`try/except`) = **200 eksekusi pipeline / 600 pelatihan model** (**100 pasangan token**, **300 pasangan kualitas**). Zona **tahap berkode** yang berinteraksi dengan memori pengalaman mencakup `initial_preprocessing`, `split_data`, `feature_preprocessing`, dan `model_training`; tahap **`evaluation` (4 metrik uji resmi)** berjalan **deterministik di harness `evaluate` (0 token AI di kedua arm)** dan **tanpa langkah visualisasi/plot (`plot_*`)**. Total token $T$ mencakup perencanaan pipeline, pembuatan kode awal, perbaikan ulang AST (maks 5×), pemeriksaan parameter AI; penjelasan pipeline tidak dihitung karena hanya berjalan pada pemakaian desktop dan tidak dijalankan harness otomatis; analisis utama memakai median, IQR, dan **uji Wilcoxon signed-rank berpasangan dua sisi**.
>
> **Catatan `DEC-051` (2026-12-11):** Mode benchmark WAJIB memakai **katalog beku (`CatalogMode::FrozenBenchmark`)** dari [[Tickets/TICK-953-Dynamic-Step-Catalog-Orchestration]] (tidak mempromosikan step baru ke katalog global) dan berjalan headless tanpa grafik inline preprocessing ([[Tickets/TICK-954-Inline-Preprocessing-Diagnostic-Plots]]).

## Ruang Lingkup

- Binary baru `src-tauri/src/bin/experience_bench.rs`.
- Subcommand:
  - `seed` — evaluasi awal katalog templat klasifikasi tanpa LLM yang dibekukan sebelum eksperimen utama;
  - `generate` — membentuk kode untuk 4 **tahap berkode** (`initial_preprocessing`, `split_data`, `feature_preprocessing`, `model_training`) per kondisi (`ai_only` vs `memory_fallback`) per dataset memakai model **`DeepSeek V4.1 Flash`** dengan versi *prompt* dan rencana pipeline bersama yang identik, menerapkan validasi AST identik + bounded retry maks 5× ([[Tickets/TICK-952-AST-Validation-Bounded-Retry]]), dengan *cache* terpisah antarrotasi dan antarkondisi;
  - `evaluate` — menjalankan tahap prapemrosesan dan pelatihan bersama 3 algoritma tetap lalu menghitung **4 metrik uji resmi secara deterministik pada 20% data uji tanpa panggilan LLM (0 token AI di kedua arm, tanpa langkah `plot_*`)**;
  - `report` — mengekspor CSV/Markdown untuk Bab 4 (utama: selisih $\Delta T = T_A - T_M$ & persentase penghematan $P$ total token per dataset dengan median, IQR, dan uji **Wilcoxon signed-rank berpasangan dua sisi**; sekunder: ringkasan deskriptif $\Delta_m = S_{m,M} - S_{m,A}$ pada 4 metrik uji resmi per pasangan dataset–algoritma).
- Manifest **100 dataset klasifikasi terbuka** (tabular numerik/kategorikal dan/atau kolom teks bebas; tidak ada dataset regresi/clustering/anomaly), dengan `dataset_fp` stabil.
- **LODO terisolasi:** satu database memori dan direktori *cache* terpisah antarrotasi dan antarkondisi; dataset uji sasaran tidak pernah ada di database memori rotasi tersebut. Penulisan hasil evaluasi ke memori pengalaman **dibekukan selama rotasi LODO**.
- **Seed pass beku:** evaluasi awal katalog templat klasifikasi tanpa LLM dijalankan dan dibekukan sebelum eksperimen utama.
- **Zona tahap berkode & pelatihan bersama:** 4 tahap berkode (`initial_preprocessing`, `split_data` 80:20 terstratifikasi *seed* `42`, `feature_preprocessing` imputasi/one-hot encoding/scaling/+TF-IDF teks berbatas *fit* hanya pada 80% data latih, dan `model_training` yang melatih sekaligus **3 algoritma klasifikasi** — *Random Forest*, *Gradient Boosting*, *SVC* — dengan **hiperparameter tetap** dan isolasi error per algoritma `try/except`). Tahap `evaluation` (4 metrik uji) dan penyajian metrik berada **di luar zona berkode** (deterministik, 0 token AI, tanpa `plot_*`).
- **Skala eksperimen utama:** 100 dataset × 2 kondisi = **200 eksekusi pipeline** dan 200 × 3 algoritma = **600 pelatihan model**, menghasilkan **100 pasangan token per dataset** dan **300 pasangan kualitas dataset–algoritma**.
- **Model AI & pengaturan bersama:** model eksperimen **`DeepSeek V4.1 Flash`**; versi *prompt* dan rencana pipeline bersama identik di kedua kondisi. Sesuai Proposal Bab III v6 (Subbab 3.5.1), panggilan **perencanaan pipeline** tetap masuk pengujian dan dicatat ke total token $T$.
- **Validasi AST & bounded retry:** aturan validasi AST identik pada jalur templat maupun AI; bila kode AI ditolak AST, jalankan perbaikan ulang maksimal 5× membawa catatan pelanggaran AST ([[Tickets/TICK-952-AST-Validation-Bounded-Retry]]).
- **Akuntansi total token $T$:** mencakup seluruh token panggilan perencanaan pipeline + pembuatan kode awal + seluruh perbaikan ulang AST (maks 5×) + langkah gagal + pemeriksaan parameter berbantuan AI (tanpa menghitung dua kali, memakai catatan TICK-939). Penjelasan pipeline, wawancara objektif, dan visualisasi metrik berjalan pada pemakaian desktop sehingga tidak dijalankan harness dan tidak masuk $T$. Cache hit tidak menimbulkan biaya panggilan baru. Token tidak terukur dicatat `NULL` / tidak lengkap, bukan nol.
- **Metrik kualitas & penanganan kegagalan:** 4 metrik uji resmi (*Accuracy*, *F1 makro*, *F1 berbobot*, *recall makro*) per pasangan dataset–algoritma dilaporkan secara **deskriptif** tanpa ambang klaim kesetaraan/noninferioritas; skor algoritma/langkah yang gagal **tidak diganti nol** (`NULL`/gagal).
- Cache generasi dengan key `sha256(dataset_fp + arm + step_type + model_id + prompt_hash + template_version + seed)` yang terpisah antarrotasi dan antarkondisi.
- Output mentah JSONL/CSV di `experiments/`; ringkasan di `report`.

## Di Luar Ruang Lingkup

- UI aplikasi dan tombol benchmark.
- Perubahan algoritma trainer, hiperparameter, atau metrik di luar kontrak DEC-050.
- Uji klaim kesetaraan/noninferioritas atau analisis statistik lanjutan di luar ringkasan laporan.
- Penulisan naskah.

## Acceptance Criteria

1. `seed` menyelesaikan evaluasi awal katalog templat klasifikasi tanpa panggilan LLM dan membekukannya sebelum eksperimen utama.
2. `generate` memakai model `DeepSeek V4.1 Flash`, versi *prompt* dan rencana pipeline bersama yang identik pada kedua kondisi (`ai_only` dan `memory_fallback`), menerapkan validasi AST identik serta bounded retry hingga 5× dengan catatan pelanggaran AST ([[Tickets/TICK-952-AST-Validation-Bounded-Retry]]), dan memakai *cache* pada run ulang.
3. `evaluate` tidak memanggil LLM (0 token AI), menjalankan tahap prapemrosesan (80:20 terstratifikasi, *seed* `42`, *fit* hanya pada 80% data latih, + TF-IDF teks berbatas bila ada) dan pelatihan bersama untuk **3 algoritma tetap** (*Random Forest*, *Gradient Boosting*, *SVC*) berhiperparameter identik dengan isolasi error `try/except`, lalu menghitung **4 metrik uji resmi secara deterministik tanpa `plot_*`**, mencakup rancangan **200 eksekusi pipeline / 600 pelatihan model** (**100 pasangan token**, **300 pasangan kualitas**).
4. Rotasi LODO tidak pernah memuat dataset uji sasaran pada database memori-nya; penyimpanan memori dan *cache* terpisah antarrotasi dan antarkondisi, dan penulisan evaluasi ke memori dibekukan selama rotasi LODO.
5. `report` menghitung selisih token ($\Delta T = T_A - T_M$) dan persentase penghematan ($P$) per dataset (median, IQR, dan **uji Wilcoxon signed-rank berpasangan dua sisi**) serta ringkasan deskriptif selisih $\Delta_m = S_{m,M} - S_{m,A}$ pada 4 metrik uji resmi (*Accuracy*, *F1 makro*, *F1 berbobot*, *recall makro*) per pasangan dataset–algoritma ($n = 300$) tanpa ambang kesetaraan/noninferioritas; skor gagal tidak diganti nol.
6. Menjalankan ulang dengan *cache* dan *seed* yang sama menghasilkan angka evaluasi yang sama.
7. Token yang dilaporkan berasal dari respons provider (bukan estimasi karakter) dan menghitung seluruh panggilan perencanaan pipeline, pembuatan kode awal, perbaikan ulang AST (hingga 5×), langkah gagal, serta pemeriksaan parameter AI ke dalam total token $T$ tanpa penghitungan ganda; penjelasan pipeline tidak dijalankan pada harness sehingga tidak masuk $T$; pemakaian yang tidak diketahui dilaporkan sebagai tidak lengkap (`NULL`), bukan nol.

## Catatan Teknis

- Jangan menulis ulang retrieval atau trainer di harness; panggil fungsi nyata.
- Dataset uji tidak boleh bocor lewat memori atau *cache* bersama; pisahkan database memori dan direktori *cache* antarrotasi dan antarkondisi.
- Konteks: DEC-042, DEC-047, DEC-048, DEC-049, DEC-050, [[Tickets/TICK-952-AST-Validation-Bounded-Retry]].
