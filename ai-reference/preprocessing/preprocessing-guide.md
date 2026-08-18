# Preprocessing Knowledge Base

Panduan ini menjadi indeks utama best practice preprocessing untuk MLFlow Studio. Prompt AI dapat memakai folder ini sebagai knowledge base saat merencanakan atau menjalankan pipeline preprocessing, tetapi file ini belum otomatis dimuat oleh prompt loader.

## Urutan preprocessing yang direkomendasikan

1. **Data splitting & leakage guard** — tentukan target, pisahkan fitur, dan cegah target leakage.
2. **Missing values** — tangani nilai kosong sebelum transformasi lain.
3. **Datetime & text basics** — parse tipe khusus sebelum encoding/scaling.
4. **Categorical encoding** — ubah kategori menjadi representasi numerik yang sesuai.
5. **Feature engineering** — buat fitur turunan yang jelas manfaatnya.
6. **Outlier handling** — cap/filter outlier dengan guard agar tidak merusak data.
7. **Scaling/normalization** — hanya bila algoritma membutuhkannya.
8. **Class balancing** — hanya untuk klasifikasi dan hanya pada data train.
9. **Feature selection** — pilih fitur setelah fitur bersih dan representatif.
10. **Safe execution** — semua kode harus aman, in-memory, dan menjaga DataFrame `df`.

## Kategori

| Kategori | File | Dipakai ketika |
|---|---|---|
| Missing values | `missing-values-guide.md` | Ada NaN/null/kosong pada fitur. |
| Categorical encoding | `categorical-encoding-guide.md` | Ada kolom object/category/string. |
| Scaling & normalization | `scaling-normalization-guide.md` | Algoritma sensitif skala atau distribusi. |
| Outlier handling | `outlier-handling-guide.md` | Ada nilai ekstrem/anomali numerik. |
| Feature engineering | `feature-engineering-guide.md` | Butuh fitur turunan dari kolom yang ada. |
| Feature selection | `feature-selection-guide.md` | Fitur terlalu banyak, redundant, atau noisy. |
| Dimensionality reduction | `dimensionality-reduction-guide.md` | Fitur sangat banyak / multicollinear, ingin diproyeksi ke dimensi rendah (misal: PCA). |
| Class balancing | `class-balancing-guide.md` | Target klasifikasi tidak seimbang. |
| Data splitting & leakage | `data-splitting-leakage-guide.md` | Sebelum fit transformer/model. |
| Datetime & text | `datetime-text-guide.md` | Ada tanggal, waktu, teks bebas, atau ID-like text. |
| Safe execution | `safe-execution-guide.md` | Saat AI menghasilkan kode Python. |

## Prinsip umum

- Jangan preprocessing kolom target sebagai fitur.
- Fit transformer hanya pada train set untuk pipeline training nyata.
- Pilih teknik paling sederhana yang cukup menjawab kondisi profil dataset.
- Hindari transformasi mahal pada dataset besar kecuali manfaatnya jelas.
- Jelaskan alasan berbasis profil nyata: missing ratio, unique count, skew, outlier, imbalance, dan tipe problem.
