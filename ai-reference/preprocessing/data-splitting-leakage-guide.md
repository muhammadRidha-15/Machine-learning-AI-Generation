# Data Splitting & Leakage Guide

## Tujuan
Mencegah data leakage: informasi dari test/validasi atau target ikut memengaruhi preprocessing/training.

## Kapan digunakan
- Sebelum fit imputer, encoder, scaler, feature selector, sampler, dan model.
- Saat target column sudah diketahui.

## Teknik rekomendasi
- **Train/test split** untuk tabular biasa.
- **Stratified split** untuk classification dengan imbalance.
- **Chronological split** untuk time-series; jangan shuffle.
- **Pipeline/ColumnTransformer** agar fit-transform konsisten dan train-only.
- **Cross-validation** untuk validasi robust.

## Aturan keputusan
- Pisahkan `X` dan `y`; target tidak ikut preprocessing fitur.
- Fit transformer hanya pada `X_train`; transform `X_valid/X_test` memakai transformer yang sama.
- Time-series memakai urutan waktu, bukan random split.

## Urutan eksekusi
Konsep ini harus mengawal semua step. Pada UI step-by-step eksploratif, tetap beri peringatan jika transformasi memakai seluruh dataset.

## Risiko/pantangan
- Imputer/scaler/encoder fit pada full dataset menaikkan skor palsu.
- Feature selection supervised sebelum split adalah leakage.
- Menggunakan kolom masa depan atau hasil setelah target terjadi adalah leakage.

## Relevansi JSON step
```json
{
  "leakage_guard": "Fit imputer/encoder/scaler hanya pada train set dan jangan sertakan target sebagai fitur."
}
```
