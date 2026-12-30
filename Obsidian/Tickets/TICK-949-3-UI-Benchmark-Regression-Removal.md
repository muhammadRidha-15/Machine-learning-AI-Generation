# TICK-949-3 — Hapus Regresi dari UI, Tes, dan Benchmark

**Status:** ✅ Selesai — commit `1afa9f3`; Vitest 414, tsc, dan build lulus  
**Prioritas:** High  
**Domain:** TypeScript UI / Vitest / Dokumentasi Benchmark  
**Tanggal dibuat:** 2026-12-03  
**Dependency:** TICK-949, TICK-949-1, TICK-949-2

## Tujuan

Menghapus semua pilihan, label, metrik, dan tipe regresi, clustering, dan anomaly detection dari frontend; memastikan UI hanya menawarkan klasifikasi; dan merevisi rencana benchmark agar hanya memakai dataset klasifikasi.

> **Revisi (2026-12-05):** `AlgorithmCategory` tinggal `'classification'`; `goalMode` `whole_data` dihapus; metrik `r2`/`mae`/`mse`/`rmse` dan plot residual/prediction-vs-actual dihapus dari tipe dan komponen.

## Ruang Lingkup

### 1. Tipe dan katalog algoritma

- `src/types/algorithms.ts`:
  - hapus `'regression'` dari `AlgorithmCategory`;
  - hapus `linear_regression`, `decision_tree_regressor`, `random_forest_regressor`, `svr`, `xgboost_regressor`, `mlp_regressor` dari `AlgorithmType`;
  - hapus enam entri regresi dari `ALGORITHMS`;
  - pertahankan `logistic_regression`.
- `src/types/index.ts`:
  - `DatasetProfile.problem_type` dan `Session.problem_type` menjadi `'classification' | null`; jangan menambahkan nilai non-klasifikasi sebagai anggota union literal;
  - `ObjectiveSpec.problem_type` tetap `string` karena berasal dari AI dan divalidasi backend;
  - `EpisodicMemoryRecord.problem_type` tetap `string` untuk data historis.

### 2. Komponen objective

- `src/features/objective/hooks/useAlgorithmDraft.ts`
  - hapus `isRegression`, `defaults` regresi, dan nilai balik `isRegression`.
- `src/features/objective/components/ObjectiveSpecCard.tsx`
  - hapus prop `regression` saat memanggil `TrainingStrategy` dan `getAlgorithmOptions`.
- `src/features/objective/components/spec-card/TrainingStrategy.tsx`
  - hapus prop `regression`;
  - `available` selalu `getAlgorithmsByCategory('classification')`.
- `src/features/objective/getAlgorithmOptions.ts`
  - hapus parameter `isRegression`;
  - kategori hanya `classification`;
  - hapus cabang `linear regression`/`svr` dari skor dan penjelasan; `logistic` tetap.
- `src/features/objective/components/spec-card/formatters.ts`
  - ganti `'Classification / Regression Metrics'` menjadi `'Classification Metrics'` atau `'Clustering Metrics'` sesuai step.
- `src/features/objective/components/ObjectiveInterview.tsx`
  - bila backend menolak spec (mis. regresi atau target kontinu), tampilkan pesan validasi sebagai balasan asisten yang dapat ditindaklanjuti;
  - jangan membungkusnya sebagai “kesalahan saat menghubungi AI Interviewer”.
- `src/features/objective/algorithmChange.service.ts`, `algorithmStrategy.ts`, dan `AlgorithmChangeModal.tsx`: audit agar tidak memilih kategori regresi.

### 3. Komponen evaluasi training

- `src/stores/pipeline/algorithmSlice.ts`: fallback rekomendasi tidak lagi memilih `Random Forest Regressor`; gunakan `Random Forest` untuk klasifikasi.
- `src/features/training/components/MetricCard.tsx`:
  - hapus `r2`, `mae`, `mse`, `rmse` dari daftar metrik persentase, ikon, dan deskripsi;
  - pertahankan `accuracy`, `precision`, `recall`, `f1`, `roc_auc`;
  - metrik tak dikenal tetap dirender generik agar hasil historis tidak crash.
- `src/features/training/components/ModelEvaluationDashboard.tsx`:
  - `primaryMetricKeys` hanya metrik klasifikasi;
  - hapus `r2`/`mae`/`mse`/`rmse` dari `metricTitles`.
- `src/features/training/components/ModelInfoSummary.tsx`:
  - badge memakai `taskType.label` dari deskriptor; hanya `Classification`.
- `src/features/training/components/PlotVisualizer.tsx` dan `ResultView.tsx`: audit agar tidak meminta plot residual/prediction-vs-actual.

### 4. Tes frontend

