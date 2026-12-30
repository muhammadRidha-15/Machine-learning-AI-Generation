# Panduan Penulisan Bab 3: Metodologi Penelitian MLFlow Studio

> Gunakan catatan ini sebagai kerangka menulis, bukan naskah siap salin. Angka dan tahapan di bawah adalah **rancangan eksperimen** menurut keputusan proyek dan tiket, bukan hasil pengujian. Cocokkan penomoran subbab dengan pedoman kampus dan istilahnya dengan Bab 1.
>
> **Penyelarasan Protokol Final (2026-12-13 — [[Decisions/00-Decision-Log|DEC-050]] & Proposal Bab III v6):** Panduan ini diselaraskan dengan Proposal Bab III v6: 100 dataset klasifikasi terbuka (numerik/kategorikal/teks + TF-IDF berbatas), 4 tahap berkode (`initial_preprocessing`, `split_data`, `feature_preprocessing`, `model_training` bersama **3 algoritma tetap RF/GB/SVC** = 200 pipeline / 600 model / **300 pasangan kualitas**), evaluasi 4 metrik uji deterministik di luar zona berkode (0 token AI, tanpa `plot_*`), total token $T$ mencakup perencanaan + kode awal + retry AST + pemeriksaan parameter AI tanpa penjelasan pipeline (hanya jalur desktop), dan analisis utama memakai median, IQR, serta **uji Wilcoxon signed-rank berpasangan dua sisi**. Acuan tunggal parameter eksperimen ada pada [[Decisions/00-Decision-Log|DEC-050]] dan [[Tickets/LOCK-TICK-940-Experience-Bench-Harness]].

## 3.1 Rancangan penelitian

- **Paragraf 1:** Ambil rumusan masalah dan tujuan dari Bab 1. Nyatakan bahwa eksperimen membandingkan dua cara membentuk langkah pipeline ML klasifikasi tabular: generasi penuh oleh AI (`ai_only`) dan penggunaan ulang templat dari pengalaman sebelumnya dengan bantuan AI bila diperlukan (`memory_fallback`).
- **Paragraf 2:** Jelaskan rancangan berpasangan. Setiap dataset diuji pada kedua kondisi. Untuk efisiensi token, unit analisis adalah **dataset** ($n = 100$ pasangan); untuk ringkasan deskriptif kualitas model, unit pencatatan adalah **pasangan dataset–algoritma** ($n = 500$ pasangan dari 100 dataset × 5 algoritma tetap).
- Jelaskan metrik dan rencana analisis langsung di Subbab 3.6.

## 3.2 Data dan ruang lingkup

- **Paragraf 1:** Sebutkan **100 dataset klasifikasi tabular** yang terbagi ke dalam **5 bidang × 20 dataset** sesuai [[Decisions/00-Decision-Log|DEC-050]]. Isi sumber, versi, kriteria inklusi/eksklusi, serta alasan pemilihan dataset dari daftar yang benar-benar disiapkan. Jangan menulis sumber atau jumlah data aktual di luar manifest yang diverifikasi.
- **Paragraf 2:** Jelaskan pembagian **80% data latih dan 20% data uji** dengan **stratifikasi** dan *seed* **`42`** yang identik untuk kedua kondisi pada dataset yang sama. Jelaskan bahwa **1 tahap prapemrosesan bersama** (imputasi, *encoding dense*, dan *scaling*) hanya di-*fit* pada 80% data latih sebelum diterapkan ke 20% data uji agar tidak terjadi *data leakage*.
- **Bahan tabel:** ID dataset, bidang, sumber/versi, target, jumlah baris, jumlah fitur, jumlah kelas, serta alasan pengecualian jika ada. Daftar penuh bisa ditempatkan di lampiran.

## 3.3 Sistem dan perlakuan yang dibandingkan

**Paragraf 1:** Kenalkan MLFlow Studio secukupnya: sistem menerima dataset, merencanakan pipeline, membentuk kode tiap langkah, memvalidasi kode dengan AST, lalu melatih dan mengevaluasi model. Soroti bahwa perlakuan penelitian ada pada **cara membentuk kode langkah**, bukan pada pengujian tampilan desktop.

**Paragraf 2–3:** Uraikan tiap perlakuan berdasarkan tabel ini.

