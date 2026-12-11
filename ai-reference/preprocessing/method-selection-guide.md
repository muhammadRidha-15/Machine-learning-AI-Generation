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

## J. Text Cleaning & Text Vectorization (Free Text Columns)

> Berlaku hanya bila profil dataset memiliki `text_cols` tidak kosong. Kolom teks bebas dikenali profiler dengan `dtypes = "text"` dan agregat `avg_chars`, `avg_words`, `unique_ratio`, `empty_ratio`.

### Text Cleaning (`text_cleaning`, stateless `pre_split`)

- **Normalisasi Dasar (selalu)**
  - Kondisi: setiap kolom pada `text_cols`
  - Alasan: lowercase, hapus HTML/URL/mention/hashtag/emoji, dan rapikan whitespace membuat vocabulary konsisten tanpa menyentuh target.

- **Stopword Removal Bahasa Indonesia/Inggris**
  - Kondisi: `avg_words ≥ 5` DAN bahasa teks dominan Indonesia atau Inggris
  - Alasan: kata fungsi frekuensi tinggi tidak membedakan kelas; daftar stopword Indonesia harus lokal (scikit-learn tidak menyediakan `indonesian`).

- **Deduplikasi Teks (`deduplicate`)**
  - Kondisi: `unique_ratio < 0.6` DAN `avg_words ≥ 3` (teks panjang berulang, mis. ulasan duplikat)
  - Alasan: baris teks identik menambah bobot palsu pada TF-IDF; hindari deduplikasi untuk teks pendek karena bisa membuang banyak baris.

- **Tanpa Stemming (default)**
  - Kondisi: seluruh dataset
  - Alasan: stemming Indonesia agresif dan menambah dependency; default aman adalah tanpa stemming.

### Text Vectorization (`text_vectorization`, stateful `post_split_feature`)

- **TF-IDF (`TfidfVectorizer`)**
  - Kondisi: `avg_words ≥ 3` DAN `unique_ratio ≥ 0.3`
  - Alasan: pembobotan IDF menurunkan kata umum dan menyorot kata pembeda kelas; default utama untuk teks bebas.

- **CountVectorizer**
  - Kondisi: `avg_words < 3` ATAU `empty_ratio ≥ 0.2` (teks sangat pendek/sparse)
  - Alasan: frekuensi mentah cukup ketika dokumen hampir tidak memiliki konteks kata.

- **`max_features`**
  - Kondisi: default `2000`; naik ke `3000`–`5000` hanya bila `avg_words ≥ 20` DAN jumlah baris besar; turun ke `500`–`1000` (minimum `100`) bila baris < 1000
  - Alasan: membatasi dimensi fitur agar model tetap cepat dan tidak overfit. Batas keras `5000`.

- **`ngram_range = (ngram_min, ngram_max)`**
  - Kondisi: `(1, 2)` bila `avg_words ≥ 5` DAN `unique_ratio ≥ 0.4`; selain itu `(1, 1)`
  - Alasan: bigram menangkap negasi/frasa ("tidak bagus") tetapi menggandakan dimensi; teks pendek cukup unigram.

- **`min_df`**
  - Kondisi: `2` bila jumlah baris ≥ 500; `1` untuk dataset kecil
  - Alasan: membuang token yang hanya muncul sekali (noise) pada dataset besar.

- **`stop_words`**
  - Kondisi: `none` bila `avg_words < 5`; `indonesian` (daftar lokal) atau `english` bila `avg_words ≥ 5`
  - Alasan: stopword harus cocok bahasa teks; daftar Indonesia disediakan lokal dan tidak diteruskan mentah ke `TfidfVectorizer`.

- **Kontrak Anti-Leakage**
  - Kondisi: seluruh vektorisasi
  - Alasan: `fit` hanya pada `df['split_set'] == 'train'`, lalu `transform` seluruh baris; vocabulary data uji tidak boleh masuk. One-Hot Encoding / `pd.get_dummies` pada kolom teks mentah dilarang.

---

## K. Data Labeling (Target Baru dari Aturan Lokal)

> Berlaku hanya bila `target_label_transform` aktif atau profil dataset belum memiliki kolom target klasifikasi. `data_labeling` berjalan di zona `pre_split`, setelah `text_cleaning` dan sebelum `split_data`.

### Threshold / Binning Numerik (`binary_threshold`)
- **Kondisi:** kolom numerik/ordinal (mis. `rating`, `score`, `usia`) yang maknanya bisa dikelompokkan menjadi kelas.
- **Alasan:** ambang deterministik memetakan nilai ke kelas target baru (`np.where`, `np.select`, `pd.cut`). Kolom sumber numerik yang menjadi rumus label **wajib dibuang** setelah labeling agar model tidak menghafal kolom tersebut (target leakage).

### Value Mapping
- **Kondisi:** kolom kategorikal/ordinal lama yang perlu dipetakan ke nama kelas baru (mis. `{"ya": "positif", "tidak": "negatif"}`).
- **Alasan:** `Series.map`/`replace` eksplisit lebih aman daripada menebak; nilai tak dikenal memakai kelas default/fallback. Kolom sumber kategori dibuang setelah mapping bila menjadi identitas label.

### Keyword / Regex Rules (`keyword_rules`)
- **Kondisi:** kolom teks bebas tanpa label (komentar, ulasan, keluhan).
- **Alasan:** `.str.contains`/`re` per kelas cepat dan dapat diaudit; sediakan kelas default (mis. `netral`) bila tidak ada kata kunci cocok. Kolom teks **tetap dipertahankan** untuk `text_vectorization`, label bersifat pseudo-label/weak label.

### Lexicon Sentimen Offline (`lexicon_sentiment`)
- **Kondisi:** teks opini Bahasa Inggris (vaderSentiment) atau Indonesia (kamus polaritas + negasi lokal).
- **Alasan:** skor polaritas offline 0 token AI. Inggris: `SentimentIntensityAnalyzer().polarity_scores(text)["compound"]` dengan ambang `≥ 0.05` positif, `≤ -0.05` negatif, selain itu netral. Indonesia: kamus polaritas ringkas + penanganan negasi (`tidak`, `bukan`, `kurang`) membalik polaritas kata berikutnya sebelum dijumlahkan; tanpa akses jaringan.

### Kontrak Wajib Data Labeling
- Konversi label ke string/kategori stabil; cek `df[target].isna().sum() == 0` dan `df[target].nunique() >= 2`; jika hanya 1 kelas, `raise ValueError` yang meminta menyesuaikan threshold/kata kunci sebelum `split_data`.
- Cetak distribusi kelas dan buat 1 grafik inline bar chart jumlah sampel per kelas (`plt.tight_layout(); plt.show(); plt.close()`, READ-ONLY).
- Catat transparan bahwa label adalah hasil rule/lexicon auto-labeling (pseudo-label), bukan anotasi manual manusia.
- Kolom teks bebas tetap dipertahankan; kolom numerik deterministik yang menjadi rumus label dibuang (anti-leakage). Jangan memakai statistik data uji untuk labeling.

---

**Catatan Akhir:**
Panduan ini dibaca oleh AI Step B (Method Alignment) setelah AI Step A menentukan daftar step type. Setiap rekomendasi HARUS mengutip nilai statistik spesifik dari `ColumnAdvisorResult` sebagai justifikasi (misal: "Kolom 'age' memiliki skewness=2.3 dan outlier_ratio=0.12, maka gunakan RobustScaler").