- `src/App.test.tsx`: fixture `problem_type: 'regression'` menjadi `'classification'` dengan target 2 nilai unik.
- `src/features/dataset-access/datasetReview.test.tsx`: fixture yang sama.
- `src/features/objective/components/ObjectiveInterview.test.tsx`: hapus skenario spec regresi; ganti dengan klasifikasi dan tambah kasus bahwa spec regresi dari AI tidak diteruskan.
- `src/features/objective/components/ObjectiveSpecCard.test.tsx` dan `.planning.test.tsx`: hapus ekspektasi regresi dan clustering.
- Tambah tes bahwa daftar algoritma dan opsi kandidat tidak memuat `Regressor`, `SVR`, `Ridge`, atau `Linear Regression`; `Logistic Regression` tetap ada.

### 5. Revisi benchmark

- `Tickets/TICK-940-Experience-Bench-Harness.md`:
  - manifest menjadi 50 dataset klasifikasi (bukan 100 dengan 50 regresi);
  - seed pass menjadi 10 template klasifikasi × 50 dataset = 500 evaluasi (sesuaikan lagi bila TICK-947 menambah template teks);
  - arm menjadi 3 kandidat × 50 dataset × 2 arm = 300 evaluasi;
  - penjelasan menjadi 1 pipeline per arm per dataset = 100;
  - acceptance criteria dan catatan teknis diperbarui; tidak ada dataset/template/arm regresi.
- `Tickets/TICK-942-Initial-Template-Catalog.md`:
  - katalog menjadi 10 template klasifikasi;
  - hapus 8 template regresi dan acceptance “tepat 10 klasifikasi dan 8 regresi”.
- `Tickets/TICK-947-Text-Step-Templates.md`: pastikan penambahan template teks dihitung di atas katalog klasifikasi; jangan menghidupkan kembali template regresi.
- `09-Roadmap.md` dan `11-Bug-Feature-Tracker.md`: perbarui deskripsi benchmark/experience memory yang masih menyebut RMSE atau arm regresi; tambahkan ADHOC-024 untuk pekerjaan ini bila belum ada.
- `10-Progress-Log.md`: catat keputusan dan hasil implementasi setelah tes lulus.
- `Decisions/00-Decision-Log.md`: catat keputusan “regresi dihapus, fokus klasifikasi”. Klaim non-inferioritas benchmark yang semula memakai RMSE harus diganti ke F1/klasifikasi.
- `File_Structure.md`: hapus entri `ai-reference/algorithms/regression/`; tidak ada file baru bila helper validasi tetap di `pipeline_semantics.rs`.

## Di Luar Ruang Lingkup

- Perubahan Python Engine (TICK-949-1).
- Perubahan Rust/prompt (TICK-949-2).
- Menghapus data sesi lama atau memigrasikan project lama.
- Mengubah desain visual di luar label dan metrik regresi.

## Acceptance Criteria

1. Tidak ada pilihan, badge, metrik, atau teks regresi di UI.
2. `AlgorithmCategory`, `AlgorithmType`, dan `ALGORITHMS` tidak memuat regresi; `logistic_regression` tetap.
3. `TrainingStrategy` dan `getAlgorithmOptions` hanya menawarkan klasifikasi.
4. Dashboard evaluasi hanya menampilkan metrik klasifikasi; `r2`/`mae`/`mse`/`rmse` tidak pernah muncul.
5. Fixture dan tes frontend tidak lagi memakai `problem_type: 'regression'`.
6. Tes membuktikan tidak ada nama regresor di daftar algoritma/kandidat.
7. TICK-940 dan TICK-942 direvisi ke klasifikasi-only dengan angka evaluasi yang konsisten.
8. `npm test` dan `npm run build` lulus.
9. `File_Structure.md` dan decision log diperbarui.

## Catatan Teknis

- Titik utama: `src/types/algorithms.ts`, `src/types/index.ts`, `useAlgorithmDraft.ts`, `TrainingStrategy.tsx`, `getAlgorithmOptions.ts`, `MetricCard.tsx`, `ModelEvaluationDashboard.tsx`, `ModelInfoSummary.tsx`.
- `ResultView.tsx` memiliki fallback metrik demo klasifikasi; jangan menambah fallback regresi.
- Urutan metrik dibaca dari `primaryMetricKeys` deskriptor; jangan mengeraskan cabang per jenis tugas di komponen.
- Data sesi lama dengan regresi tetap dapat dibaca sebagai string historis; UI harus menampilkan status tidak didukung, bukan crash.
- Jangan mengubah nama command Tauri.
- Angka benchmark di TICK-940 harus dihitung ulang bila TICK-947 menambah template teks; gunakan “jumlah template aktif × 50 dataset”, bukan angka hardcoded yang cepat basi.
