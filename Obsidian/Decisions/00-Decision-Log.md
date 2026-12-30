# Decision Log — MLFlow Studio

> Record keputusan teknis yang telah diterapkan. Source code menyatakan perilaku saat ini; log menyimpan alasan dan dampak keputusan.

## Keputusan terkunci

### DEC-033: Sequential Two-Step Pipeline Planning (2026-10-22)

**Decision:** Planning menjalankan AI dua kali secara berurutan: Step A menetapkan struktur/urutan langkah; Step B melengkapi metode dan parameter dengan konteks struktur serta hasil Column Advisor.

**Reasoning:** Memisahkan pemilihan struktur dari optimasi teknis berbasis statistik kolom agar rekomendasi Step B memiliki konteks eksplisit.

**Impact:** `src-tauri/src/commands/pipeline/planning.rs`; prompt planning Step A/B.

### DEC-034: Deterministic Column Advisor Guarded Statistics (2026-10-22)

**Decision:** Profil kolom dihitung deterministik di Python. Skewness memerlukan minimal tiga nilai dan menolak NaN/inf; deteksi outlier memakai IQR serta melewati kolom dengan IQR nol.

**Reasoning:** Rekomendasi awal dapat ditelusuri ke statistik dan tidak membuat sinyal outlier palsu pada kolom konstan.

**Impact:** `python-engine/core/profiling.py`, `python-engine/routers/profiler.py`, session planning.

### DEC-035: Empirical Multi-Model CV with Held-Out Test Set (2026-10-22)

**Decision:** Kandidat model dibandingkan menggunakan 5-fold CV pada training split; kandidat terbaik dituning dengan RandomizedSearchCV balanced (hingga 10 iterasi), lalu dievaluasi di held-out test split. Pipeline preprocessing di-fit per fold.

**Reasoning:** Seleksi berbasis performa empiris tanpa memakai test set untuk memilih model dan mengurangi leakage preprocessing.

**Impact:** `python-engine/core/trainer_cv.py`, `trainer_tuning.py`, `trainer_diagnostics.py`, `trainer_export.py`.

### DEC-036: Multi-Provider Runtime Gateway (2026-10-22)

**Decision:** Rust gateway mendukung 9Router, Gemini, Claude, dan OpenAI; provider aktif dicoba dahulu, lalu fallback berurutan 9Router, Gemini, Claude, OpenAI tanpa mengulang provider aktif. 9Router memiliki base URL yang dapat dikonfigurasi.

**Reasoning:** Menyatukan dispatch AI dan mempertahankan jalur fallback saat provider gagal.

**Impact:** `src-tauri/src/ai/providers/`; detail client di [[02-AI-Integration]].

### DEC-037: Coordinated Multi-Tab Settings Save (2026-10-22)

**Decision:** Settings menggunakan kontrak panel `validate()`/`save()` dan dirty tracking untuk koordinasi two-phase save lintas tab.

**Reasoning:** Validasi seluruh panel mendahului persistensi agar save lintas tab konsisten.

**Impact:** `src/features/settings/`; detail UI di dokumentasi Frontend Settings.

### DEC-038: Class-Locked Dark Variant (2026-10-22)

**Decision:** Tailwind v4 `dark:` hanya aktif di bawah selector `.dark` melalui `@custom-variant dark (&:where(.dark, .dark *));`.

**Reasoning:** Tema aplikasi tidak boleh berubah otomatis mengikuti preferensi OS.

**Impact:** `src/App.css`; detail keputusan visual di [[02-Design-Decisions]].

---

### DEC-039: Kernel Jupyter per Stateful StepCard Session (2026-10-26, cutover 2026-10-29)

**Decision:** Stateful StepCard execution uses `jupyter_client` + `ipykernel`, with one isolated kernel owned by each session/project. The rollback contract restores only `df` and registered pipeline artifacts. `.mlflow` projects persist a checksum-verified replay manifest, never live kernel/process state; opening a project starts a new kernel, loads the dataset, and replays validated successful steps. `/execute/step` remains the stateless subprocess sandbox and FastAPI/Rust contracts stay compatible.

**Why:** This isolates mutable interactive execution from the FastAPI process while preserving existing callers. Serializing a live kernel would make projects machine- and process-dependent; replay keeps files portable and deterministic enough for the supported pipeline contract.

**Consequences:** AST validation and import allowlists remain mandatory because Jupyter is not a security sandbox. The adapter defines timeout, interrupt, restart, idle cleanup, rollback, error mapping, and structured observability. Phase 8 owns the persisted manifest/container integration. The cutover passed 140 Python tests and a five-run Windows baseline on 2026-10-29.

---

### DEC-040: Global OS File Lock for Inter-Process Log Quota and Concurrency Guard (2026-11-06)

**Decision:** Writer log Rust dan Python tetap menulis ke file terpisah (`mlflow_rust_<id>.log`, `mlflow_python_<id>.log`), tetapi reservasi kuota dan pembersihan arsip menggunakan satu global OS file lock dengan timeout. Background writer mengambil lock sebelum memeriksa kapasitas, membersihkan arsip tertutup tertua yang melebihi retensi/kuota, dan menulis batch kecil selama lock dipegang. Ownership lock terpisah melindungi file aktif agar tidak terhapus selama handle ditutup untuk rotasi Windows. Jika lock atau kapasitas tidak tersedia, writer membuang log dan menaikkan saturating drop counter tanpa memblokir thread pemanggil.

**Reasoning:** Mencegah race condition kuota (misalnya folder 98 MiB di batas 100 MiB dengan dua proses menulis bersamaan) dan melindungi file log aktif tanpa memerlukan dependensi pihak ketiga atau sinkronisasi SQLite yang membebani I/O logging.

