---
id: preprocessing.data-labeling
version: 2
owner: system
---

# Data Labeling Guide (`data_labeling`)

## Objective

Membuat atau memperbarui kolom `target_column` klasifikasi secara **lokal dan deterministik**
(0 token AI per baris, tanpa internet) dari aturan yang disepakati user, untuk dataset CSV yang
belum punya label atau butuh transformasi label. Step ini berjalan pada zona `pre_split`:
setelah `load_data` dan `text_cleaning` (bila ada), **selalu sebelum `split_data`**, sehingga
label sudah ada saat stratified split.

## Helper Kernel (WAJIB dipakai)

Kernel sudah menyediakan helper berikut; panggil langsung tanpa definisi ulang:

| Helper | Fungsi |
| --- | --- |
| `__mlflow_apply_threshold_labeling` | Threshold/binning numerik dengan operator `>=`, `>`, `<=`, `<` |
| `__mlflow_apply_mapping_labeling` | Value mapping kategori |
| `__mlflow_apply_keyword_labeling` | Keyword/regex teks (label lemah) |
| `__mlflow_apply_lexicon_labeling` | Lexicon sentimen offline + negasi (label lemah) |
| `__mlflow_apply_existing_labels` | Pertahankan label yang sudah ada tanpa relabel |
| `__mlflow_evaluate_weak_labels` | Evaluasi label lemah vs sampel berlabel manusia |
| `__mlflow_leakage_candidates` | Laporan kandidat fitur bocor |

Setiap helper labeling:

- Membuang baris sumber NaN/kosong/tanpa kecocokan secara default (tidak diberi kelas diam-diam)
  dan mencetak laporan JSON `__MLFLOW_DATA_LABELING_REPORT__` berisi jumlah dibuang, contoh baris,
  distribusi kelas, `label_weak`, `label_source`, `rule_id`, `excluded_features`, `human_eval`,
  dan `leakage_candidates`.
- Membuat 1 grafik inline distribusi kelas dan mencetak `value_counts`.
- Menolak hasil jika semua baris terbuang atau kelas < 2.

## Kontrak Wajib

- Operasikan pada `target_column` dari ObjectiveSpec; jangan memakai kolom teks/fitur mentah
  sebagai target. Parameter (`threshold`, `operator`, `label_true`, `label_false`, `classes`,
  `source_kind`, `fallback_label`, `weak_label`) berasal dari `LabelTransform` yang disetujui user;
  jangan menambah angka hardcoded baru dari AI.
- Operator hanya `>=`, `>`, `<=`, `<`. Threshold wajib angka valid (bukan string/NaN). Label dan
  fallback wajib string tidak kosong. Minimal 2 kelas.
- NaN kolom sumber numerik: default **drop** baris sumber NaN dan catat `dropped_source_nan`;
  jangan jatuh ke label default. Fallback hanya lewat `fallback_label` eksplisit dan tetap
  dicatat `fallback_count`.
- Mapping/keyword/lexicon: hitung dan laporkan `empty_text_count`, `unmatched_count`, plus contoh
  indeks/baris (`empty_examples`, `unmatched_examples`). Baris teks kosong/tanpa kecocokan default
  **dibuang** dari data berlabel; tanpa fallback implisit (`fillna("netral")` / kelas default).
- Label lemah: keyword/lexicon otomatis `label_weak: true` + `label_source` (`keyword`/`lexicon`)
  + `rule_id`/ringkasan aturan. Sertakan evaluasi sampel manusia via `human_labels` bila tersedia:
  accuracy, macro F1, precision/recall/F1 per kelas, confusion matrix, dan contoh mismatch. Tanpa
  sampel manusia pipeline tetap jalan dan hanya melaporkan status label lemah.
- Tidak memanggil LLM/API jaringan, tidak menulis file, tidak mengubah target split.

## Pola 1 — Threshold Numerik (`__mlflow_apply_threshold_labeling`)

```python
target = "Stress_Level"
df = __mlflow_apply_threshold_labeling(
    df,
    target=target,
    source_column="Perceived_Stress_Score",
    threshold=27,
    operator=">=",
    label_true="high",
    label_false="normal",
    source_kind="numeric",
    # fallback_label="normal",  # hanya bila user menyetujui fallback eksplisit
    # human_labels="human_label",  # opsional: evaluasi label lemah
)
```

Pada `Social_media_impact_on_life.csv`: `>= 27` menghasilkan 228 high, 4226 normal, 46 baris NaN
dibuang; `> 27` menghasilkan 181 high, 4273 normal, 46 dibuang. Jangan mengubah operator dari
ObjectiveSpec.

**Anti-leakage:** helper otomatis membuang kolom sumber numerik (`Perceived_Stress_Score`,
`rating`) dan mencatatnya di `excluded_features`. Kernel menegakkan pengecualian ini sebelum step
fitur berikutnya.

## Pola 2 — Value Mapping (`__mlflow_apply_mapping_labeling`)

```python
mapping = {
    "sangat puas": "positif",
    "puas": "positif",
    "biasa": "netral",
    "tidak puas": "negatif",
}
df = __mlflow_apply_mapping_labeling(
    df,
    target="label",
    source_column="kepuasan",
    mapping=mapping,
    source_kind="category",
    # fallback_label="netral",  # opsional, eksplisit + dicatat
)
```

