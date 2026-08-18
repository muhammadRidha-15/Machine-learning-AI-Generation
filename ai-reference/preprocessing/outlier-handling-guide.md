# Outlier Handling Guide

## Tujuan
Mengurangi dampak nilai ekstrem yang bisa merusak imputation, scaling, model linear, atau statistik fitur.

## Kapan digunakan
- Ada nilai numerik ekstrem berdasarkan IQR, z-score, domain bounds, atau profil distribusi.
- Outlier tidak merepresentasikan kasus penting yang valid.

## Teknik rekomendasi
- **IQR rule**: deteksi nilai di luar Q1 - 1.5*IQR dan Q3 + 1.5*IQR.
- **Z-score**: untuk distribusi mendekati normal.
- **Winsorization/capping**: pilihan aman untuk membatasi nilai ekstrem.
- **Domain bounds**: aturan bisnis, misalnya umur tidak mungkin negatif.
- **Row filtering**: hanya jika outlier jelas error dan proporsinya kecil.

## Aturan keputusan
- Prefer capping/winsorization sebelum drop rows.
- Jangan hapus banyak data tanpa guard dan alasan kuat.
- Untuk anomaly detection, outlier adalah sinyal; jangan dibersihkan sembarangan.

## Urutan eksekusi
Setelah missing values. Bisa sebelum scaling agar scaler tidak terpengaruh ekstrem.

## Risiko/pantangan
- Outlier valid bisa berisi informasi penting.
- Drop rows dapat mengubah distribusi target/class.
- Z-score buruk untuk distribusi sangat skewed.

## Relevansi JSON step
```json
{
  "step_type": "outlier_removal",
  "recommended_technique": "IQR capping",
  "technique_reason": "Capping lebih aman daripada menghapus banyak baris bernilai ekstrem."
}
```
