---
id: preprocessing.text-vectorization
version: 1
owner: system
---

# Text Vectorization Guide (`text_vectorization`)

## Objective

Mengubah kolom teks bebas yang sudah dibersihkan menjadi fitur numerik berdimensi terbatas
menggunakan TF-IDF atau CountVectorizer, dengan `fit` hanya pada baris data latih.

## When to Use

- Profil dataset memiliki `text_cols` tidak kosong dan langkah `text_cleaning` sudah dijalankan.
- Step berada pada zona `post_split_feature` (stateful): **setelah** `split_data`,
  sebelum `train_test_data`.
- **Tidak** boleh ditempatkan sebelum `split_data` — vocabulary data uji akan bocor.

## Vectorizer Choice

| Kondisi | Teknik |
|---|---|
| `avg_words ≥ 3` dan `unique_ratio ≥ 0.3` | `TfidfVectorizer` (default) |
| `avg_words < 3` atau `empty_ratio ≥ 0.2` | `CountVectorizer` |
| Butuh interpretasi kata dominan | TF-IDF; inspeksi top fitur train-only |
| Dataset sangat kecil (< 500 baris) | TF-IDF dengan `max_features` 500–1000 |

## Objective Parameter Defaults

| Key | Type | Default | Range / Options |
|---|---|---|---|
| `max_features` | number | `2000` | min `100`, max `5000` (clamp di skrip) |
| `ngram_min` | number | `1` | `1`–`3` |
| `ngram_max` | number | `2` | `≥ ngram_min` |
| `min_df` | number | `2` | `1`–`10` |
| `lowercase` | boolean | `true` | — |
| `stop_words` | select | `"none"` | `none` / `english` / `indonesian` |

`max_features` default `2000` dan **maksimum keras 5000** agar dimensi fitur tidak meledak.
`ngram_range=(ngram_min, ngram_max)`: gunakan `(1, 2)` hanya bila `avg_words ≥ 5`.

## Anti-Leakage Contract

1. `is_train = df['split_set'] == 'train'`.
2. `vectorizer.fit(df.loc[is_train, text_col].fillna(""))` — **hanya** baris train.
3. `matrix = vectorizer.transform(df[text_col].fillna(""))` — transform seluruh baris.
4. **JANGAN** `fit`/`fit_transform` pada seluruh `df`.
5. **DILARANG** One-Hot Encoding / `pd.get_dummies` pada kolom teks mentah.

## Stopword Indonesia (daftar lokal eksplisit)

scikit-learn tidak menyediakan `stop_words='indonesian'`. Gunakan daftar lokal berikut
di dalam skrip; jangan meneruskan `"indonesian"` mentah ke `TfidfVectorizer`.

```python
STOPWORDS_ID = {
    "ada", "adalah", "adanya", "agar", "akan", "aku", "anda", "antara", "apa", "apakah",
    "atas", "atau", "bagi", "bahwa", "banyak", "bisa", "cara", "dalam", "dan", "dapat",
    "dari", "dengan", "di", "dia", "ini", "itu", "jadi", "jika", "juga", "karena", "kata",
    "ke", "kini", "kita", "lagi", "lebih", "mereka", "mungkin", "pada", "para", "saja",
    "sangat", "saya", "sebagai", "sebuah", "sudah", "tahun", "tidak", "untuk", "yang"
}
```

Stopword Inggris boleh memakai `from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS`.

## Code Example (TF-IDF, train-only fit)