| Bagian | Arm A: `ai_only` | Arm C: `memory_fallback` |
| --- | --- | --- |
| Sumber kode per langkah | AI menghasilkan kode tanpa templat dan tanpa pengalaman lintas sesi | Sistem mencari templat yang kompatibel. Bila templat tidak layak, AI menghasilkan kode hanya untuk langkah itu |
| Aturan bersama | Rencana pipeline bersama, versi *prompt*, model **`DeepSeek V4.1 Flash`**, pembagian 80:20 terstratifikasi (*seed* `42`), prapemrosesan bersama, 5 algoritma berhiperparameter tetap, dan 4 metrik uji resmi | Sama |
| Validasi AST & perbaikan ulang | Aturan validasi AST identik; bila kode AI ditolak AST, perbaikan ulang maksimal 5× membawa catatan pelanggaran AST ([[Tickets/TICK-952-AST-Validation-Bounded-Retry]]) | Aturan validasi AST identik pada jalur templat maupun AI; fallback AI mengikuti mekanisme perbaikan ulang maksimal 5× yang sama |

**Setelah tabel:** Jelaskan apa saja yang disamakan dan dibekukan sebelum eksperimen: model AI **`DeepSeek V4.1 Flash`** (menggantikan `GPT-5.6 Terra`), versi *prompt*, rencana pipeline bersama, hiperparameter 5 algoritma tetap, dan evaluasi awal katalog templat. Desain ini membandingkan dua pendekatan secara keseluruhan; desain ini tidak mengisolasi efek *retrieval* dari efek ketersediaan templat.

## 3.4 Prosedur eksperimen

Gunakan urutan berikut sebagai bahan diagram alir atau paragraf prosedur (mengacu pada [[Decisions/00-Decision-Log|DEC-050]] dan [[Tickets/TICK-940-Experience-Bench-Harness|TICK-940]]):

1. **Siapkan dan bekukan evaluasi awal katalog templat.** Katalog templat klasifikasi dievaluasi pada tahap awal (*seed pass*) tanpa LLM dan hasilnya **dibekukan sebelum eksperimen utama** dimulai.
2. **Pisahkan pengalaman per rotasi LODO dan antarkondisi.** Pada *leave-one-dataset-out* (LODO), saat dataset X menjadi dataset sasaran, memori hanya boleh memakai pengalaman dari 99 dataset lain yang kompatibel. Pisahkan penyimpanan memori dan *cache* secara ketat **antarrotasi dan antarkondisi**. LODO mencegah kebocoran pengalaman antardataset; split 80:20 terstratifikasi menjaga data uji di dalam tiap dataset.
3. **Bentuk kode pipeline pada dua kondisi dengan validasi AST & bounded retry.** Untuk setiap dataset pada kondisi `ai_only` dan `memory_fallback` (total rancangan **200 eksekusi pipeline**), jalankan pembentukan langkah di atas rencana pipeline dan versi *prompt* yang sama pada **`DeepSeek V4.1 Flash`**. Aturan validasi AST identik untuk templat dan AI; kode AI yang ditolak AST diperbaiki ulang maksimal 5× membawa catatan pelanggaran AST ([[Tickets/TICK-952-AST-Validation-Bounded-Retry]]). Catat seluruh token dari panggilan awal, perbaikan ulang, dan langkah gagal.
4. **Jalankan 1 tahap prapemrosesan bersama dan 1 tahap pelatihan bersama 5 algoritma.** Di atas 1 tahap prapemrosesan bersama (imputasi, *encoding dense*, *scaling* di-*fit* hanya pada 80% data latih, *seed* `42`, stratifikasi), latih sekaligus **5 algoritma klasifikasi** (*Random Forest*, *Gradient Boosting*, *SVC*, *KNN*, *Gaussian Naive Bayes*) dengan **hiperparameter tetap** dan isolasi error per algoritma (`try/except`). Total rancangan adalah **1.000 pelatihan model** (200 pipeline × 5 algoritma).
5. **Evaluasi pada data uji dan susun rekap.** Evaluasi setiap model terlatih pada 20% data uji menghasilkan **100 pasangan token per dataset** dan **500 pasangan kualitas dataset–algoritma**. Skor algoritma/langkah gagal tidak diganti nol. Menurut [[Tickets/TICK-940-Experience-Bench-Harness|TICK-940]], benchmark berjalan tanpa UI dan mengekspor hasil mentah serta ringkasan untuk pelaporan Bab 4.

## 3.6 Metrik dan Rencana Analisis

### 3.6.1 Metrik konsumsi token dan kualitas model