**Impact:** `src-tauri/src/diagnostics/writer.rs`, `quota.rs`, `rotation.rs`; protokol writer Python pada TICK-931-3.

---

### DEC-041: Kontrak Parameter Step Card (2026-11-23)

**Decision:** Nilai parameter disimpan bertipe di `step_parameters.value_json` dengan penanda asal `source` (`ai`/`user`/`script`) dan `ignored`; validasi tipe, rentang, dan opsi dilakukan di Rust; perubahan parameter ditambal deterministik ke literal skrip tanpa memanggil AI; keberadaan parameter ditentukan tabel kebijakan per jenis langkah (`none`/`tracked`/`optional`), bukan oleh AI.

**Reasoning:** Panel parameter adalah satu-satunya UI konfigurasi, tetapi nilainya tidak punya hubungan yang dapat dipastikan dengan skrip. AI menulis ulang skrip saat satu angka berubah, regex skrip menimpa nilai tanpa penanda, dan AI memutuskan parameter untuk langkah yang tidak membutuhkannya. Rekaman evaluasi tidak dapat jujur di atas lapisan itu.

**Impact:** `db/schema.rs`, `db/pipeline_steps.rs`, `commands/pipeline/step_mutation.rs`, `commands/pipeline/planning.rs`, `commands/pipeline/execution.rs`, `StepParameterPanel.tsx`, `useStepCardPresenter.ts`, `run-step.system.md`. Detail dan batasan dirujuk melalui ADHOC-022.

---

### DEC-042: Rekaman Evaluasi sebagai Fakta Eksekusi (2026-11-23)

**Decision:** Evaluasi sah menulis satu baris append-only ke `experience_evaluations` dengan tiga status (`verified`, `observed`, `incomplete`), metrik yang dihitung aplikasi, dan protokol dari parameter yang benar-benar dipakai. Penulisan terjadi otomatis setelah evaluasi sukses dan idempotent melalui `record_key`. Invalidasi hilir default: perubahan parameter menggugurkan dari langkah itu tanpa reset kernel, perubahan kode menggugurkan seluruh rantai dan mereset kernel. Mode jelajah adalah sakelar runtime per sesi yang tidak menulis record dan tidak bertahan setelah restart. Data legacy tidak di-backfill. Clustering awalnya ditunda, lalu dikeluarkan dari cakupan pengukuran lewat DEC-043.

**Reasoning:** Catatan lama bercampur antara niat dan fakta: label metrik salah, improvement 0,01 sintetis, agregasi menimpa, finalisasi tidak pernah dipanggil di jalur desktop, dan tiga jalur ketidaksinkronan antara database, layar, dan kernel. Objective Spec adalah niat; record harus fakta.

**Impact:** `db/schema.rs`, `db/memory/`, `commands/pipeline/execution.rs`, `commands/pipeline/export.rs`, `commands/pipeline/decisions.rs`, `ai/memory/self_learning.rs`, `workspace/session.rs`, `pipeline.service.ts`, komponen step card. Detail dan tahapan dirujuk melalui ADHOC-022.

---

### DEC-043: Clustering Dikeluarkan dari Cakupan Pengukuran (2026-11-23)

**Decision:** Clustering tetap tersedia sebagai fitur aplikasi, tetapi tidak diuji dan tidak diklaim manfaatnya. Record clustering selalu `incomplete` dengan alasan "clustering di luar cakupan pengukuran" dan tidak masuk ranking.

**Reasoning:** Tiga alasan teknis yang tidak dapat diakali tanpa melemahkan klaim. Pertama, `DBSCAN` dan `AgglomerativeClustering` hanya memiliki `fit_predict` (`python-engine/core/algorithm_registry.py:103,117`), sehingga protokol holdout tidak dapat diterapkan seragam pada empat algoritma. Kedua, silhouette bersifat transductive, sehingga klaim generalisasi tidak sah. Ketiga, `n_clusters` bergantung pada ukuran dataset secara tidak sebanding: rasio `k/n` menghasilkan `k=480` pada 30.000 baris, sedangkan grid dibatasi `min(10, √n)`. Menambahkan clustering akan menambah 30 dataset, 3–5 hari kerja, dan berisiko menghasilkan klaim yang tidak dapat dipertahankan.

**Impact:** Record clustering selalu `incomplete`; clustering tidak dipakai eksperimen Experience Transfer dan tidak disebut dalam klaim naskah. Pembagian dataset lama yang tercatat di sini sudah digantikan DEC-047.

> **Catatan (2026-11-24):** keputusan ini digantikan pada dua hal oleh DEC-047. Pembagian 70/35 menjadi rotasi leave-one-dataset-out, dan clustering dihapus dari naskah sehingga dianggap tidak ada.

---

### DEC-044: Pengukuran Transfer di Harness dengan Kontrak Evaluasi Sama (2026-11-23)

**Decision:** Manfaat warm-start diukur oleh binary Rust headless `warm_start_ablation` dengan tiga subcommand (`record`, `evaluate`, `report`), memakai fungsi retrieval dan fungsi metrik yang sama dengan aplikasi. Dataset dipisah menjadi 35 dev (mengisi pustaka) dan 70 uji (40 klasifikasi, 30 regresi), dengan anggaran 10 kandidat per kondisi dan 3 kandidat dari memori, satu seed untuk split luar. Algoritma dibatasi pada yang punya dokumen di `ai-reference/algorithms/`, dibagi menjadi keluarga konfirmatori dan eksploratori; MLP, AdaBoost, ExtraTrees, Isolation Forest, dan seluruh algoritma clustering dikeluarkan. Klaim dibatasi "pada kontrak evaluasi yang sama" sampai integrasi ke alur interaktif dikerjakan tiket terpisah.

