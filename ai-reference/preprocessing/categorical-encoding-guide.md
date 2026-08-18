# Categorical Encoding Guide

## Tujuan
Mengubah fitur kategorikal menjadi representasi numerik yang bisa dipakai algoritma ML.

## Kapan digunakan
- Ada kolom `object`, `string`, atau `category` pada fitur.
- Setelah missing value kategorikal ditangani.

## Teknik rekomendasi
- **One-hot encoding**: nominal low-cardinality tanpa urutan alami.
- **Ordinal encoding**: hanya jika kategori punya urutan nyata, seperti rendah/sedang/tinggi.
- **Frequency/count encoding**: high-cardinality, agar tidak meledakkan jumlah kolom.
- **Rare category grouping**: gabungkan kategori sangat jarang menjadi `Other`.
- **Target encoding**: hanya dengan cross-validation/fit train-only karena leakage risk tinggi.

## Aturan keputusan
- Unique rendah (sekitar <= 10-20) dan nominal -> one-hot.
- Ada urutan domain jelas -> ordinal.
- Unique sangat tinggi -> jangan langsung one-hot; pakai grouping/frequency.
- Untuk produksi/prediksi, encoder harus aman terhadap kategori baru (`handle_unknown="ignore"`).

## Urutan eksekusi
Setelah missing values, sebelum model training. Scaling biasanya tidak perlu untuk kolom one-hot pada tree model.

## Risiko/pantangan
- Label encoding nominal dapat menciptakan urutan palsu, buruk untuk linear/SVM/KNN.
- One-hot pada high-cardinality bisa membuat dataset sangat besar.
- Target encoding tanpa train-only/CV adalah leakage.

## Relevansi JSON step
```json
{
  "step_type": "encoding",
  "recommended_technique": "one-hot encoding",
  "technique_reason": "Kolom kategorikal nominal memiliki jumlah kategori rendah."
}
```
