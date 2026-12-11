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

## Stopword Indonesia (daftar lokal eksplisit)

scikit-learn **tidak** menyediakan `stop_words='indonesian'`. Gunakan daftar lokal berikut
di dalam skrip; jangan meneruskan `"indonesian"` mentah ke `TfidfVectorizer`/`CountVectorizer`.

```python
STOPWORDS_ID = {
    "ada", "adalah", "adanya", "adapun", "agak", "agaknya", "agar", "akan", "akankah",
    "akhirnya", "aku", "akulah", "amat", "amatlah", "anda", "andalah", "antar", "antara",
    "antaranya", "apa", "apaan", "apabila", "apakah", "apalagi", "apatah", "artinya",
    "asal", "asalkan", "atas", "atau", "ataukah", "ataupun", "awal", "awalnya", "bagai",
    "bagaikan", "bagaimana", "bagaimanakah", "bagaimanapun", "bagi", "bahkan", "bahwa",
    "bahwasanya", "baik", "bakal", "bakalan", "balik", "banyak", "bapak", "baru", "bawah",
    "beberapa", "begini", "beginian", "beginikah", "beginilah", "begitu", "begitukah",
    "begitulah", "begitupun", "belum", "belumlah", "benar", "benarkah", "benarlah",
    "berada", "berakhir", "berakhirlah", "berakhirnya", "berapa", "berapakah", "berapalah",
    "berapapun", "berarti", "berawal", "berbagai", "berdatangan", "beri", "berikan",
    "berikut", "berikutnya", "berjumlah", "berkali-kali", "berkata", "berkehendak",
    "berkeinginan", "berkenaan", "berlainan", "berlalu", "berlangsung", "berlebihan",
    "bermacam", "bermacam-macam", "bersama", "bersiap", "bersiapkah", "bersiapnya",
    "bertemu", "berturut", "berturut-turut", "bertutur", "berujar", "berupa", "besar",
    "betul", "betulkah", "biasa", "biasanya", "bila", "bilakah", "bisa", "bisakah",
    "boleh", "bolehkah", "bolehlah", "buat", "bukan", "bukankah", "bukanlah", "bukannya",
    "bulan", "bung", "cara", "caranya", "cukup", "cukupkah", "cukuplah", "cuma", "dahulu",
    "dalam", "dan", "dapat", "dari", "daripada", "datang", "dekat", "demi", "demikian",
    "demikianlah", "dengan", "depan", "di", "dia", "diakhiri", "diakhirinya", "diakhiri",
    "diakhirkah", "diakhirkah", "diantara", "diantaranya", "dibawah", "diberi", "diberikan",
    "diberikannya", "dibuat", "dibuatnya", "didapat", "didatangkan", "digunakan",
    "diibaratkan", "diibaratkannya", "diingat", "diingatkan", "diinginkan", "dijawab",
    "dijelaskan", "dijelaskannya", "dikenal", "dikerjakan", "diketahui", "diketahuinya",
    "dikira", "dilakukan", "dilalui", "dilihat", "dimaksud", "dimaksudkan", "dimaksudkannya",
    "dimaksudnya", "diminta", "dimintai", "dimisalkan", "dimulai", "dimulailah",
    "dimulainya", "dimungkinkan", "dini", "dipastikan", "diperbuat", "diperbuatnya",
    "dipergunakan", "diperkirakan", "diperlihatkan", "diperlukan", "diperlukannya",
    "dipersoalkan", "dipertanyakan", "dipunyai", "diri", "dirinya", "disampaikan",
    "disebut", "disebutkan", "disebutkannya", "disini", "disinilah", "ditambahkan",
    "ditandaskan", "ditanya", "ditanyai", "ditanyakan", "ditegaskan", "ditujukan",
    "ditunjuk", "ditunjuki", "ditunjukkan", "ditunjukkannya", "ditunjuknya", "dituturkan",
    "dituturkannya", "diucapkan", "diucapkannya", "diungkapkan", "dong", "dua", "dulu",
    "empat", "enggak", "enggaknya", "entah", "entahlah", "guna", "gunakan", "hal", "hampir",
    "hanya", "hanyalah", "hari", "harus", "haruslah", "harusnya", "hendak", "hendaklah",
    "hendaknya", "hingga", "ia", "ialah", "ibarat", "ibaratkan", "ibaratnya", "ibu",
    "ikut", "ingat", "ingat-ingat", "ingin", "inginkah", "inginkan", "ini", "inikah",
    "inilah", "itu", "itukah", "itulah", "jadi", "jadilah", "jadinya", "jangan",
    "jangankan", "janganlah", "jauh", "jawab", "jawaban", "jawabnya", "jelas", "jelaskan",
    "jelaslah", "jelasnya", "jika", "jikalau", "juga", "jumlah", "jumlahnya", "justru",
    "kala", "kalau", "kalakah", "kalalah", "kalaupun", "kali", "kalian", "kami", "kamilah",
    "kamu", "kamulah", "kan", "kapan", "kapankah", "kapanpun", "karena", "karenanya",
    "kasus", "kata", "katakan", "katakanlah", "katanya", "ke", "keadaan", "kebetulan",
    "kecil", "kedua", "keduanya", "keinginan", "kelamaan", "kelihatan", "kelihatannya",
    "kelima", "keluar", "kembali", "kemudian", "kemungkinan", "kemungkinannya", "kenapa",
    "kepada", "kepadanya", "kesampaian", "keseluruhan", "keseluruhannya", "keterlaluan",
    "ketika", "khususnya", "kini", "kinilah", "kira", "kira-kira", "kiranya", "kita",
    "kitalah", "kok", "kurang", "lagi", "lagian", "lah", "lain", "lainnya", "lalu",
    "lama", "lamanya", "lanjut", "lanjutnya", "lebih", "lewat", "lima", "luar", "macam",
    "maka", "makanya", "makin", "malah", "malahan", "mampu", "mampukah", "mana", "manakala",
    "manalagi", "masa", "masalah", "masalahnya", "masih", "masihkah", "masing", "masing-masing",
    "mau", "maupun", "melainkan", "melakukan", "melalui", "melihat", "melihatnya", "memang",
    "memastikan", "memberi", "memberikan", "membuat", "memerlukan", "memihak", "meminta",
    "memintakan", "memisalkan", "memperbuat", "mempergunakan", "memperkirakan", "memperlihatkan",
    "mempunyai", "memulai", "memungkinkan", "menaiki", "menambahkan", "menandaskan",
    "menanti", "menanti-nanti", "menantikan", "menanya", "menanyai", "menanyakan",
    "mendapat", "mendapatkan", "mendatang", "mendatangi", "mendatangkan", "menegaskan",
    "mengakhiri", "mengapa", "mengatakan", "mengatakannya", "mengenai", "mengerjakan",
    "mengetahui", "menggunakan", "menghendaki", "mengibaratkan", "mengibaratkannya",
    "mengingat", "mengingatkan", "menginginkan", "mengira", "mengucapkan", "mengucapkannya",
    "mengungkapkan", "menjadi", "menjawab", "menjelaskan", "menuju", "menunjuk",
    "menunjuki", "menunjukkan", "menunjuknya", "menurut", "menurutnya", "menyampaikan",
    "menyangkut", "menyatakan", "menyebutkan", "menyeluruh", "menyiapkan", "merasa",
    "mereka", "merekalah", "merupakan", "meski", "meskipun", "meyakini", "meyakinkan",
    "minta", "mirip", "misal", "misalkan", "misalnya", "mula", "mulai", "mulailah",
    "mulanya", "mungkin", "mungkinkah", "nah", "naik", "namun", "nanti", "nantinya",
    "nyaris", "nyatanya", "oleh", "olehnya", "pada", "padahal", "padanya", "pak",
    "paling", "panjang", "para", "pasti", "pastilah", "penting", "pentingnya", "per",
    "percuma", "perlu", "perlukah", "perlunya", "pernah", "persoalan", "pertama",
    "pertama-tama", "pertanyaan", "pertanyakan", "pihak", "pihaknya", "pukul", "pula",
    "pun", "punya", "rasa", "rasanya", "rata", "rupanya", "saat", "saatnya", "saja",
    "sajalah", "saling", "sama", "sama-sama", "sambil", "sampai", "sampai-sampai",
    "sampaikan", "sana", "sangat", "sangatlah", "satu", "saya", "sayalah", "se",
    "sebab", "sebabnya", "sebagai", "sebagaimana", "sebagainya", "sebagian", "sebaik",
    "sebaiknya", "sebaliknya", "sebanyak", "sebegini", "sebegitu", "sebelum",
    "sebelumnya", "sebenarnya", "seberapa", "sebesar", "sebetulnya", "sebisa", "secara",
    "sedang", "sedangkan", "sedemikian", "sedikit", "sedikitnya", "segala", "segalanya",
    "segera", "seharusnya", "sehingga", "seingat", "sejak", "sejauh", "sejenak",
    "sejumlah", "sekadar", "sekadarnya", "sekali", "sekali-kali", "sekalian", "sekaligus",
    "sekalipun", "sekarang", "sekecil", "seketika", "sekiranya", "sekitar", "sekitarnya",
    "sekurang-kurangnya", "sekurangnya", "sela", "selain", "selaku", "selalu", "selama",
    "selama-lamanya", "selamanya", "selanjutnya", "seluruh", "seluruhnya", "semacam",
    "semakin", "semampu", "semampunya", "semasa", "semasih", "semata", "semata-mata",
    "semaunya", "sementara", "semisal", "semisalnya", "sempat", "semua", "semuanya",
    "semula", "sendiri", "sendirian", "sendirinya", "seolah", "seolah-olah", "seorang",
    "sepanjang", "sepantasnya", "sepantasnyalah", "seperlunya", "seperti", "sepertinya",
    "sepihak", "sering", "seringnya", "serta", "serupa", "sesaat", "sesama", "sesampai",
    "sesegera", "sesekali", "seseorang", "sesuatu", "sesuatunya", "sesudah", "sesudahnya",
    "setelah", "setempat", "setengah", "seterusnya", "setiap", "setiba", "setibanya",
    "setidak-tidaknya", "setidaknya", "setinggi", "seusai", "sewaktu", "siap", "siapa",
    "siapakah", "siapapun", "sini", "sinilah", "soal", "soalnya", "suatu", "sudah",
    "sudahkah", "sudahlah", "supaya", "tadi", "tadinya", "tahu", "tahun", "tak", "tambah",
    "tambahnya", "tampak", "tampaknya", "tandas", "tandasnya", "tanpa", "tanya",
    "tanyakan", "tanyanya", "tapi", "tegas", "tegasnya", "telah", "tempat", "tengah",
    "tentang", "tentu", "tentulah", "tentunya", "tepat", "terakhir", "terasa", "terbanyak",
    "terdahulu", "terdapat", "terdiri", "terhadap", "terhadapnya", "teringat",
    "teringat-ingat", "terjadi", "terjadilah", "terjadinya", "terkira", "terlalu",
    "terlebih", "terlihat", "termasuk", "ternyata", "tersampaikan", "tersebut",
    "tersebutlah", "tertentu", "tertuju", "terus", "terutama", "tetap", "tetapi",
    "tiap", "tiba", "tiba-tiba", "tidak", "tidakkah", "tidaklah", "tiga", "tinggi", "toh",
    "tunjuk", "turut", "tutur", "tuturnya", "ucap", "ucapnya", "ujar", "ujarnya", "umum",
    "umumnya", "ungkap", "ungkapnya", "untuk", "usah", "usai", "waduh", "wah", "wahai",
    "waktu", "waktunya", "walau", "walaupun", "wong", "yaitu", "yakin", "yakni", "yang",
    "ya", "yaitu"
}
```

