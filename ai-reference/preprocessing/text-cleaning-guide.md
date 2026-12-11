---
id: preprocessing.text-cleaning
version: 1
owner: system
---

# Text Cleaning Guide (`text_cleaning`)

## Objective

Membersihkan kolom teks bebas (ulasan, komentar, deskripsi) menjadi teks yang konsisten
sebelum `split_data`, tanpa mengubah atau menghapus kolom target.

## When to Use

- Profil dataset memiliki `text_cols` tidak kosong (`dtypes = "text"`).
- Step berada pada zona `pre_split` (stateless, baris-per-baris): setelah `load_data`,
  sebelum `split_data`.
- Teks bebas perlu dinormalisasi sebelum vektorisasi (`text_vectorization`).
- **Bukan** pengganti `datetime_text`: kolom tanggal tetap ditangani step datetime/feature engineering.

## Cleaning Rules (Stateless)

Terapkan berurutan pada setiap kolom teks:

1. **Lowercase** (`lowercase = true`): `.str.lower()`.
2. **Hapus HTML tags**: `r"<[^>]+>"` → spasi.
3. **Hapus URL**: `r"https?://\S+|www\.\S+"` → spasi.
4. **Hapus mention**: `r"@\w+"` → spasi.
5. **Hapus hashtag**: `r"#\w+"` → spasi (simpan kata setelahnya bila diinginkan: `r"#"` saja).
6. **Hapus emoji/karakter non-teks**: `r"[^0-9a-zA-ZÀ-ÿ\s]"` → spasi.
7. **Normalisasi whitespace**: `r"\s+"` → satu spasi, lalu `.str.strip()`.
8. **Teks kosong/NaN**: `.fillna("")` setelah `.astype("string")`; baris tidak dihapus.
9. **Deduplikasi opsional** (`deduplicate = true`): buang baris dengan teks identik pada
   kolom teks (bukan baris target). Hanya untuk teks berulang (`unique_ratio` rendah).
10. **Stopword opsional** (`remove_stopwords = true`): bahasa dipilih lewat `stopword_language`.
    Tanpa stemming sebagai default.

> **WAJIB:** kolom target tidak boleh dihapus, di-rename, di-lowercase, atau difilter oleh step ini.
> `split_set` (bila sudah ada) juga tidak boleh dihapus.

## Stopword (deteksi bahasa, tanpa daftar mentah)

Jangan mengasumsikan bahasa teks. Deteksi dari sampel kolom (`sample`, `avg_words`, bahasa dominan),
lalu ambil stopword dari library yang terpasang:

- `stopwordsiso` (default terpasang, offline): `stopwordsiso.stopwords("id")`, `("en")`, atau list kode bahasa.
- Bila `stopwordsiso` tidak terpasang: `from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS`
  hanya untuk teks Inggris, selain itu tanpa stopword.
- **JANGAN** meneruskan `stop_words="indonesian"` ke scikit-learn; itu bukan opsi bawaannya.

```python
try:
    import stopwordsiso
    stopwords = stopwordsiso.stopwords("id")  # ganti sesuai bahasa terdeteksi
except ImportError:
    from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS
    stopwords = set(ENGLISH_STOP_WORDS)
```

Opsional (sebutkan ke user bila dipakai):

- `Sastrawi` (`PySastrawi`, default terpasang): stemming ringan hanya untuk teks Indonesia dan dataset
  kecil/menengah. `from Sastrawi.Stemmer.StemmerFactory import StemmerFactory`.
- `emoji` (opsional, pasang lewat Library Manager): hapus emoji sebelum regex bila kolom sarat emoji.
  `import emoji; text = text.map(emoji.replace_emoji)`.

## Code Example

```python
import pandas as pd

text_cols = ["review"]
lowercase = True
remove_stopwords = True
stopword_language = "none"  # "none" | "english" | "indonesian" (bahasa terdeteksi)
deduplicate = False
target_col = "sentiment"

stopword_code = {"english": "en", "indonesian": "id"}.get(stopword_language)
stopwords = set()
if stopword_code:
    try:
        import stopwordsiso
        stopwords = stopwordsiso.stopwords(stopword_code)
    except ImportError:
        if stopword_code == "en":
            from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS
            stopwords = set(ENGLISH_STOP_WORDS)

for col in [c for c in text_cols if c in df.columns and c != target_col]:
    text = df[col].astype("string").fillna("")
    text = text.str.replace(r"<[^>]+>", " ", regex=True)
    text = text.str.replace(r"https?://\S+|www\.\S+", " ", regex=True)
    text = text.str.replace(r"@\w+", " ", regex=True)
    text = text.str.replace(r"#\w+", " ", regex=True)
    text = text.str.replace(r"[^0-9a-zA-ZÀ-ÿ\s]", " ", regex=True)
    text = text.str.replace(r"\s+", " ", regex=True).str.strip()
    if lowercase:
        text = text.str.lower()
    if remove_stopwords and stopwords:
        text = text.apply(lambda value: " ".join(
            word for word in value.split() if word not in stopwords
        ))
    df[col] = text

if deduplicate and text_cols:
    present = [c for c in text_cols if c in df.columns]
    if present:
        df = df.drop_duplicates(subset=present).reset_index(drop=True)

print(f"Text cleaning selesai untuk {len([c for c in text_cols if c in df.columns])} kolom.")
print(f"Target '{target_col}' tetap ada: {target_col in df.columns}")
```

## Parameter Contract

| Key | Type | Default | Notes |
|---|---|---|---|
| `lowercase` | boolean | `true` | Turunkan semua huruf ke kecil. |
| `remove_stopwords` | boolean | `false` | Hapus stopword sesuai `stopword_language`. |
| `stopword_language` | select | `"none"` | `none` / `english` / `indonesian`; dijalankan lewat `stopwordsiso` sesuai bahasa terdeteksi. |
| `deduplicate` | boolean | `false` | Buang baris dengan teks identik; target tidak dihapus. |

## Optional Diagnostic Plot (maks. 1 grafik)

Read-only, dihitung sebelum & sesudah cleaning pada kolom teks pertama.

```python
import matplotlib.pyplot as plt

col = [c for c in text_cols if c in df.columns][0]
before_words = df[col].astype("string").fillna("").str.split().str.len()
# ... jalankan cleaning pada col ...
after_words = df[col].astype("string").fillna("").str.split().str.len()

plt.figure(figsize=(7, 4))
plt.hist(before_words, bins=20, alpha=0.5, label="sebelum")
plt.hist(after_words, bins=20, alpha=0.5, label="sesudah")
plt.xlabel("Jumlah kata per dokumen")
plt.ylabel("Frekuensi")
plt.title(f"Distribusi panjang teks '{col}'")
plt.legend()
plt.tight_layout()
plt.show()
plt.close()
```

## Risks and Pitfalls

- **Menghapus target**: step ini tidak boleh `drop`/rename/lowercase kolom target.
- **`stop_words='indonesian'` mentah**: bukan opsi scikit-learn; ambil stopword dari `stopwordsiso` (atau `ENGLISH_STOP_WORDS` untuk teks Inggris).
- **Stemming agresif**: `Sastrawi` hanya untuk teks Indonesia dan dataset kecil/menengah; default tanpa stemming.
- **Deduplikasi berlebihan**: pada teks pendek (`avg_words < 3`) bisa membuang banyak baris.
- **Mengosongkan baris**: `fillna("")` menjaga baris & target tetap utuh untuk split berikutnya.
- **Urutan salah**: `text_cleaning` harus `pre_split`; jangan letakkan setelah `split_data`.