> **Sebagian dicabut oleh DEC-045 dan DEC-047 (2026-11-24), lalu DEC-048 (2026-11-25):** nama binary menjadi `experience_bench`, subcommand menjadi empat (`seed`/`generate`/`evaluate`/`report`), klaim utama menjadi penghematan token, dan arm pembanding menjadi **dua** (`ai_only` vs `memory_fallback`) setelah `library_only` dicabut DEC-048. Pemisahan 35/70 dan keluarga algoritma sebagai unit uji dicabut oleh DEC-047 (rotasi leave-one-dataset-out, tiga kandidat per dataset). Yang tetap berlaku: batas algoritma dan pembatasan klaim pada kontrak evaluasi yang sama.

**Reasoning:** Alur interaktif tidak menjamin anggaran percobaan dan split yang identik, sehingga perbandingan berpasangan tidak sah. Menulis ulang retrieval atau metrik di harness akan mengukur kode yang tidak dipakai produk. Harness yang memakai kedua fungsi nyata menghindari keduanya tanpa mengubah perilaku aplikasi.

**Impact:** `python-engine/core/trainer_cv.py` (kandidat terstruktur, seed, metrik seleksi eksplisit), `routers/trainer.py`, binary `experience_bench`, `experiments/`. Detail desain dirujuk melalui ADHOC-022 dan DEC-048.

---

### DEC-045: Memory sebagai Template Pipeline dan Klaim Penghematan Token (2026-11-24) — sebagian dicabut DEC-048

**Decision:** Memory tidak lagi hanya menyimpan hyperparameter. Memory menyimpan **template pipeline** (`pipeline_templates`, versi immutable) yang dirender deterministik oleh satu renderer menjadi kode, sehingga pembentukan step card yang cocok tidak memanggil LLM. Klaim skripsi diubah: H1 (utama) token per pipeline turun pada arm `memory` (C) dibanding `ai_only` (A), `token(C) < token(A)`; H2 (sekunder) kualitas C non-inferior terhadap A dengan margin beku 0,005 absolut `f1_weighted` dan 2% relatif RMSE; H3 (eksploratori) C lebih baik dari `library_only` (B). Tiga arm memakai 10 slot, split/CV/metrik identik; hanya sumber `pipeline_spec` berbeda. Harness menjadi binary `experience_bench` di crate yang sama dengan empat subcommand `seed`/`generate`/`evaluate`/`report`, memanggil service aplikasi. Record mencatat `render_mode` (`template`/`ai`/`user_edit`), `template_id`, `template_version`, `fallback_used`, `token_input`, `token_output`, `llm_calls`. Generasi LLM di-cache dengan key `sha256(dataset_fp + arm + model_id + prompt_hash + template_version + seed)`; `evaluate` read-only dan tanpa LLM.

**Reasoning:** LLM yang baik sudah mudah menghasilkan pipeline layak, sehingga klaim "akurasi naik" rapuh. Yang dapat dipertahankan adalah penghematan token tanpa penurunan kualitas melewati margin. Penghematan itu hanya terukur bila langkah yang sama tidak lagi memanggil LLM; karena itu template harus menjadi fakta yang dicatat, bukan teks prompt. Arm B (`library_only`) memisahkan efek template dari efek retrieval: tanpa B, keberhasilan C tidak dapat diatribusikan. Cache generasi diperlukan karena generasi LLM tidak reproducible; yang reproducible adalah evaluasi dari cache + snapshot.

**Impact:** kontrak parameter step (`source = template`, render ulang tanpa AI), library template + renderer, retrieval tervalidasi capability, dan harness `experience_bench`. Detail desain kini dimiliki DEC-048 dan [[Memory/03-Memory-System]] §Experience Memory. Estimasi pada keputusan ini diperbarui oleh DEC-046 setelah lapisan penjelasan ditambahkan.

> **Catatan (2026-11-25):** DEC-048 mencabut arm B `library_only`, hipotesis H3, dan fallback tingkat pipeline. Desain berlaku sekarang memakai dua arm (`ai_only` vs `memory_fallback`) dengan fallback AI **per step**. Bagian lain (template immutable, token per step, cache generasi) tetap berlaku.

> **Jumlah slot diperbarui (2026-11-24):** DEC-047 menetapkan tiga kandidat per dataset per arm, bukan 10 slot. Bagian lain dari keputusan ini tetap berlaku.

---

### DEC-046: Lapisan Penjelasan AI Terpisah, Read-Only, dan Ber-cache (2026-11-24)

**Decision:** AI tetap dipakai untuk penjelasan pipeline yang enak dibaca, tetapi sebagai **lapisan terpisah** dari pembentukan kode. Penjelasan dihasilkan otomatis sekali saat pipeline/spec pertama kali ditampilkan dalam sesi, di dalam bagian yang bisa dilipat, dan dapat dimatikan lewat setelan (default aktif). Cache key `sha256(spec_fp + model_id + prompt_version + locale)`; cache lokal **tidak** dipakai retrieval, **bukan** record `experience_evaluations`, dan dihapus saat proyek dihapus. Penjelasan read-only: tidak menulis ke tabel mana pun yang memengaruhi eksekusi dan tidak ada tombol "terapkan penjelasan". Gagal penjelasan **tidak** menggagalkan langkah; UI menampilkan `explain_status = failed` plus fallback deterministik 0 token (nama template, daftar langkah, parameter). Token penjelasan dicatat terpisah (`token_explain_input`/`token_explain_output`/`explain_calls`) sementara `token_input`/`token_output`/`llm_calls` tetap total; H1 memakai **total token** (generasi + penjelasan) dengan rincian dilaporkan. Prompt penjelasan boleh memuat nama kolom dan statistik agregat profil dataset, tidak pernah baris data mentah.