```python
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer, ENGLISH_STOP_WORDS

text_col = "review"
text_cols = ["review"]
max_features = 2000
ngram_min, ngram_max = 1, 2
min_df = 2
lowercase = True
stop_words = "none"  # "none" | "english" | "indonesian"

# Salin STOPWORDS_ID dari bagian di atas.
STOPWORDS_ID = {"ada", "adalah", "agar", "akan", "aku", "anda", "antara", "apa", "apakah",
                "atas", "atau", "bagi", "bahwa", "banyak", "bisa", "dalam", "dan", "dari",
                "dengan", "di", "dia", "ini", "itu", "jadi", "jika", "juga", "karena",
                "kata", "ke", "kini", "kita", "lagi", "lebih", "mereka", "mungkin", "pada",
                "para", "saja", "sangat", "saya", "sebagai", "sudah", "tahun", "tidak",
                "untuk", "yang"}

resolved_stop_words = None
if stop_words == "indonesian":
    resolved_stop_words = sorted(STOPWORDS_ID)
elif stop_words == "english":
    resolved_stop_words = list(ENGLISH_STOP_WORDS)

max_features = max(100, min(int(max_features), 5000))
min_df = max(1, int(min_df))
ngram_range = (max(1, int(ngram_min)), max(int(ngram_min), int(ngram_max)))

is_train = df["split_set"] == "train"
series = df[text_col].astype("string").fillna("")

vectorizer = TfidfVectorizer(
    max_features=max_features,
    ngram_range=ngram_range,
    min_df=min_df,
    lowercase=lowercase,
    stop_words=resolved_stop_words,
)
vectorizer.fit(series.loc[is_train])
matrix = vectorizer.transform(series)

feature_names = vectorizer.get_feature_names_out()
prefix = "tfidf_" if not any(str(c).startswith("tfidf_") for c in df.columns) else f"{text_col}_tfidf_"
columns = [f"{prefix}{name}" for name in feature_names]
vectorized = pd.DataFrame(matrix.toarray(), index=df.index, columns=columns)

drop_cols = [c for c in text_cols if c in df.columns]
df = pd.concat([df.drop(columns=drop_cols), vectorized], axis=1)

print(f"Vektorisasi '{text_col}': {matrix.shape[0]} baris, {matrix.shape[1]} fitur (fit train-only).")
```

Alternatif `CountVectorizer`: ganti kelasnya dan pertahankan parameter yang sama:
`CountVectorizer(max_features=..., ngram_range=..., min_df=..., lowercase=..., stop_words=...)`.

Untuk beberapa kolom teks, ulangi blok di atas per kolom dan gunakan prefix berbeda
(`tfidf_<kolom>_<token>`) agar nama kolom tidak bentrok.

## Optional Diagnostic Plot (maks. 1 grafik)

Top-15 fitur TF-IDF berdasarkan rata-rata bobot **hanya pada baris `split_set == 'train'`**.
Read-only.

```python
import numpy as np
import matplotlib.pyplot as plt

train_matrix = vectorizer.transform(series.loc[is_train])
mean_scores = np.asarray(train_matrix.mean(axis=0)).ravel()
top_idx = mean_scores.argsort()[::-1][:15]

plt.figure(figsize=(7, 5))
plt.barh(feature_names[top_idx][::-1], mean_scores[top_idx][::-1])
plt.xlabel("Rata-rata bobot TF-IDF (train)")
plt.title(f"Top-15 fitur teks '{text_col}'")
plt.tight_layout()
plt.show()
plt.close()
```

## Risks and Pitfalls

- **`fit` pada seluruh data**: kebocoran vocabulary data uji; selalu `fit` pada `split_set == 'train'`.
- **Tanpa `max_features`**: ribuan kolom sparse, lambat dan rawan overfit; batas keras 5000.
- **`stop_words='indonesian'`**: error/bukan opsi scikit-learn; gunakan daftar lokal.
- **One-Hot pada teks mentah**: dimensi meledak dan makna kata hilang; dilarang.
- **Teks kosong/NaN**: selalu `astype("string").fillna("")` sebelum fit/transform.
- **Menghapus target/split_set**: target dan `split_set` wajib tetap ada setelah vektorisasi.
- **Nama kolom bentrok**: gunakan prefix aman dan pastikan belum dipakai kolom lama.
- **Bigram tanpa evaluasi**: `(1, 2)` menggandakan dimensi; pakai hanya untuk `avg_words ≥ 5`.
