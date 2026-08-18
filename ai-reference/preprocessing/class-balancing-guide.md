# Class Balancing Guide

## Tujuan
Mengatasi target klasifikasi tidak seimbang agar model tidak hanya memprediksi kelas mayoritas.

## Kapan digunakan
- Problem type adalah classification.
- Distribusi kelas target timpang, misalnya minoritas jauh lebih kecil dari mayoritas.

## Teknik rekomendasi
- **class_weight="balanced"**: pilihan awal aman untuk banyak model klasifikasi.
- **Random undersampling**: dataset besar dan mayoritas terlalu dominan.
- **Random oversampling**: baseline sederhana untuk minoritas kecil.
- **SMOTE**: hanya pada train set dan fitur sudah numerik-ready.
- **Evaluation metrics**: gunakan F1, recall, precision, ROC-AUC/PR-AUC sesuai kasus.

## Aturan keputusan
- Tidak digunakan untuk regression, clustering, atau time-series forecasting biasa.
- Balancing tidak boleh diterapkan pada test set.
- SMOTE setelah split, setelah encoding, dan biasanya setelah imputation.

## Urutan eksekusi
Setelah split dan fitur train siap. Sebelum fit model pada train set.

## Risiko/pantangan
- SMOTE pada fitur kategorikal mentah tidak valid.
- Oversampling sebelum split membuat duplikat bocor ke test set.
- Accuracy bisa menipu pada dataset imbalance.

## Relevansi JSON step
```json
{
  "step_type": "class_balancing",
  "recommended_technique": "class_weight balanced",
  "technique_reason": "Target klasifikasi tidak seimbang dan class_weight lebih aman sebagai langkah awal."
}
```