| Ukuran | Definisi yang perlu ditulis | Sumber proyek |
| --- | --- | --- |
| Total token ($T$) | Token input + output dari respons provider (`DeepSeek V4.1 Flash`). Mencakup **panggilan awal + seluruh perbaikan ulang AST (maks 5×) + langkah gagal** (serta pemeriksaan yang benar-benar dipanggil, tanpa menghitung dua kali). Perencanaan pipeline bersama tidak dihitung karena dipakai bersama. | [[Decisions/00-Decision-Log|DEC-050]], [[Tickets/TICK-939-Experience-Evaluation-Records|TICK-939]], [[Tickets/TICK-940-Experience-Bench-Harness|TICK-940]], [[Tickets/TICK-952-AST-Validation-Bounded-Retry|TICK-952]] |
| Hasil utama — efisiensi token | Selisih ($S = T_A - T_M$) dan persentase penghematan ($P = \frac{T_A - T_M}{T_A} \times 100\%$, untuk $T_A > 0$) total token AI per dataset ($n = 100$ pasangan), dirangkum dengan **median** dan **IQR**. | [[Decisions/00-Decision-Log|DEC-050]] |
| Hasil sekunder — kualitas model | Ringkasan **deskriptif** selisih ($\Delta_m = S_{m,M} - S_{m,A}$) pada **4 metrik uji resmi** — *Accuracy*, *F1 makro*, *F1 berbobot*, dan *recall makro* — per pasangan dataset–algoritma ($n = 500$ pasangan), **tanpa ambang klaim kesetaraan maupun noninferioritas**. | [[Decisions/00-Decision-Log|DEC-050]] |
| Ukuran pendukung | Jumlah panggilan LLM, frekuensi penggunaan templat vs fallback AI, jumlah percobaan perbaikan ulang AST, durasi, dan tingkat kegagalan langkah/algoritma. Laporkan terpisah dari metrik utama. | [[Tickets/TICK-939-Experience-Evaluation-Records|TICK-939]], [[Tickets/TICK-940-Experience-Bench-Harness|TICK-940]] |

Sesudah tabel, jelaskan bahwa token yang tidak dilaporkan provider ditandai tidak lengkap (`NULL`), bukan nol. Cache hit tidak menambah biaya panggilan baru; bedakan biaya eksperimen awal dari biaya menjalankan ulang dengan *cache*.

### 3.6.2 Analisis dan Penanganan Kegagalan

- **Paragraf 1 (Hasil utama — token):** Jelaskan perhitungan berpasangan per dataset ($n = 100$) untuk selisih $S = T_A - T_M$ dan persentase penghematan $P$, serta pelaporan ringkasan berbasis **median** dan **IQR** karena distribusi token lintas dataset umumnya tidak simetris. Tegaskan bahwa seluruh token dari panggilan awal, perbaikan ulang AST, dan langkah gagal sudah masuk ke $T$.
- **Paragraf 2 (Hasil sekunder — kualitas model):** Jelaskan pelaporan **deskriptif** selisih $\Delta_m = S_{m,M} - S_{m,A}$ pada 4 metrik uji resmi (*Accuracy*, *F1 makro*, *F1 berbobot*, *recall makro*) untuk pasangan dataset–algoritma ($n = 500$). Tegaskan bahwa Bab III **tidak** menetapkan ambang klaim kesetaraan maupun noninferioritas; hasil kualitas disajikan untuk memantau ada tidaknya penurunan performa praktis antar kondisi.
- **Paragraf 3 (Penanganan kegagalan):** Jelaskan isolasi error `try/except` per algoritma agar kegagalan satu algoritma tidak menggugurkan algoritma lain dalam pipeline yang sama. Tegaskan bahwa **skor gagal tidak diganti nol**, melainkan dicatat sebagai gagal/`NULL`, dan laporkan secara transparan jumlah pasangan lengkap, pasangan tidak lengkap, langkah gagal, serta token yang tidak dilaporkan.

### 3.6.3 Keterulangan dan Batasan Penelitian

