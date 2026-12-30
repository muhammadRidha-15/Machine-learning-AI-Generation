# BAB III — Metodologi Penelitian

> **Penyelarasan Protokol Final (2026-12-13 — [[Decisions/00-Decision-Log|DEC-050]] & Proposal Bab III v6):** Outline ini diselaraskan dengan Proposal Bab III v6: 100 dataset klasifikasi terbuka (termasuk teks + TF-IDF berbatas), 4 tahap berkode (`initial_preprocessing`, `split_data`, `feature_preprocessing`, `model_training` bersama 3 algoritma tetap RF/GB/SVC = 200 pipeline / 600 model / 300 pasangan kualitas), evaluasi 4 metrik uji deterministik di luar zona berkode (0 token AI, tanpa `plot_*`), total token $T$ mencakup perencanaan + kode + retry AST + pemeriksaan parameter AI tanpa penjelasan pipeline (hanya jalur desktop), serta uji Wilcoxon signed-rank berpasangan dua sisi. Acuan tunggal parameter benchmark ada pada [[Decisions/00-Decision-Log|DEC-050]] dan [[Tickets/LOCK-TICK-940-Experience-Bench-Harness]].

## 3.1 Rancangan Penelitian

### 3.1.1 Pendekatan, Desain Eksperimen Berpasangan, dan Unit Analisis
- Pendekatan penelitian dan tujuan eksperimen.
- Desain berpasangan: setiap dataset diuji pada kedua kondisi (`ai_only` dan `memory_fallback`).
- Unit analisis: dataset untuk efisiensi token ($n = 100$ pasangan) dan pasangan dataset–algoritma untuk ringkasan deskriptif kualitas model ($n = 500$ pasangan).

## 3.2 Metode Pengembangan Sistem

### 3.2.1 Analisis Kebutuhan dan Perancangan
- Definisi kebutuhan sistem dan perancangan perangkat lunak.

### 3.2.2 Implementasi dan Pengujian
- Implementasi dan pengujian unit.
- **Tabel:** Skenario uji fungsional, tindakan, dan keluaran yang diharapkan, termasuk penggunaan templat dan peralihan ke AI. Pisahkan dari eksperimen token dan kualitas model.
- Cakupan operasi dan pemeliharaan cukup satu paragraf penutup.

## 3.3 Perancangan MLFlow Studio

### 3.3.1 Arsitektur Sistem dan Alur Pipeline
- **Gambar:** Diagram blok arsitektur MLFlow Studio. Tampilkan antarmuka desktop, pengelola eksekusi, proses Python, penyimpanan lokal, dan layanan AI.
- Jelaskan alur pipeline dan titik kendali pengguna pada gambar yang sama. Tangkapan layar implementasi ditempatkan di Bab IV.

### 3.3.2 Memori Pengalaman, Pemilihan Templat, dan Validasi AST
- Penyimpanan pengalaman, kriteria kelayakan templat, aturan validasi AST yang identik pada jalur templat maupun AI, kondisi peralihan ke AI, serta mekanisme perbaikan ulang terbatas (*bounded retry*) maksimal 5× membawa catatan pelanggaran AST ([[Tickets/TICK-952-AST-Validation-Bounded-Retry]]).

### 3.3.3 Kondisi Pembanding dan Pengaturan yang Disamakan
- **Tabel:** AI saja (`ai_only`) dan templat dengan AI cadangan (`memory_fallback`). Bedakan sumber kode per langkah.
- Nyatakan pengaturan bersama: rencana pipeline bersama, model AI **`DeepSeek V4.1 Flash`**, versi *prompt*, prapemrosesan bersama, dan 5 algoritma klasifikasi dengan hiperparameter tetap.

## 3.4 Dataset dan Pembagian Data

### 3.4.1 Sumber, Kriteria Pemilihan, dan Komposisi Dataset
- Sumber, versi, dan kriteria pemilihan dataset.
- **Tabel:** Ringkasan 100 dataset klasifikasi tabular (5 bidang × 20 dataset). Daftar lengkap, sumber, target, dan karakteristik dataset di lampiran.

### 3.4.2 Pembagian Data Latih dan Uji serta Prapemrosesan Bersama
- Pembagian 80:20, *seed* `42`, dengan stratifikasi yang sama untuk kedua kondisi.
- 1 tahap prapemrosesan bersama (imputasi, *encoding dense*, *scaling*) yang di-*fit* hanya pada 80% data latih sebelum ditransformasikan ke 20% data uji.

