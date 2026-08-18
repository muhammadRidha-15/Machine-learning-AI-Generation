# Missing Values Guide

## Tujuan
Menangani nilai kosong agar algoritma ML dapat berjalan stabil tanpa NaN/null yang tidak didukung banyak estimator.

## Kapan digunakan
- Ada missing value pada fitur numerik atau kategorikal.
- Dilakukan sebelum scaling, encoding, feature selection, dan training.

## Teknik rekomendasi
- **Median imputation**: default aman untuk numerik skewed atau ada outlier.
- **Mean imputation**: hanya untuk numerik yang relatif normal dan outlier rendah.
- **Most frequent imputation**: untuk kategorikal atau numerik diskrit.
- **Constant/Unknown fill**: untuk kategorikal jika missing punya makna bisnis.
- **Drop column**: hanya jika missing sangat tinggi, kolom bukan target, dan informasi rendah.
- **Drop rows**: hanya jika proporsi baris terdampak sangat kecil dan tidak bias.

## Aturan keputusan
- Tidak ada missing value -> jangan tambahkan step ini.
- Missing numerik <= 40% -> median biasanya paling robust.
- Missing kategorikal <= 40% -> `most_frequent` atau `Unknown`.
- Missing > 60% -> pertimbangkan drop kolom, bukan target.
- Target column tidak boleh dihapus/diimpute sebagai fitur tanpa alasan eksplisit.

## Urutan eksekusi
Pertama setelah target dipisahkan. Encoding/scaling sebaiknya menunggu missing value bersih.

## Risiko/pantangan
- Impute sebelum train/test split pada pipeline training bisa menyebabkan data leakage.
- Mean imputation pada data skewed bisa menggeser distribusi.
- Drop rows besar-besaran bisa mengubah distribusi kelas.

## Relevansi JSON step
```json
{
  "step_type": "missing_values",
  "recommended_technique": "median imputation",
  "technique_reason": "Kolom numerik memiliki missing value dan median lebih tahan terhadap outlier."
}
```
