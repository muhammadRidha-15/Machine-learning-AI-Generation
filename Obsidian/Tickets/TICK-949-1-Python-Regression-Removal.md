# TICK-949-1 — Hapus Regresi dari Python Engine

**Status:** ✅ Selesai — commit `1afa9f3`; pytest 164 lulus  
**Prioritas:** High  
**Domain:** Python Profiling / Trainer / Diagnostics / Visualizer / Export  
**Tanggal dibuat:** 2026-12-03  
**Dependency:** TICK-949

## Tujuan

Menghapus seluruh jalur regresi di Python Engine dan memastikan setiap endpoint yang masih menerima `problem_type` non-klasifikasi gagal dengan pesan yang jelas.

> **Revisi (2026-12-05):** clustering dan anomaly detection ikut dihapus, bukan dipertahankan (DEC-049).

## Ruang Lingkup

### 1. Profiling — `python-engine/core/profiling.py`

- Ubah `detect_problem_type` agar hanya mengembalikan `"classification"` atau `None`.
- Target numerik dengan nilai unik tinggi dan rasio unik ≥ 0,05 mengembalikan `None`, bukan `"regression"`.
- Tambah konstanta bernama:
  - `MAX_CLASSIFICATION_UNIQUE = 20`
  - `MAX_CLASSIFICATION_UNIQUE_RATIO = 0.05`
- Perbarui docstring dan fixture `regression_df` di `python-engine/tests/test_profiling.py` menjadi target kontinu yang menghasilkan `None`.
- Pastikan `build_profile` tetap mengisi `problem_type` dan tidak menambah field baru.

### 2. Registry — `python-engine/core/algorithm_registry.py`

- Hapus import regresor: `LinearRegression`, `Ridge`, `Lasso`, `ElasticNet`, `RandomForestRegressor`, `GradientBoostingRegressor`, `DecisionTreeRegressor`, `SVR`, `KNeighborsRegressor`, `MLPRegressor`, serta varian XGBoost/LightGBM/CatBoost Regressor.
- Hapus `_REGRESSION_MAP` dan entri `mlpregressor` dari `_DEEP_LEARNING_MAP`.
- `get_model_class`:
  - tetap mendukung `clustering`, `unsupervised`, `anomaly_detection`, `anomaly`, dan `classification`;
  - `regression` mengembalikan `ValueError("Regresi tidak didukung...")`;
  - fallback global tidak mencari peta regresi.
- Pertahankan `logisticregression` dan `LogisticRegression` di peta klasifikasi.
- Tambah `python-engine/tests/test_algorithm_registry.py` (belum ada; `get_model_class` saat ini hanya dipakai tanpa tes langsung) dengan kasus: regresi ditolak, `Logistic Regression` tetap menghasilkan classifier, dan nama regresor tidak ditemukan.

### 3. Trainer — `python-engine/core/trainer.py` dan `trainer_cv.py`

- Hapus import dan daftar `SCALE_SENSITIVE_MODELS` untuk regresor.
- `train_model`:
  - jalankan `is_unsupervised_task` lebih dulu agar clustering/anomaly tetap bekerja;
  - setelah itu, hanya izinkan `classification`, `binary_classification`, dan `multiclass_classification`;
  - hapus cabang `pd.to_numeric` untuk target regresi dan jadikan `LabelEncoder` satu-satunya jalur supervised;
  - hapus perhitungan `is_classif` yang bercabang.
- `compare_and_train_models`:
  - hapus `DEFAULT_CANDIDATES["regression"]`;
  - tolak problem type non-klasifikasi (selain unsupervised yang tidak memakai fungsi ini);
  - selalu gunakan `StratifiedKFold` dan `f1_weighted`/`accuracy`; hapus `KFold` dan scoring `r2`.
- Pertahankan `_build_preprocessor` apa adanya; perubahan teks adalah TICK-946 dan tidak boleh dicampur.
- Tambah tes bahwa `train_model(problem_type="regression")` melempar `ValueError`, sedangkan klasifikasi dan clustering tetap lulus.

### 4. Diagnostik — `python-engine/core/trainer_diagnostics.py`