Stopword Inggris: gunakan `from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS`
(daftar bawaan scikit-learn), lalu `set(ENGLISH_STOP_WORDS)`.

## Code Example

```python
import pandas as pd
from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS

text_cols = ["review"]
lowercase = True
remove_stopwords = True
stopword_language = "indonesian"  # "none" | "english" | "indonesian"
deduplicate = False
target_col = "sentiment"

# Salin daftar STOPWORDS_ID dari bagian di atas.
STOPWORDS_ID = {"ada", "adalah", "agar", "akan", "aku", "anda", "antara", "apa", "apakah",
                "atas", "atau", "bagi", "bahwa", "banyak", "bisa", "dalam", "dan", "dari",
                "dengan", "di", "dia", "ini", "itu", "jadi", "jika", "juga", "karena",
                "kata", "ke", "kini", "kita", "lagi", "lebih", "mereka", "mungkin", "pada",
                "para", "saja", "sangat", "saya", "sebagai", "sudah", "tahun", "tidak",
                "untuk", "yang"}

if stopword_language == "indonesian":
    stopwords = STOPWORDS_ID
elif stopword_language == "english":
    stopwords = set(ENGLISH_STOP_WORDS)
else:
    stopwords = set()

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
| `stopword_language` | select | `"none"` | `none` / `english` / `indonesian` (daftar lokal). |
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
- **`stop_words='indonesian'` mentah**: bukan opsi scikit-learn; gunakan daftar lokal di atas.
- **Stemming agresif**: menambah dependency dan dapat merusak makna; default tanpa stemming.
- **Deduplikasi berlebihan**: pada teks pendek (`avg_words < 3`) bisa membuang banyak baris.
- **Mengosongkan baris**: `fillna("")` menjaga baris & target tetap utuh untuk split berikutnya.
- **Urutan salah**: `text_cleaning` harus `pre_split`; jangan letakkan setelah `split_data`.
