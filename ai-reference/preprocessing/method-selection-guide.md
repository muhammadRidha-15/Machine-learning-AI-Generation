# Master Method Selection Guide — Pipeline Planning Reference

> **Purpose:** Single source of truth untuk pemilihan teknik preprocessing dan model training berdasarkan karakteristik statistik dataset aktual.

---

## A. Missing Values Imputation

### Numerik
- **Mean Imputation**
  - Kondisi: `missing_ratio ≤ 40%` DAN `|skewness| < 1.0` (distribusi normal)
  - Alasan: Mean stabil untuk distribusi simetris, mengisi dengan rata-rata tidak distorsi.

- **Median Imputation**
  - Kondisi: `missing_ratio ≤ 40%` DAN (`|skewness| ≥ 1.0` ATAU `outlier_ratio ≥ 0.05`)
  - Alasan: Median robust terhadap outlier dan distribusi skewed/miring.

- **Drop Column**
  - Kondisi: `missing_ratio > 60%` DAN bukan kolom target/krusial
  - Alasan: Data terlalu sedikit untuk imputasi valid, risiko bias tinggi.

### Kategorikal
- **Most Frequent (Mode)**
  - Kondisi: `missing_ratio ≤ 40%`
  - Alasan: Mode menjaga distribusi kategori dominan.

- **Constant 'Missing'**
  - Kondisi: Missingness informatif (misal: survei "tidak menjawab" = sinyal valid)
  - Alasan: Menjaga informasi bahwa nilai kosong itu sendiri bermakna.

---

## B. Categorical Encoding

- **One-Hot Encoding**
  - Kondisi: `cardinality ≤ 10`
  - Alasan: Kardinalitas rendah tidak ledakkan dimensi fitur, menjaga interpretabilitas.

- **Target Encoding (Supervised)**
  - Kondisi: `cardinality > 10` DAN task supervised (ada kolom target)
  - Alasan: Mencegah curse of dimensionality, encoding berbasis target lebih efisien untuk kategori tinggi.

- **Frequency Encoding (Unsupervised)**
  - Kondisi: `cardinality > 10` DAN (task unsupervised ATAU target kontinu variansi tinggi)
  - Alasan: Alternatif target encoding untuk clustering atau kasus supervised kompleks.

- **Ordinal Encoding**
  - Kondisi: Kategori memiliki urutan natural (misal: "SD" < "SMP" < "SMA" < "S1")
  - Alasan: Menjaga informasi ranking implisit antar kategori.

---

## C. Feature Scaling

- **StandardScaler (z-score normalization)**
  - Kondisi: Model sensitif skala (Linear/Ridge/Lasso/Logistic/SVM/KNN/MLP) DAN `outlier_ratio < 0.05` DAN `|skewness| < 1.0`
  - Alasan: Mengubah fitur ke mean=0, std=1, cocok distribusi Gaussian dan model jarak Euclidean.

- **RobustScaler (IQR-based)**
  - Kondisi: Model sensitif skala DAN (`outlier_ratio ≥ 0.05` ATAU `|skewness| ≥ 1.0`)
  - Alasan: Menggunakan median dan IQR, lebih kebal outlier dari StandardScaler.

- **MinMaxScaler**
  - Kondisi: Fitur terikat rentang pasti (misal: rating 1-5, citra 0-255, probabilitas 0-1) ATAU neural network
  - Alasan: Normalisasi ke [0,1], cocok untuk bounded feature dan NN activation.

- **No Scaling / Passthrough**
  - Kondisi: Algoritma tree-based (Decision Tree, Random Forest, Gradient Boosting, XGBoost, LightGBM, CatBoost)
  - Alasan: Split pohon berbasis ranking threshold, tidak terpengaruh skala fitur.

---

## D. Outlier Handling

- **IQR Winsorization / Capping**
  - Kondisi: `outlier_ratio` antara 3% - 15% pada fitur numerik kontinu
  - Alasan: Cap nilai ekstrem ke batas IQR (Q1-1.5IQR, Q3+1.5IQR), cegah data loss vs removal.

- **Z-Score Filter (±3σ)**
  - Kondisi: Fitur dengan distribusi Gaussian simetris (`|skewness| < 0.5`)
  - Alasan: Hapus baris > 3 standar deviasi dari mean jika distribusi normal.

- **Isolation Forest**
  - Kondisi: Multi-dimensi anomaly detection (outlier tersebar di banyak fitur)
  - Alasan: Algoritma ensemble mendeteksi anomali multi-variate.

- **Skip Outlier Removal**
  - Kondisi: Task klasifikasi di mana nilai ekstrem = sinyal valid dari kelas minoritas (fraud detection, medical anomaly)
  - Alasan: Outlier mungkin merupakan observasi target yang penting, bukan noise.

---

## E. Class Balancing (Classification Only)

