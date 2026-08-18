# Feature Engineering Guide

## Tujuan
Membuat fitur turunan yang lebih informatif dari kolom asli agar model lebih mudah menangkap pola.

## Kapan digunakan
- Ada datetime, rasio bisnis, teks sederhana, fitur skewed, atau kombinasi fitur yang bermakna.
- Profil dataset menunjukkan kolom mentah belum cukup representatif.

## Teknik rekomendasi
- **Datetime parts**: tahun, bulan, hari, day-of-week, weekend, hour.
- **Ratio/difference features**: misalnya pendapatan per transaksi, selisih tanggal.
- **Binning**: kelompok umur/rentang harga bila masuk akal.
- **Log transform**: numerik positif yang sangat skewed.
- **Interaction features**: hanya jika ada alasan domain.
- **Aggregate features**: group-level stats, tetapi harus train-only untuk mencegah leakage.

## Aturan keputusan
- Buat fitur yang bisa dijelaskan kepada user non-programmer.
- Jangan membuat banyak fitur spekulatif tanpa sinyal dari profil.
- Raw ID biasanya tidak dipakai sebagai fitur; ekstrak pola jika ada makna.

## Urutan eksekusi
Setelah missing values dan parsing tipe khusus. Sebelum feature selection.

## Risiko/pantangan
- Target leakage dari fitur yang memakai informasi masa depan/target.
- Log transform membutuhkan nilai positif; gunakan guard untuk nol/negatif.
- Interaction berlebihan menambah noise dan kompleksitas.

## Relevansi JSON step
```json
{
  "step_type": "feature_engineering",
  "recommended_technique": "datetime feature extraction",
  "technique_reason": "Kolom tanggal dapat diubah menjadi bulan dan hari dalam minggu yang lebih mudah dipakai model."
}
```
