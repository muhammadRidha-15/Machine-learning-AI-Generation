---
id: preprocessing.data-labeling
version: 1
owner: system
---

# Data Labeling Guide (`data_labeling`)

## Objective

Membuat atau memperbarui kolom `target_column` klasifikasi secara **lokal dan deterministik**
(0 token AI per baris, tanpa internet) dari aturan yang disepakati user, untuk dataset CSV yang
belum punya label atau butuh transformasi label. Step ini berjalan pada zona `pre_split`:
setelah `load_data` dan `text_cleaning` (bila ada), **selalu sebelum `split_data`**, sehingga
label sudah ada saat stratified split.

## Kontrak Wajib

- Operasikan pada `target_column` dari ObjectiveSpec; jangan memakai kolom teks/fitur mentah
  sebagai target.
- Label harus berisi minimal 2 kelas dan tanpa nilai kosong:
  `if df[target].isna().any(): raise ValueError(...)`;
  `if df[target].nunique() < 2: raise ValueError("Label hanya 1 kelas; sesuaikan threshold/kata kunci")`.
- Konversi label ke `str`/`category` stabil (mis. `.astype(str).str.strip().str.lower()` bila kelas
  disepakati huruf kecil) agar `LabelEncoder` konsisten di `train_test_data`.
- Cetak `print(df[target].value_counts())` dan buat **1 grafik inline** distribusi kelas:
  `df[target].value_counts().plot(kind="bar"); plt.title(...); plt.xlabel(...); plt.ylabel("Jumlah"); plt.tight_layout(); plt.show(); plt.close()`.
- Cetak catatan transparan: label adalah hasil *rule/lexicon auto-labeling* (pseudo-label/weak
  label), bukan anotasi manual manusia.
- Tidak memanggil LLM/API jaringan, tidak menulis file, tidak mengubah target split.

## Pola 1 — Threshold / Binning Numerik

Untuk kolom angka/rating yang dikelompokkan menjadi kelas sesuai `classes`:

```python
# contoh binary_threshold: rating >= 4 -> positif, selain itu negatif
df["sentiment"] = np.where(df["rating"] >= 4, "positif", "negatif")

# contoh 3 kelas berbasis ambang
df["sentiment"] = np.select(
    [df["rating"] >= 4, df["rating"] >= 3],
    ["positif", "netral"],
    default="negatif",
)
```

**Anti-leakage:** kolom sumber numerik yang menjadi rumus deterministik label
(`rating`) **wajib dibuang** setelah labeling: `df = df.drop(columns=["rating"])`.
Jika tidak dibuang, model hanya menghafal `rating` dan akurasi menjadi semu (100%).

## Pola 2 — Value Mapping

Petakan nilai/kategori lama ke kelas target baru; sediakan fallback eksplisit:

```python
mapping = {"sangat puas": "positif", "puas": "positif", "biasa": "netral", "tidak puas": "negatif"}
df["label"] = df["kepuasan"].astype(str).str.strip().str.lower().map(mapping).fillna("netral")
```

Bila kolom sumber hanya menjadi identitas label, buang setelah mapping
(`df = df.drop(columns=["kepuasan"])`).

## Pola 3 — Keyword / Regex Rules

Untuk teks bebas tanpa label. Mulai dari kelas default/fallback, lalu timpa dengan kata kunci:

```python
text = df["review"].fillna("").astype(str).str.lower()
df["sentiment"] = "netral"  # fallback
df.loc[text.str.contains(r"\b(bagus|senang|puas|mantap|suka)\b", regex=True), "sentiment"] = "positif"
df.loc[text.str.contains(r"\b(jelek|kecewa|buruk|parah|benci)\b", regex=True), "sentiment"] = "negatif"
```

Kolom teks `review` **tetap dipertahankan** sebagai fitur untuk `text_vectorization`;
label-nya bersifat *weak label*. Jangan membuang kolom teks.

## Pola 4 — Lexicon Sentimen Offline

### Bahasa Inggris — `vaderSentiment`

```python
from vaderSentiment.vaderSentiment import SentimentIntensityAnalyzer

analyzer = SentimentIntensityAnalyzer()
def vader_label(text):
    score = analyzer.polarity_scores(str(text or ""))["compound"]
    if score >= 0.05:
        return "positif"
    if score <= -0.05:
        return "negatif"
    return "netral"

df["sentiment"] = df["review"].fillna("").map(vader_label)
```

`vaderSentiment` adalah paket pure-Python offline (~150 KB). Jika tidak terpasang, gunakan
pola keyword/regex atau kamus polaritas lokal di bawah; jangan memaksakan impor.

### Bahasa Indonesia — kamus polaritas + negasi ringkas (tanpa dependency)

```python
POSITIVE = {"bagus", "baik", "senang", "puas", "suka", "mantap", "cepat", "ramah", "murah", "recommended"}
NEGATIVE = {"jelek", "buruk", "kecewa", "parah", "lambat", "mahal", "rusak", "benci", "bohong"}
NEGATIONS = {"tidak", "bukan", "kurang", "jangan", "belum"}

def lexicon_label(text):
    words = str(text or "").lower().split()
    score = 0
    negate = False
    for word in words:
        clean = "".join(ch for ch in word if ch.isalnum())
        if clean in NEGATIONS:
            negate = True
            continue
        polarity = 1 if clean in POSITIVE else -1 if clean in NEGATIVE else 0
        score += -polarity if negate else polarity
        negate = False
    if score > 0:
        return "positif"
    if score < 0:
        return "negatif"
    return "netral"

df["sentiment"] = df["review"].fillna("").map(lexicon_label)
```

Negasi membalik polaritas kata berikutnya ("tidak bagus" → negatif). Kamus boleh diperluas
sesuai domain, tetapi tetap lokal dan deterministik.

## Distribusi Kelas & Peringatan

Setelah labeling, selalu tampilkan dan periksa distribusi:

```python
print(df["sentiment"].value_counts())
if df["sentiment"].nunique() < 2:
    raise ValueError("Label hanya memiliki 1 kelas; sesuaikan threshold/kata kunci sebelum split_data.")
```

Jika satu kelas sangat dominan, sebutkan di `explanation` bahwa `class_balancing` (hanya pada
data latih) mungkin diperlukan.

## Ringkasan Anti-Leakage

| Sumber label | Setelah labeling |
| --- | --- |
| Kolom numerik deterministik (`rating` → `sentiment`) | **Buang kolom sumber** (`df.drop`) |
| Kolom kategori identitas (`kepuasan` → `label`) | **Buang kolom sumber** |
| Kolom teks bebas (`review` → `sentiment`) | **Pertahankan** untuk `text_vectorization` (weak label) |

Labeling memakai aturan/lexicon statis; jangan menghitung statistik dari `df['split_set'] == 'test'`.