**Reasoning:** Pengguna tetap membutuhkan penjelasan yang mudah dibaca, tetapi membiarkan LLM menyentuh kode akan mengaburkan klaim penghematan token. Memisahkan lapisan menjaga jalur template tetap 0 token untuk pembentukan kode, membuat kegagalan penjelasan tidak memblokir eksekusi, dan menjaga biaya AI terukur. Cache per locale/versi prompt mencegah teks basi dan kebocoran silang; larangan pemakaian untuk retrieval/record menjaga penjelasan tetap teks bantuan, bukan bukti kualitas.

**Impact:** Renderer template dan lapisan penjelasan pada record evaluasi Experience Transfer; kolom token dan cache dijelaskan di DEC-048 serta [[Memory/03-Memory-System]] §Experience Memory. Tidak mengubah `render_mode` (`template`/`ai`/`user_edit`), record append-only, retrieval fail-closed, atau harness `experience_bench`.

---

---

### DEC-047: Tiga Kandidat per Dataset dan Rotasi LODO 50+50 (2026-11-24)

**Decision:** Unit analisis eksperimen adalah dataset, bukan pasangan (dataset, algoritma). Setiap dataset dinilai tiga kandidat pipeline pada setiap arm, lalu satu pipeline terpilih per arm memakai nilai `cv_selection` tertinggi. Dataset terdiri atas 50 klasifikasi dan 50 regresi, seluruhnya diuji bergiliran dengan *leave-one-dataset-out*: memori untuk dataset X hanya memuat 99 dataset lain pada rotasi itu. Memori diisi oleh *seed pass* yang mengevaluasi seluruh pustaka template (10 klasifikasi dan 8 regresi) pada seluruh dataset tanpa LLM, menghasilkan 900 evaluasi. Tiga arm menghasilkan 900 evaluasi (300 per arm). Total 1.800 evaluasi dan 300 penjelasan. Uji hipotesis dilakukan pada tingkat dataset; analisis per algoritma hanya deskriptif dan tidak menjadi keluarga uji. Clustering tidak disebut karena fitur dianggap tidak ada dalam naskah.

**Reasoning:** Sepuluh kandidat per pasangan membuat biaya training tiga kali lipat tanpa mengubah pertanyaan penelitian, sedangkan satu kandidat membuat arm memori hampir tidak punya pilihan sehingga H3 tidak teruji. Tiga kandidat memberi ruang pemilihan dan tetap sebanding across arm. LODO mempertahankan n = 50 per tugas, memberi setiap dataset kesempatan yang sama menjadi data uji, dan mencegah dataset uji masuk ke memori rotasinya. Menjadikan dataset sebagai unit analisis menghindari agregasi lintas algoritma yang tidak lagi bermakna ketika algoritma terpilih adalah hasil, bukan perlakuan.

**Impact:** Desain eksperimen Experience Transfer dan [[Memory/03-Memory-System]] §Experience Memory; estimasi kerja belum ditetapkan ulang. Mencabut bagian DEC-043 (70/35), DEC-044 (35/70 dan keluarga algoritma sebagai unit uji), dan DEC-045 (10 slot) yang bertentangan.

> **Catatan (2026-11-25):** jumlah arm dan evaluasi pada keputusan ini digantikan DEC-048 setelah `library_only` dicabut: **dua arm**, 900 evaluasi *seed pass* + 600 evaluasi arm + 200 penjelasan = 1.500 evaluasi. Tiga kandidat per dataset, LODO, dan unit analisis dataset tetap berlaku.


### DEC-048: Dua Arm `ai_only` vs `memory_fallback` dengan Fallback AI per Step (2026-11-25)

**Decision:** Desain Experience Transfer memakai **dua arm**. Arm A `ai_only`: setiap step pipeline dibuat AI tanpa template dan tanpa pengalaman lintas sesi. Arm C `memory_fallback`: setiap step mencari template pengalaman lintas sesi yang kompatibel; template yang lolos dirender deterministik tanpa LLM, sedangkan step yang tidak punya template layak dibuat AI **hanya untuk step itu**. Tujuan pengukuran: membuktikan memory mempertahankan kualitas pipeline sambil menghemat total token AI. H1 (utama): total token arm C lebih rendah daripada arm A, termasuk token generasi dan token lapisan penjelasan. H2 (sekunder): kualitas C non-inferior terhadap A, dengan margin 0,02 absolut `f1_weighted` dan 3% relatif RMSE terhadap `ai_only`. Arm `library_only` dan H3 dicabut; klaim tentang keunggulan retrieval dibanding library template tidak lagi dibuat.

> **Revisi margin (2026-11-28):** Margin awal (0,005 absolut F1 berbobot dan 2% relatif RMSE) diganti pada tahap perencanaan. Perbandingan berpasangan pada data uji yang sama dan status H2 sebagai hipotesis sekunder tidak berubah.

> **Revisi klasifikasi-only (2026-12-05, DEC-049):** Klausa RMSE dicabut; H2 hanya penurunan `f1_weighted` ≤ 0,02 absolut. Protokol menjadi 50 dataset klasifikasi, seed pass 500, arm 300, penjelasan 100, total 900 evaluasi. Bagian lain DEC-048 tetap berlaku.