- **class_weight='balanced'**
  - Kondisi: Imbalance ratio 3:1 s/d 10:1
  - Alasan: Metode teraman tanpa sintesis data, penalti otomatis untuk kelas minoritas.

- **SMOTE (Synthetic Minority Oversampling)**
  - Kondisi: Kelas minoritas < 20% DAN dataset cukup besar (>500 rows)
  - Alasan: Sintesis data sintetis dari tetangga k-nearest, diterapkan HANYA pada train set setelah split.

- **RandomOverSampler**
  - Kondisi: Dataset sangat kecil (<200 rows), kelas minoritas sangat sedikit
  - Alasan: Duplikasi baris minoritas (tanpa sintesis), fallback SMOTE untuk data sangat kecil.

---

## F. Model Selection & Comparison Strategy

### Single Model Training
- Kondisi: User pilih algoritma spesifik, atau prototyping cepat
- Eksekusi: Latih 1 algoritma terpilih dengan hyperparameter default
- Output: 1 model terlatih

### Multi-Model Empirical Comparison (5-Fold CV)
- Kondisi: User ingin perbandingan empiris berbasis validasi silang, atau algoritma optimal tidak diketahui
- Kandidat Default:
  - **Klasifikasi:** `[Logistic Regression, Random Forest Classifier, Gradient Boosting Classifier]`
  - **Regresi:** `[Ridge, Random Forest Regressor, Gradient Boosting Regressor]`
- Strategi Cross-Validation:
  - Klasifikasi: `StratifiedKFold(n_splits=5)` dengan metrik `f1_weighted` atau `accuracy`
  - Regresi: `KFold(n_splits=5)` dengan metrik `r2` atau `neg_mean_squared_error`
- **Zero Leakage Contract:**
  - Setiap kandidat model dievaluasi bersama pipeline preprocessing mandiri di dalam training fold
  - Transformasi (encoder, scaler) di-fit HANYA pada train fold, transform pada validation fold
  - Tidak ada informasi dari validation fold bocor ke training fold
- Output: Tabel perbandingan skor CV per model, pilih pemenang dengan skor tertinggi

---

## G. Evaluation Metrics

### Classification
- **Balanced Dataset:** `accuracy`, `precision`, `recall`, `f1_score`
- **Imbalanced Dataset:** `f1_weighted`, `roc_auc`, `precision_recall_auc`
- Visualisasi: Confusion Matrix, ROC Curve, Feature Importance

### Regression
- **Primary Metrics:** `r2` (R-squared), `mean_squared_error`, `mean_absolute_error`
- Visualisasi: Residuals Plot, Prediction vs Actual, Feature Importance

### Clustering
- **Cohesion & Separation:** `silhouette_score`, `calinski_harabasz_score`, `davies_bouldin_score`
- Visualisasi: Cluster Scatter (PCA/t-SNE projection), Silhouette Analysis

---

## H. Step Type Wajib (Mandatory Pipeline Steps)

Pipeline HARUS menyertakan step-step berikut (selain preprocessing opsional):

1. **`load_data`** - Membaca CSV awal ke DataFrame
2. **`drop_columns`** - Buang kolom ID/irrelevant (jika ada)
3. **`split_data`** - Tandai train/test index (80/20) SEBELUM transformasi (cegah leakage)
4. **`train_test_data`** - Ekstraksi X_train, X_test, y_train, y_test
5. **`training`** - Pelatihan model (atau `model_comparison` jika mode multi-model)
6. **`evaluation`** - Hitung metrik dan plot
7. **`download_model`** - Simpan model terlatih (.joblib)

Urutan logis preprocessing (opsional):
- **Feature Engineering** → SEBELUM `split_data` (misal: datetime parts, binarization)
- **Imputation, Encoding, Scaling, Outlier** → SETELAH `split_data`, SEBELUM `train_test_data`
- **Class Balancing (SMOTE)** → SETELAH `train_test_data`, fit HANYA pada train set

---

## I. Multi-Model Mode Flag

Jika `training_mode == "multi"`:
- Sisipkan step `model_comparison` (tipe: `model_comparison`) SEBELUM/menggantikan step `training`
- Step `model_comparison` berisi logik 5-Fold CV dengan kandidat model sesuai problem type
- Pemenang CV menjadi `best_model` yang dipakai untuk evaluasi final dan export

Jika `training_mode == "single"`:
- Step `training` tetap single model fit
- Tidak ada `model_comparison`

---

**Catatan Akhir:**
Panduan ini dibaca oleh AI Step B (Method Alignment) setelah AI Step A menentukan daftar step type. Setiap rekomendasi HARUS mengutip nilai statistik spesifik dari `ColumnAdvisorResult` sebagai justifikasi (misal: "Kolom 'age' memiliki skewness=2.3 dan outlier_ratio=0.12, maka gunakan RobustScaler").