## 3.5 Prosedur Eksperimen

- **Gambar:** Diagram alir eksperimen, dari penyiapan katalog & pembekuan evaluasi awal templat, rotasi LODO dengan isolasi memori & *cache*, dua kondisi pembanding dengan validasi AST + perbaikan ulang maks 5×, 1 tahap prapemrosesan bersama + 1 tahap pelatihan bersama 5 algoritma tetap (`try/except`), hingga evaluasi pada 20% data uji.

### 3.5.1 Penyiapan Katalog dan Rotasi *Leave-One-Dataset-Out*
- Penyiapan katalog templat klasifikasi dan evaluasi awal templat yang dibekukan sebelum eksperimen utama.
- Keluarkan dataset sasaran dari sumber pengalaman; pisahkan penyimpanan memori dan *cache* antarrotasi dan antarkondisi.

### 3.5.2 Pembentukan Kode, Validasi AST, dan Perbaikan Ulang Terbatas
- Pembentukan langkah pipeline pada kedua kondisi (`ai_only` dan `memory_fallback`) di atas rencana pipeline dan versi *prompt* yang sama.
- Aturan validasi AST identik pada jalur templat dan AI; kode AI yang ditolak AST diperbaiki ulang maksimal 5× dengan membawa catatan pelanggaran AST.
- Pencatatan penggunaan templat, peralihan ke AI, percobaan perbaikan ulang, dan kegagalan langkah.

### 3.5.3 Eksekusi Prapemrosesan dan Pelatihan Bersama 5 Algoritma
- 1 tahap prapemrosesan bersama diikuti 1 tahap pelatihan bersama untuk 5 algoritma tetap (*Random Forest*, *Gradient Boosting*, *SVC*, *KNN*, *Gaussian Naive Bayes*) dengan hiperparameter tetap dan isolasi error per algoritma (`try/except`).
- Total rancangan: 200 eksekusi pipeline / 1.000 pelatihan model.

### 3.5.4 Evaluasi Akhir pada Data Uji dan Pencatatan Hasil
- Evaluasi model terlatih pada 20% data uji menghasilkan 100 pasangan token per dataset dan 500 pasangan kualitas dataset–algoritma.
- Pencatatan seluruh token (panggilan awal + perbaikan ulang + langkah gagal) dan pelaporan terpisah untuk algoritma/langkah gagal tanpa mengganti skor dengan nol.

## 3.6 Metrik dan Rencana Analisis

### 3.6.1 Metrik Konsumsi Token dan Kualitas Model
- Total token $T$ (input + output dari respons provider) mencakup panggilan awal, seluruh perbaikan ulang AST (maks 5×), dan langkah gagal; perencanaan bersama tidak dihitung.
- **Tabel:** Hasil utama berupa selisih ($S = T_A - T_M$) dan persentase penghematan ($P$) total token per dataset; hasil sekunder berupa 4 metrik uji resmi klasifikasi (*Accuracy*, *F1 makro*, *F1 berbobot*, *recall makro*) per pasangan dataset–algoritma.

### 3.6.2 Analisis dan Penanganan Kegagalan
- Bandingkan total token secara berpasangan per dataset ($n = 100$) menggunakan selisih $S$ dan persentase penghematan $P$ yang dirangkum dengan median dan IQR.
- Ringkas selisih kualitas ($\Delta_m = S_{m,M} - S_{m,A}$) pada 4 metrik uji secara **deskriptif** per pasangan dataset–algoritma ($n = 500$) tanpa ambang klaim kesetaraan maupun noninferioritas.
- Aturan penanganan kegagalan: skor gagal tidak diganti nol; catat dan laporkan pasangan tidak lengkap, langkah gagal, serta pemakaian token yang tidak dilaporkan provider (`NULL`).

### 3.6.3 Keterulangan dan Batasan Penelitian
- Lingkungan eksperimen: spesifikasi perangkat, versi Python dan *library*, serta model AI **`DeepSeek V4.1 Flash`**.
- Catat versi dataset, model, *prompt*, templat, hiperparameter tetap, *seed* `42`, serta status *cache*.
- Batasan dan ancaman validitas: satu model AI, dataset klasifikasi tabular dengan 5 algoritma tetap, dan keterbatasan generalisasi.

> Skor aktual, penghematan token, dan hasil analisis kualitas ditempatkan di Bab IV.
