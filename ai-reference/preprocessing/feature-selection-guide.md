# Feature Selection Guide

## Tujuan
Mengurangi fitur redundant, noisy, atau terlalu banyak agar model lebih stabil, cepat, dan mudah dijelaskan.

## Kapan digunakan
- Jumlah fitur besar setelah encoding.
- Ada fitur konstan, duplikat, missing tinggi, atau korelasi sangat tinggi.
- Model overfit atau interpretasi fitur dibutuhkan.

## Teknik rekomendasi
- **Remove constant/quasi-constant features**.
- **Remove duplicate columns**.
- **High missing feature removal** jika informasi rendah dan bukan target.
- **Correlation filter** untuk numerik dengan korelasi sangat tinggi.
- **Mutual information / SelectKBest** untuk supervised selection.
- **Model-based importance** untuk tree/linear model, dengan validasi.

## Aturan keputusan
- Selalu buang fitur target dari kandidat fitur.
- Filter sederhana dulu sebelum metode model-based.
- Supervised selection harus fit pada train set saja.

## Urutan eksekusi
Setelah fitur numerik/kategorikal siap. Untuk training nyata, selection masuk pipeline/CV.

## Risiko/pantangan
- Feature selection pada full dataset sebelum split adalah leakage.
- Menghapus fitur korelatif tanpa cek domain bisa membuang sinyal penting.
- Importance dari satu model belum tentu berlaku untuk semua model.

## Relevansi JSON step
```json
{
  "step_type": "feature_selection",
  "recommended_technique": "remove constant and highly correlated features",
  "technique_reason": "Dataset memiliki fitur redundant yang dapat membuat model lebih lambat dan kurang stabil."
}
```
