# Datetime & Text Guide

## Tujuan
Mengubah datetime dan teks menjadi fitur numerik/kategorikal yang aman dan bermakna.

## Kapan digunakan
- Ada kolom tanggal/waktu, teks bebas, kode/ID, atau string panjang.
- Sebelum encoding umum dan feature selection.

## Teknik rekomendasi
- **Datetime parsing**: konversi aman dengan coercion untuk nilai invalid.
- **Datetime parts**: year, month, day, dayofweek, hour, quarter, weekend.
- **Elapsed time**: selisih antar tanggal jika relevan.
- **TF-IDF / CountVectorizer**: untuk teks bebas sederhana.
- **Length/count features**: panjang teks, jumlah kata, jumlah karakter tertentu.
- **Drop raw IDs**: jika hanya identifier unik tanpa makna prediktif.

## Aturan keputusan
- Kolom teks high-cardinality tidak boleh di-ordinal encode sembarangan.
- Tanggal mentah jarang langsung berguna; ekstrak komponennya.
- ID unik biasanya noise/leakage, kecuali ada pola domain yang jelas.

## Urutan eksekusi
Setelah missing values dasar. Hasil ekstraksi kemudian bisa masuk encoding/scaling/selection.

## Risiko/pantangan
- Parsing tanggal salah format bisa menghasilkan banyak NaT.
- Text vectorization bisa membuat fitur sangat banyak.
- Kolom ID dapat membuat model menghafal data, bukan belajar pola.

## Relevansi JSON step
```json
{
  "step_type": "feature_engineering",
  "recommended_technique": "datetime and text feature extraction",
  "technique_reason": "Kolom tanggal/teks perlu diubah menjadi fitur numerik yang aman untuk model."
}
```