> **Revisi protokol final Bab III (2026-12-07, DEC-050):** Protokol eksperimen direvisi ke 100 dataset klasifikasi tabular (5 bidang × 20), 5 algoritma tetap dalam 1 tahap prapemrosesan & pelatihan bersama (tanpa 3 kandidat/CV), model AI `DeepSeek V4.1 Flash`, validasi AST identik + bounded retry maks 5×, serta ringkasan deskriptif 4 metrik uji tanpa ambang kesetaraan/noninferioritas. Desain dua arm (`ai_only` vs `memory_fallback`) dengan fallback AI per step dan isolasi LODO tetap berlaku.

**Reasoning:** Perilaku produk yang wajar adalah mencari template per step, bukan memaksa satu template untuk seluruh pipeline. Jika satu step tidak cocok, AI tetap dapat menjaga kualitas tanpa membatalkan penghematan step lain. Dua arm cukup untuk pertanyaan skripsi: apakah sistem memory lebih hemat token tanpa mengorbankan kualitas dibanding pembuatan penuh oleh AI. Arm `library_only` menambah arm, volume evaluasi, dan klaim eksploratori yang tidak diperlukan untuk pertanyaan itu. Menghapusnya tidak menghapus library template sebagai komponen sistem.

**Protokol pengukuran:** Unit analisis adalah dataset: 50 klasifikasi dan 50 regresi, diuji bergiliran dengan rotasi *leave-one-dataset-out*. Saat Dataset X diuji, memory hanya boleh membaca evaluasi dari 99 dataset lain; Dataset X dilarang masuk retrieval rotasi itu. Setiap arm menghasilkan tiga kandidat pipeline per dataset, dipilih satu memakai `cv_selection`, lalu dievaluasi sekali pada holdout test. *Seed pass* tanpa LLM mengevaluasi pustaka template (10 klasifikasi dan 8 regresi) pada seluruh dataset: 900 evaluasi. Dua arm menghasilkan 600 evaluasi (300 per arm). Total 1.500 evaluasi dan 200 penjelasan (satu pipeline terpilih per arm per dataset). Split 80/20 dan 5-fold CV dengan seed 42; metrik seleksi dan metrik test dibekukan sebelum eksperimen. Token planning Step A/B tidak dihitung karena kedua arm memakai planning yang sama; H1 mengukur token pembuatan kode per step dan token penjelasan.

**Record per step:** `step_type`, `render_mode` (`template`/`ai`/`user_edit`), `template_id`, `template_version`, `fallback_used`, `fallback_reason` (`no_match`/`incompatible`/`render_failed`/`validation_failed`), `token_input`, `token_output`, `llm_calls`. Pada level pipeline, token dijumlahkan; `token = 0` hanya sah bila jalur template benar-benar tidak memanggil LLM, sedangkan nilai tidak terukur dicatat `NULL`. Fallback AI tetap melewati validasi AST. Jika AI juga gagal, step dilaporkan gagal dan tidak dieksekusi.

**Cache dan harness:** Generasi AI di-cache dengan key `sha256(dataset_fp + arm + step_type + model_id + prompt_hash + template_version + seed)`; `evaluate` read-only dan tanpa LLM. Harness `experience_bench` memakai subcommand `seed`/`generate`/`evaluate`/`report`. Lapisan penjelasan tetap mengikuti DEC-046: read-only, ber-cache, dan dihitung dalam total token H1.

**Impact:** [[Memory/03-Memory-System]] §Experience Memory, ADHOC-022, `09-Roadmap.md`, `AI-CONTEXT.md`; estimasi kerja belum ditetapkan ulang. Mencabut arm B `library_only`, H3, dan fallback tingkat pipeline dari DEC-045. Mempertahankan template immutable, record append-only, retrieval fail-closed, cache generasi, dan pemisahan lapisan penjelasan dari pembentukan kode.


### DEC-049: Fokus Klasifikasi dan Task-Type Registry (2026-12-05)

**Decision:** Regresi, clustering, dan anomaly detection dihapus dari jalur runtime (profiling, registry model, planner, trainer, evaluasi, ekspor, prompt, UI) dan aplikasi hanya melayani klasifikasi sebagai tugas terbimbing. Penghapusan clustering/anomaly adalah keputusan pengguna saat implementasi TICK-949-1/949-2; draf awal DEC-049 masih mempertahankannya dan tidak berlaku. Penghapusan dilakukan **setelah** metadata jenis tugas dipusatkan ke satu deskriptor per lapisan (Rust `workspace/task_registry.rs`, Python `core/task_types.py`, TypeScript `src/shared/types/taskTypes.ts`), sehingga jenis tugas baru — termasuk regresi bila dibutuhkan lagi — ditambahkan dengan menambah entri deskriptor dan asetnya, bukan dengan menyunting cabang di sembilan tempat. Regresi **tidak** dipertahankan sebagai flag atau kode dorman; arsipnya adalah Git history, dan penambahan kembali memerlukan tiket baru dengan aset dan tes baru.

**Konsekuensi klaim skripsi:** H2 kehilangan klausa RMSE. Mulai sekarang H2 hanya berbunyi: penurunan `f1_weighted` arm C terhadap arm A ≤ 0,02 absolut. Protokol pengukuran menjadi 50 dataset klasifikasi (bukan 50+50), seed pass 500 evaluasi, arm 300 evaluasi, penjelasan 100, total 900 evaluasi. Margin 3% relatif RMSE pada DEC-048 tidak lagi berlaku.