- Hapus import `r2_score`, `mean_absolute_error`, `mean_squared_error`.
- `compute_evaluation_metrics`:
  - pertahankan nama fungsi agar pemanggil tidak berubah;
  - hapus parameter `is_classification` dan cabang regresi;
  - hanya menghitung `accuracy`, `precision`, `recall`, `f1`, confusion matrix, dan ROC-AUC untuk biner.
- `generate_quality_warnings`: hapus `low_r2` dan `high_error`; pertahankan peringatan overfitting dan class imbalance.
- Perbarui pemanggil di `trainer.py` dan `trainer_cv.py`.

### 5. Visualizer — `python-engine/core/visualizer.py` dan router

- Hapus `plot_residuals`.
- `generate_all_plots` hanya membuat plot klasifikasi; untuk clustering/anomaly cukup feature importance bila tersedia, tanpa plot residual.
- Hapus `ResidualsRequest` dan endpoint `/residuals` di `python-engine/routers/visualizer.py`; pastikan tidak ada pemanggil frontend.
- Hapus tes `plot_residuals` dan tes `problem_type="regression"` di `python-engine/tests/test_visualizer.py`.

### 6. Ekspor — `python-engine/core/trainer_export.py`

- Hapus cabang metrik regresi (`r2_score`, MAE, MSE, RMSE) dan variabel `is_classif` yang tidak lagi bercabang.
- Selalu gunakan blok metrik klasifikasi dan `stratify=y`.
- Pastikan skrip hasil ekspor untuk klasifikasi identik secara fungsional dengan sebelumnya.

### 7. Parameter literals

- `python-engine/utils/parameter_literals.py`: hapus `RandomForestRegressor`, `GradientBoostingRegressor`, dan `DecisionTreeRegressor` dari whitelist parameter; pertahankan versi classifier.
- Pastikan tidak ada nama regresor yang masih lolos validasi parameter step.

### 8. Tes end-to-end

- `python-engine/tests/test_pipeline_regression.py` menguji dataset dengan target kontinu. Ubah menjadi klasifikasi biner (mis. `final_grade >= threshold` menjadi `lulus`/`tidak`) atau hapus bila cakupannya sudah tercakup tes lain. Jangan mempertahankan tes regresi.
- `python-engine/tests/test_trainer.py`: hapus fixture dan tes regresi; tambah tes penolakan regresi.
- `python-engine/tests/test_profiling.py`: target kontinu menghasilkan `None`.
- `python-engine/tests/test_algorithm_registry.py` (baru): regresi ditolak dengan pesan yang menyebut regresi; `Logistic Regression` tetap classifier; nama regresor tidak ditemukan.

## Di Luar Ruang Lingkup

- Mengubah preprocessing teks atau menambah TF-IDF (TICK-946).
- Mengubah metrik clustering/anomaly.
- Mengubah kontrak HTTP lain di sidecar.
- Menghapus dependensi scikit-learn yang masih dipakai classifier.

## Acceptance Criteria

1. `detect_problem_type` tidak pernah mengembalikan `"regression"`.
2. `get_model_class` menolak regresi dan tidak memiliki peta regresor.
3. `train_model` dan `compare_and_train_models` menolak regresi dengan pesan jelas.
4. Clustering/anomaly tetap berjalan dan tesnya lulus.
5. Tidak ada metrik atau plot regresi yang dihasilkan.
6. Ekspor klasifikasi tetap menghasilkan skrip yang dapat dijalankan.
7. Tidak ada regresor yang tersisa di import, map, atau daftar model.
8. `pytest python-engine/tests` lulus.

## Catatan Teknis

- Titik utama: `profiling.py:70-82`, `algorithm_registry.py:1-150`, `trainer.py:126-230`, `trainer_cv.py:23-105`, `trainer_diagnostics.py:127-166`, `visualizer.py:202-263`, `trainer_export.py:115-130`.
- `_train_unsupervised` memakai `pd.get_dummies`; jangan menyentuhnya dalam tiket ini.
- `LogisticRegression` tetap ada di `SCALE_SENSITIVE_MODELS` karena classifier linear masih perlu scaling.
- Jangan menambahkan fallback yang mengubah regresor menjadi classifier; lebih baik gagal jelas.
