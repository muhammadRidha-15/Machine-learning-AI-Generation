# Scaling & Normalization Guide

## Tujuan
Menyamakan skala fitur numerik agar algoritma berbasis jarak, margin, atau gradien bekerja lebih baik.

## Kapan digunakan
- Algoritma: linear/logistic regression, SVM, KNN, KMeans, PCA, neural-network-like model.
- Fitur numerik memiliki rentang nilai sangat berbeda.

## Teknik rekomendasi
- **StandardScaler**: default untuk linear model, SVM, PCA, KMeans.
- **MinMaxScaler**: bila butuh rentang tetap 0-1 atau fitur bounded.
- **RobustScaler**: numerik punya outlier besar.
- **Normalizer**: untuk skala per-sampel, jarang dipakai untuk tabular biasa.

## Aturan keputusan
- Tree-based model seperti Random Forest, XGBoost, LightGBM biasanya tidak perlu scaling.
- Jika outlier belum ditangani, RobustScaler lebih aman daripada StandardScaler.
- Scaling hanya untuk fitur numerik, bukan target kecuali kasus khusus regression transform.

## Urutan eksekusi
Setelah missing values dan encoding. Untuk pipeline training nyata, fit scaler hanya pada train set.

## Risiko/pantangan
- Scaling sebelum imputation bisa error karena NaN.
- Scaling semua kolom tanpa filter dapat merusak encoded category/ID.
- Fit scaler pada full dataset sebelum split adalah leakage.

## Relevansi JSON step
```json
{
  "step_type": "scaling",
  "recommended_technique": "standard scaling",
  "technique_reason": "Model berbasis jarak/margin sensitif terhadap perbedaan skala fitur numerik."
}
```