> **Revisi protokol eksperimen (2026-12-07, DEC-050):** Angka dan protokol eksperimen pada bagian **Konsekuensi klaim skripsi** di atas (50 dataset klasifikasi, 3 kandidat per arm, 900 evaluasi, dan margin noninferioritas `f1_weighted` ≤ 0,02 absolut) digantikan oleh **DEC-050** agar selaras dengan protokol final Proposal Bab III. Fokus aplikasi hanya pada klasifikasi dan pemusatan *task-type registry* pada DEC-049 tetap berlaku.

**Reasoning:** Memilih satu jenis tugas membuat benchmark, template, dan evaluasi punya satu bentuk keluaran sehingga H1/H2 dapat diukur tanpa menormalkan metrik berbeda. Menghapus regresi dengan memangkas cabang tersebar akan membuat penambahan kembali mahal dan rawan drift; memusatkan metadata lebih dulu membuat biaya perubahan jenis tugas menjadi satu entri.

**Impact:** [[Tickets/TICK-949-Hapus-Regresi-Fokus-Klasifikasi]] dan sub-tiket 949-0 s/d 949-3; [[Memory/03-Memory-System]] §Hipotesis dan §Protokol; [[Tickets/TICK-940-Experience-Bench-Harness]] dan [[Tickets/TICK-942-Initial-Template-Catalog]] direvisi klasifikasi-only. Klausa RMSE pada DEC-048 dicabut. Folder guide `ai-reference/algorithms/regression|clustering|anomaly-detection/` dihapus. `Logistic Regression` tetap classifier.

---

### DEC-050: Penyelarasan Protokol Eksperimen Final Proposal Bab III (2026-12-07)

**Decision:** Protokol eksperimen benchmark Experience Transfer pada `DEC-049` (dan sisa protokol pada `DEC-048`) direvisi sepenuhnya agar selaras dengan protokol final Proposal Skripsi Bab III, sementara desain dua kondisi pembanding (`ai_only` vs `memory_fallback`) dengan fallback AI per langkah (`DEC-048`) serta cakupan aplikasi klasifikasi-only dan *task-type registry* (`DEC-049`) tetap dipertahankan:

- **Dataset & Isolasi LODO:** Eksperimen memakai **100 dataset klasifikasi tabular** yang terdiri atas **5 bidang × 20 dataset**, diuji bergiliran dengan rotasi *leave-one-dataset-out* (**LODO**). Penyimpanan memori dan *cache* dipisahkan secara ketat antarrotasi dan antarkondisi sehingga dataset uji sasaran tidak pernah masuk ke sumber pengalaman rotasi tersebut. Evaluasi awal templat (*seed pass*) dibekukan sebelum eksperimen utama dijalankan.
- **Algoritma, Prapemrosesan, & Skala Eksekusi:** Setiap dataset pada tiap kondisi menjalankan **1 tahap prapemrosesan bersama** (imputasi, *encoding dense*, dan *scaling* yang di-*fit* hanya pada 80% data latih; pembagian 80:20, *seed* `42`, dengan stratifikasi) dilanjutkan **1 tahap pelatihan bersama** yang melatih sekaligus **5 algoritma klasifikasi** (*Random Forest*, *Gradient Boosting*, *SVC*, *KNN*, dan *Gaussian Naive Bayes*) dengan **hiperparameter tetap** (ditetapkan sebelum eksperimen dan identik di kedua kondisi) serta isolasi error per algoritma (`try/except`). Pola lama 3 kandidat pipeline per kondisi dengan seleksi 5-fold CV dicabut. Total rancangan eksperimen adalah **200 eksekusi pipeline** (100 dataset × 2 kondisi) / **1.000 pelatihan model** (200 × 5 algoritma), menghasilkan **100 pasangan token per dataset** dan **500 pasangan kualitas dataset–algoritma**.
- **Model AI & Pengaturan Bersama:** Model AI eksperimen ditetapkan ke **`DeepSeek V4.1 Flash`** (menggantikan `GPT-5.6 Terra`). Versi *prompt* dan rencana pipeline bersama (*planning* Step A/B) disamakan di kedua kondisi (`ai_only` vs `memory_fallback`); token perencanaan bersama dihitung ke total token eksperimen (lihat revisi 2026-12-13).
- **Validasi AST & Bounded Retry:** Aturan validasi AST diterapkan identik pada jalur templat maupun jalur AI. Jika kode buatan AI ditolak validator AST, sistem melakukan **perbaikan ulang maksimal 5×** (*bounded retry*) dengan membawa catatan pelanggaran AST pada *prompt* perbaikan ([[Tickets/TICK-952-AST-Validation-Bounded-Retry]]). Seluruh token dari **panggilan awal + seluruh perbaikan ulang + langkah gagal** dihitung ke dalam total token $T$. Token yang tidak dilaporkan provider tetap dicatat tidak lengkap (`NULL`), bukan nol.
- **Metrik & Rencana Analisis:**
  - **Hasil utama (efisiensi token):** selisih ($S = T_A - T_M$) dan persentase penghematan ($P = \frac{T_A - T_M}{T_A} \times 100\%$, untuk $T_A > 0$) total token AI per dataset ($n = 100$ pasangan), dirangkum dengan **median** dan **IQR** (*interquartile range*).
  - **Hasil sekunder (kualitas model):** ringkasan **deskriptif** selisih ($\Delta_m = S_{m,M} - S_{m,A}$) pada **4 metrik uji resmi** — *Accuracy*, *F1 makro*, *F1 berbobot*, dan *recall makro* — per pasangan dataset–algoritma ($n = 500$ pasangan), **tanpa ambang klaim kesetaraan maupun noninferioritas** (margin 0,02 absolut `f1_weighted` pada `DEC-048`/`DEC-049` dicabut).
  - **Penanganan kegagalan:** skor algoritma atau langkah yang gagal **tidak diganti nol**, melainkan dicatat sebagai gagal/`NULL` dan dilaporkan secara terpisah.

