# Merge Data Guide — Best Practices & Safe Code Generation

Panduan AI untuk menghasilkan kode penggabungan dataset (Multi-File Ingestion) yang aman, cepat, dan tidak merusak skema data.

---

## 1. Aturan Emas Merge

1. **Jaga Variabel Utama (`df`):** Selalu assign hasil merge kembali ke `df` agar step-step berikutnya bekerja pada dataset gabungan.
2. **Hindari Duplicate Column Suffix Explosion:** Pastikan menentukan `on` (join keys) yang eksplisit, atau hapus kolom duplikat yang tidak diperlukan sebelum merge.
3. **Pilih Strategy Join yang Tepat:**
   - **`inner` / `left` join:** Umumnya paling aman untuk menjaga integritas baris tanpa menambah nilai `NaN` tak terduga.
   - **`concat`:** Gunakan `pd.concat([df, df2], axis=1)` jika kedua dataset mempunyai indeks berurutan yang identik atau `axis=0` jika menggabungkan baris tambahan.
4. **Idempotensi Script:** Selalu periksa apakah kolom target atau join key ada sebelum mengeksekusi merge.

---

## 2. Contoh Template Kode Safe

### Kasus A: Inner / Left Merge berdasarkan Join Key
```python
import pandas as pd

# Pastikan join key ada di kedua dataframe
common_cols = list(set(df.columns).intersection(set(df2.columns)))

if common_cols:
    df = pd.merge(df, df2, on=common_cols[0], how='inner')
    print(f"Merge berhasil berdasarkan kolom '{common_cols[0]}'. Shape baru: {df.shape}")
else:
    # Fallback concat horizontal jika tidak ada kolom sama
    df = pd.concat([df.reset_index(drop=True), df2.reset_index(drop=True)], axis=1)
    print(f"Merge fallback concat horizontal. Shape baru: {df.shape}")
```

---

## 3. Output Logging Wajib

Tampilkan statistik singkat hasil merge:
```python
print(f"Hasil Merge: {df.shape[0]} baris × {df.shape[1]} kolom")
```
