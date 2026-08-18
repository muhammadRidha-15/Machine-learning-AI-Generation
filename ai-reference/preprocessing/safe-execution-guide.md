# Safe Execution Guide

## Tujuan
Memastikan kode Python hasil AI aman dijalankan di sidecar, tidak mengakses resource berbahaya, dan tetap mengembalikan pandas DataFrame `df`.

## Kapan digunakan
- Setiap AI menghasilkan kode preprocessing.
- Saat custom step dari user diterjemahkan menjadi Python.

## Library yang boleh
- `pandas`, `numpy`, `sklearn`, `scipy`, `matplotlib`, `seaborn`, `math`, `json`, `warnings`.

## Yang dilarang
- Modul/akses: `os`, `sys`, `subprocess`, `socket`, `urllib`, `requests`, `pickle`.
- Fungsi berisiko: `open()`, `exec()`, `eval()`.
- Akses disk/network tanpa izin eksplisit.

## Aturan eksekusi
- Input `df` sudah ada di memory dan output harus assign kembali ke `df`.
- Jangan hapus target column kecuali user jelas meminta dan aman.
- Preserve index dan nama kolom saat memakai transformer sklearn.
- Gunakan assignment bersih, hindari `SettingWithCopyWarning`.
- Tangani missing values sebelum scaling/modeling.
- One-hot encoder harus aman untuk kategori baru (`handle_unknown="ignore"`).

## Urutan eksekusi
Menjadi guard untuk semua step, bukan step preprocessing terpisah.

## Risiko/pantangan
- Kode yang membaca/menulis file dapat merusak reproducibility dan keamanan.
- Output bukan DataFrame akan memutus pipeline UI.
- Dense one-hot high-cardinality bisa membuat memory meledak.

## Relevansi JSON step
```json
{
  "explanation": "Kode menjaga df tetap DataFrame dan tidak mengakses disk/network.",
  "code": "# kode Python aman tanpa markdown"
}
```