Kolom kategori identitas (`kepuasan`) otomatis dibuang dari fitur oleh helper. Nilai tak dikenal
atau kosong dibuang dan dilaporkan, bukan otomatis menjadi `netral`.

## Pola 3 — Keyword / Regex (`__mlflow_apply_keyword_labeling`)

```python
df = __mlflow_apply_keyword_labeling(
    df,
    target="sentiment",
    source_column="review",
    rules=[
        ("positif", r"\b(bagus|senang|puas|mantap|suka)\b"),
        ("negatif", r"\b(jelek|kecewa|buruk|parah|benci)\b"),
    ],
    # fallback_label="netral",  # opsional, eksplisit + dicatat
    human_labels="human_sentiment",  # opsional: kolom sampel berlabel manusia
)
```

Urutan aturan menentukan prioritas pertama yang cocok. Kolom teks `review` **tetap dipertahankan**
sebagai fitur untuk `text_vectorization`; label bersifat weak label (`label_weak: true`,
`label_source: "keyword"`). Teks kosong/tanpa kecocokan dibuang dan dilaporkan beserta contoh.

## Pola 4 — Lexicon Sentimen Offline (`__mlflow_apply_lexicon_labeling`)

```python
POSITIVE = {"bagus", "baik", "senang", "puas", "suka", "mantap", "cepat", "ramah", "murah"}
NEGATIVE = {"jelek", "buruk", "kecewa", "parah", "lambat", "mahal", "rusak", "benci", "bohong"}
df = __mlflow_apply_lexicon_labeling(
    df,
    target="sentiment",
    source_column="review",
    positive=POSITIVE,
    negative=NEGATIVE,
    # neutral_label="netral",  # eksplisit untuk 3 kelas; tanpa ini skor 0 = unmatched/dibuang
    # fallback_label="netral",  # opsional untuk teks kosong/tanpa kecocokan
    human_labels="human_sentiment",
)
```

Negasi bawaan (`tidak`, `bukan`, `kurang`, `jangan`, `belum`) membalik polaritas kata berikutnya.
Untuk teks Inggris boleh memakai `vaderSentiment.SentimentIntensityAnalyzer` lalu meneruskan hasil
skor ke helper keyword/lexicon; tetap lokal dan deterministik. Untuk 3 kelas, `neutral_label`
wajib eksplisit; tanpa itu skor netral dianggap tanpa kecocokan dan dibuang/dilaporkan.

## Pola 5 — Data Sudah Berlabel (`__mlflow_apply_existing_labels`)

Bila `target_column` sudah ada, lengkap, dan >= 2 kelas: pertahankan label tanpa relabel dan tanpa
menandai label lemah.

```python
df = __mlflow_apply_existing_labels(df, target=target_column)
```

Relabel hanya bila ObjectiveSpec/user meminta eksplisit.

## Evaluasi Label Lemah vs Sampel Manusia

Bila kolom/sampel label manusia tersedia, teruskan `human_labels` ke helper atau panggil:

```python
eval_report = __mlflow_evaluate_weak_labels(
    df[target_column], df["human_label"], label_source="keyword"
)
```

Laporan memuat `accuracy`, `macro_f1`, `per_class` (precision/recall/f1/support),
`confusion_matrix`, `mismatch_count`, dan `mismatches` (contoh indeks + label lemah vs manusia).
Tanpa sampel manusia, jangan mengarang metrik; cukup laporkan `label_weak: true`.

## Distribusi Kelas & Kandidat Leakage

Helper sudah mencetak distribusi kelas, grafik inline, dan `leakage_candidates` (numerik
`|corr| > 0.45`, kategorikal `max |rate - mean| > 0.3` pada baris latih). Pada dataset contoh,
kandidat bocor mencakup `Mental_Health_Index` dan `Overall_Impact`; laporkan ke user untuk
konfirmasi, jangan langsung dipakai sebagai fitur.

Token hasil vektorisasi teks (`tfidf_*`, `count_*`) **tidak** dianggap kandidat leakage dan tidak
boleh diblokir/dihapus otomatis.

Jika satu kelas sangat dominan, sebutkan di `explanation` bahwa `class_balancing` (hanya pada
data latih) mungkin diperlukan.

## Ringkasan Anti-Leakage (Invariant Fitur)

| Sumber label | Setelah labeling |
| --- | --- |
| Kolom numerik deterministik (`rating` → `sentiment`) | **Selalu dibuang** dari fitur (helper + kernel) |
| Kolom kategori identitas (`kepuasan` → `label`) | **Selalu dibuang** dari fitur (helper + kernel) |
| Kolom teks bebas (`review` → `sentiment`) | **Dipertahankan** untuk `text_vectorization` |
| Kolom `prediction_*` / `prediction_proba_*` | **Selalu dibuang** dari fitur di semua step |
| Token vektorisasi `tfidf_*` / `count_*` | Bukan leakage; tetap fitur sah |

Labeling memakai aturan/lexicon statis; jangan menghitung statistik dari `df['split_set'] == 'test'`.
