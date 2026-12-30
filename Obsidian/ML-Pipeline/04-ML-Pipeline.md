# ML Pipeline — Alur Aktual

## Planning dua tahap

Upload CSV memicu profiling dataset dan Column Advisor melalui Python sidecar. Hasil advisor disimpan dalam session; kegagalan advisor dicatat sebagai warning saat upload, sedangkan `cmd_plan_pipeline` mensyaratkan hasil advisor tersedia.

`cmd_plan_pipeline` menjalankan dua panggilan AI berurutan:

1. **Step A — struktur:** merancang urutan dan jenis card pipeline dari profil dataset, target, objective, mode training, dan kandidat model.
2. **Step B — metode:** menerima struktur Step A beserta hasil Column Advisor dan profil; mengisi parameter teknis serta rekomendasi metode tiap langkah. Sistem mengisi fallback teknik/alasan bila respons tidak menyediakannya.

Untuk mode multi-model, kandidat masuk ke struktur rencana dan langkah `model_comparison` menerima daftar kandidat. Default klasifikasi: Random Forest, Logistic Regression, Gradient Boosting; regresi: Random Forest Regressor, Ridge, Gradient Boosting Regressor.

## Column Advisor

`python-engine/core/profiling.py:analyze_columns` menghasilkan tipe kolom (ID/datetime/numeric/categorical), missing ratio, statistik numerik, skewness, outlier ratio, distribusi, dan rekomendasi dengan alasan faktual. Skewness hanya dihitung dengan minimal tiga nilai; NaN/inf ditahan. Outlier memakai batas Tukey `Q1 - 1.5×IQR` dan `Q3 + 1.5×IQR`; `IQR == 0` tidak menghasilkan outlier palsu. Column Advisor deterministik, bukan keputusan LLM.

## Training dan evaluasi

- `trainer.py` menjadi facade; implementasi ekspor, CV, tuning, dan diagnostik berada di `trainer_export.py`, `trainer_cv.py`, `trainer_tuning.py`, `trainer_diagnostics.py`.
- Jalur multi-model membagi data menjadi `X_train`/`X_test` terlebih dahulu. Kandidat dibandingkan dengan 5-fold CV pada `X_train`; klasifikasi memakai `StratifiedKFold` jika distribusi kelas mendukung, selain itu `KFold`. Skor utama: accuracy (biner), weighted F1 (multikelas), atau R² (regresi). Error satu kandidat diisolasi.
- Model dengan mean CV terbaik dituning pada `X_train`, lalu dievaluasi sekali pada `X_test` yang tidak dipakai untuk seleksi. Balanced tuning memakai `RandomizedSearchCV` hingga 10 iterasi (dibatasi jumlah kombinasi); quick mode langsung fit. CV dan scoring mengikuti ukuran data/jenis target.
- Preprocessing numerik/kategorikal berada dalam sklearn `Pipeline` dan di-fit dalam fold untuk mencegah leakage. Ekspor menghasilkan standalone Python script dari pipeline terlatih; bukan gabungan script preprocessing yang ditulis pengguna.

## Matriks seleksi kandidat

| Problem | Kandidat default multi-model | Metrik seleksi CV |
|---|---|---|
| Klasifikasi biner | Random Forest Classifier, Logistic Regression, Gradient Boosting Classifier | Accuracy |
| Klasifikasi multikelas | Kandidat klasifikasi di atas | Weighted F1 |
| Regresi | Random Forest Regressor, Ridge Regression, Gradient Boosting Regressor | R² |

Mode single-model memakai algoritma yang dipilih; mode multi-model membandingkan kandidat yang dikonfigurasi. Daftar algoritma lengkap bersumber dari `python-engine/core/algorithm_registry.py`, bukan tabel statis di vault.

## Modul sumber

- Profiling/advisor: `python-engine/core/profiling.py`, `python-engine/routers/profiler.py`
- Planning: `src-tauri/src/commands/pipeline/planning.rs`, upload: `src-tauri/src/commands/pipeline/upload.rs`
- Training: `python-engine/core/trainer*.py`