Catat versi dataset (100 dataset klasifikasi dalam 5 bidang), model AI **`DeepSeek V4.1 Flash`**, versi *prompt*, katalog templat beku, hiperparameter tetap 5 algoritma, *seed* `42`, versi Python/*library*, dan status *cache* agar eksperimen dapat ditelusuri. Tempatkan rincian teknis panjang di lampiran.

## 3.7 Referensi metodologis

Gunakan referensi berikut sesuai fungsi. Referensi proyek dan tiket hanya menjelaskan rancangan MLFlow Studio; referensi akademik menjelaskan dasar metode.

| Referensi | Fungsi dalam Bab 3 | Penempatan |
| --- | --- | --- |
| Demšar (2006), *Statistical Comparisons of Classifiers over Multiple Data Sets* | Dasar perbandingan berpasangan lintas banyak dataset dan pertimbangan unit analisis dataset. | §3.1.1, §3.6.2 |
| Varma & Simon (2006), *Bias in Error Estimation when Using Cross-Validation for Model Selection* | Konteks historis pemisahan evaluasi data uji (catatan: protokol final **DEC-050** tidak lagi memakai seleksi kandidat via CV, melainkan 5 algoritma berhiperparameter tetap pada split 80:20 terstratifikasi). | Opsional / catatan pemisahan *hold-out* |
| Orzechowski & Moore (2022), *Generative and reproducible benchmarks for comprehensive evaluation of machine learning classifiers* | Dasar benchmark klasifikasi yang komprehensif dan dapat direproduksi. | §3.6.3 |
| Olson et al. (2017), *PMLB: A Large Benchmark Suite for Machine Learning Evaluation and Comparison* | Dasar penggunaan kumpulan dataset benchmark klasifikasi dan evaluasi lintas dataset. | §3.2, §3.6.3 |
| Hutter, Kotthoff, & Vanschoren (2019), *Automated Machine Learning: Methods, Systems, Challenges* | Dasar konteks AutoML, penyusunan pipeline, dan evaluasi model. | §3.3, §3.4 |
| Zhu & Wang (2021), *Meta-Learning* | Dasar konsep meta-learning dan penggunaan pengalaman lintas tugas. Adaptasikan klaim secara terbatas ke *reuse* templat proyek. | §3.3, §3.4 |

Referensi Sokolova & Lapalme (2009), Willmott & Matsuura (2005), Tsong & Zhang (2005), dan Piaggio et al. (2006) dikeluarkan dari panduan karena lebih dari 20 tahun pada saat penyusunan. Sesuai **DEC-050**, klaim regresi/RMSE dan uji noninferioritas formal sudah tidak digunakan dalam protokol final Bab III, sehingga referensi khusus RMSE dan noninferioritas tidak lagi dibutuhkan.

### Checklist sebelum mengunci Bab 3

- [ ] Selaraskan tujuan, ruang lingkup, dan istilah dengan Bab 1 serta [[Decisions/00-Decision-Log|DEC-050]].
- [ ] Bekukan daftar 100 dataset klasifikasi tabular (5 bidang × 20), konfigurasi prapemrosesan bersama (80:20, *seed* `42`, stratifikasi), hiperparameter tetap 5 algoritma, dan evaluasi awal katalog templat.
- [ ] Pastikan definisi total token $T$ (panggilan awal + perbaikan ulang AST maks 5× + langkah gagal; perencanaan bersama tidak dihitung), selisih $S$, dan persentase penghematan $P$ konsisten di seluruh subbab.
- [ ] Pastikan 4 metrik uji resmi (*Accuracy*, *F1 makro*, *F1 berbobot*, *recall makro*) dilaporkan secara deskriptif ($\Delta_m = S_{m,M} - S_{m,A}$) tanpa ambang klaim kesetaraan/noninferioritas dan skor gagal tidak diganti nol.
- [ ] Pastikan isolasi memori dan *cache* antarrotasi LODO dan antarkondisi serta aturan validasi AST identik + bounded retry maks 5× ([[Tickets/TICK-952-AST-Validation-Bounded-Retry]]) tertulis jelas.
- [ ] Pisahkan uji fungsional desktop dari eksperimen penelitian. Simpan angka penghematan, skor aktual, dan hasil analisis kualitas untuk Bab 4.

**Mulai menulis dari §3.1 dan §3.3.** Setelah manifest 100 dataset dan konfigurasi hiperparameter tetap 5 algoritma tersedia, lengkapi §3.2 serta §3.4–3.6. Gunakan [[Decisions/00-Decision-Log|DEC-050]], [[Tickets/TICK-937-Per-Step-Template-Fallback|TICK-937]], [[Tickets/TICK-940-Experience-Bench-Harness|TICK-940]], dan [[Tickets/TICK-952-AST-Validation-Bounded-Retry|TICK-952]] sebagai acuan protokol proyek.