**Reasoning:** Menyamakan dokumentasi keputusan dan harness dengan Proposal Bab III final mencegah penyimpangan implementasi ke protokol lama (50 dataset, 3 kandidat + CV, `GPT-5.6 Terra`, margin noninferioritas). Pelatihan bersama 5 algoritma berhiperparameter tetap di atas satu tahap prapemrosesan bersama dengan isolasi `try/except` menghilangkan variabilitas pencarian kandidat/tuning antar-arm sehingga perbedaan kualitas mencerminkan kode yang dihasilkan, sementara pelaporan deskriptif 4 metrik uji tanpa ambang noninferioritas menjaga kehati-hatian klaim ilmiah. Pencatatan penuh token panggilan awal, perbaikan ulang AST hingga 5×, dan langkah gagal menjamin akuntansi biaya AI yang jujur tanpa menyembunyikan biaya kegagalan.

**Impact:** Merevisi parameter dan protokol eksperimen pada `DEC-049` (dan bagian terkait di `DEC-048`) tanpa menghapus riwayatnya. Menjadi acuan aktif untuk [[Tickets/LOCK-TICK-940-Experience-Bench-Harness]], [[Tickets/TICK-952-AST-Validation-Bounded-Retry]], `AI-CONTEXT.md`, [[Skripsi/Outline-Bab-3]], dan [[Skripsi/Panduan-Penulisan-Bab-3]]. Dokumen protokol lama lainnya (seperti [[Memory/03-Memory-System]], [[Tickets/TICK-939-Experience-Evaluation-Records]], dan [[Tickets/LOCK-TICK-942-Initial-Template-Catalog]]) merujuk ke keputusan ini saat disinkronkan pada tiket implementasinya.

> **Penyelarasan Proposal Bab III v6 & Batas Tahap Berkode (2026-12-13):** Menyelaraskan `DEC-050` dengan naskah Proposal Bab III v6 dan keputusan batas memori pengalaman:
> - **Dataset & Algoritma:** 100 dataset klasifikasi terbuka (numerik, kategorikal, dan/atau kolom teks bebas + TF-IDF berbatas); **3 algoritma tetap** (*Random Forest*, *Gradient Boosting*, *SVC*) dalam 1 tahap pelatihan bersama (`try/except`) = **200 eksekusi pipeline / 600 pelatihan model** (**100 pasangan token**, **300 pasangan kualitas dataset–algoritma**).
> - **Batas Zona Tahap Berkode (Benchmark):** Memori pengalaman (`pipeline_templates` + fallback AI) hanya diterapkan pada 4 tahap berkode (`initial_preprocessing`, `split_data`, `feature_preprocessing`, `model_training`). Tahap **`evaluation`** (4 metrik uji resmi) dan penyajian **`model dan metrik`** berada **di luar zona berkode** — dijalankan deterministik di harness `evaluate` (**0 token AI di kedua arm**) dan **tanpa langkah visualisasi `plot_*`**. Penulisan evaluasi ke memori pengalaman dibekukan selama rotasi LODO.
> - **Akuntansi Token & Uji Statistik:** Total token $T$ mencakup panggilan perencanaan pipeline, pembuatan kode awal, perbaikan ulang AST (maks 5×), dan pemeriksaan parameter berbantuan AI. **Penjelasan pipeline tidak dihitung** karena hanya berjalan pada pemakaian desktop; harness otomatis tidak menjalankannya, sama seperti wawancara objektif dan visualisasi metrik. Analisis utama memakai median, IQR, serta **uji Wilcoxon signed-rank berpasangan dua sisi** pada $\Delta T = T_A - T_M$ dan $P$; hasil sekunder tetap ringkasan deskriptif 4 metrik uji tanpa ambang noninferioritas.
> - **Batas Aplikasi Desktop (terpisah dari benchmark):** Di aplikasi desktop interaktif, template deterministik cocok untuk pre-processing, `evaluation`, dan `plot_*` (0 parameter, dinilai dari kelolosan AST + eksekusi sukses, bukan `f1_weighted` model), sedangkan `training`/`model_comparison` tetap dikecualikan dari `procedural_memory` dan hanya dipromosikan ke `pipeline_templates` bila mendukung variasi algoritma (`TICK-935`).

---

### DEC-051: Constrained Dynamic Step Catalog (`step_catalog`), 4 Jangkar, 3 Zona Fase, & Grafik Diagnostik Inline (2026-12-11)

**Decision:** Arsitektur penyusunan StepCard direfaktor dari daftar `step_type` hardcoded yang tersebar (12 rank kaku di `pipeline_semantics.rs` + 4 lokasi lain) menjadi **Constrained Dynamic Orchestration**:

1. **Satu Katalog Step Kanonik (`step_catalog`):** menyatukan daftar step built-in kanonik (beserta peta alias kompatibilitas mundur untuk nama lama seperti `missing_values` → `imputation`, `drop_irrelevant` → `drop_columns`, `clean_text` → `text_cleaning`) dan tabel SQLite dinamis `custom_step_catalog` untuk step baru hasil promosi.
2. **4 Jangkar Wajib & 3 Zona Semantik (`phase`):** menggantikan 12 angka rank dengan 4 jangkar sistem (`load_data` di indeks 0 → `split_data` → `training`/`model_comparison` → `evaluation` + plot klasifikasi) dan 3 zona fase: `pre_split` (stateless), `post_split_feature` (stateful, `fit` hanya pada `split_set == 'train'`), dan `post_training` (evaluasi/diagnostik). Urutan fase ditegakkan secara deterministik di backend Rust agar *zero data leakage* tidak bergantung pada kepatuhan prompt LLM semata.
3. **Orkestrasi *Reuse-First, Promote-After-Quality-Gate*:** sebelum merancang StepCard (Step A), Rust menyuntikkan indeks ringkas `{{step_catalog_index}}` ke prompt planner. AI wajib memilih `step_type` dari katalog jika semantiknya sudah ada; step baru hanya boleh dibuat jika benar-benar belum ada (wajib mendeklarasikan `phase`), disimpan terlebih dahulu sebagai `candidate` lokal sesi (`session_step_catalog`), dan **baru boleh dipromosikan ke `custom_step_catalog` global + menu UI setelah pipeline menyelesaikan `evaluation` dengan skor uji valid melampaui *majority-class baseline* dan mendapat konfirmasi eksplisit pengguna**. Entri `custom_step_catalog` mendukung status `active | archived` agar dapat dinonaktifkan kapan saja.
4. **Persistensi Save File `.mlflow` untuk Katalog Sesi:** `session_step_catalog` (termasuk `candidate` yang belum dipromosikan/diverifikasi) disimpan secara aditif pada `project.json` di arsip `.mlflow` (`#[serde(default, skip_serializing_if = "Vec::is_empty")]`, tanpa menaikkan `PROJECT_SCHEMA_VERSION`). Saat arsip dibuka ulang—baik di sesi lanjutan maupun di mesin lain—entri tersebut dipulihkan ke ruang lingkup sesi agar StepCard & replay tetap utuh, **tanpa** otomatis mempromosikannya ke katalog global sebelum evaluasi dan konfirmasi pengguna.
5. **Gerbang Kualitas Experience Memory & Template (*Anti-Negative-Transfer*):** keberhasilan eksekusi Python tidak otomatis berarti kualitas model baik. Pada `experience_evaluations` (`TICK-939`), skor uji nyata (`f1_weighted`) dibandingkan terhadap *majority-class baseline* pada data uji yang sama (0 token AI): hasil dengan `test_score <= baseline_score` tetap dicatat jujur dengan status **`low_quality`** (bukan `'verified'`) sehingga tidak pernah dipilih `retrieve_step_template` dan tidak ditulis ke `procedural_memory`. Ranking retrieval memakai agregat lintas evaluasi `'verified'` (bukan 1 baris skor tertinggi) disertai mekanisme *demotion* (`superseded`) bila performa template memburuk berulang.
6. **Katalog Beku (*Frozen Catalog*) untuk Benchmark (`DEC-050`):** saat `experience_bench` (`TICK-940`) dijalankan, katalog bersifat *read-only* tanpa promosi step baru, sehingga isolasi LODO dan perbandingan `ai_only` vs `memory_fallback` tetap terkendali dan *reproducible*.
7. **Grafik Diagnostik Inline pada Preprocessing (bukan StepCard EDA di Awal):** tahap awal setelah upload tidak memerlukan grafik tambahan karena tabel preview & profil sudah tersedia. Sebagai gantinya, langkah preprocessing dengan dampak visual informatif (`outlier_removal`, `class_balancing`, `scaling`, `dimensionality_reduction`, `text_cleaning`, `text_vectorization`, dan step baru relevan) boleh menghasilkan maks. 1 grafik ringkas `matplotlib`/`seaborn` (`plt.show()` + `plt.close()`, read-only, train-only untuk pasca-split) yang tampil di dalam `StepCard` sekaligus terindeks di tab **Graphics** sidebar.

**Reasoning:** Pencocokan template Experience Memory (`template_retrieval.rs`) memakai *exact match* `step_type`. Memberi AI kebebasan penuh tanpa katalog akan memecah nama step menjadi sinonim (menurunkan *template hit rate* dan membengkakkan token), sementara mengunci daftar hardcoded membuat AI terhalang saat menghadapi domain baru seperti komentar teks. Selain itu, mempromosikan ID atau template hanya berdasarkan keberhasilan eksekusi tanpa evaluasi model membuka risiko *negative transfer*. Kombinasi indeks katalog kanonik (*reuse-first*), 3 zona fase anti-leakage, persistensi `.mlflow` per sesi, dan gerbang kualitas berbasis *majority-class baseline* menyeimbangkan fleksibilitas orkestrasi, ketepatan ilmiah, efisiensi Experience Memory, portabilitas proyek, dan kemudahan penjelasan arsitektur.

**Impact:** Melahirkan [[Tickets/TICK-953-Dynamic-Step-Catalog-Orchestration]] (`ADHOC-027`) dan [[Tickets/TICK-954-Inline-Preprocessing-Diagnostic-Plots]] (`ADHOC-028`); menyelaraskan [[Tickets/TICK-945-Text-Step-Types]] agar mendaftar ke `step_catalog`, memperketat gerbang kualitas & agregasi retrieval pada [[Tickets/TICK-939-Experience-Evaluation-Records]], serta menambahkan catatan *frozen catalog* pada [[Tickets/TICK-940-Experience-Bench-Harness]] dan [[Tickets/TICK-947-Text-Step-Templates]]. Tidak mengubah protokol eksperimen `DEC-050`, alur privasi `TICK-932`, maupun deteksi teks `TICK-944`.

## Referensi keputusan terdahulu

Keputusan historis DEC-001–DEC-032 dipertahankan dalam riwayat Git. Keputusan aktif dan detail arsitektur dirujuk melalui [[01-Architecture-Decisions]]; keputusan visual melalui [[02-Design-Decisions]]. Hindari menyalin ulang detail implementasi yang punya dokumen pemilik.

**Last Updated:** 2026-12-13

