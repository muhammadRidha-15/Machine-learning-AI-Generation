---
id: preprocessing.evaluation
version: 1
owner: system
---

# Evaluation Guide (`evaluation`)

## Objective

Mengevaluasi model klasifikasi yang sudah dilatih pada data uji tanpa melatih ulang model, dan
melaporkan metrik nyata apa adanya. Fokus aplikasi adalah klasifikasi (`DEC-049`); regresi tidak
termasuk ruang lingkup.

## Metrik Wajib (klasifikasi biner/multikelas)

| Metrik | Kunci | Peran |
|---|---|---|
| F1 weighted | `f1_weighted` | **Metrik utama** dan dasar *quality gate* (`TICK-939`) |
| Precision weighted | `precision` | Pendukung |
| Recall weighted | `recall` | Pendukung |
| Accuracy | `accuracy` | Pendukung, bukan metrik utama |
| Confusion matrix | — | Bukti per kelas |

Gunakan `average="weighted"` untuk precision/recall/F1. Jangan mengganti metrik utama dengan
`accuracy`, `f1_macro`, atau `f1_micro` pada jalur klasifikasi teks.

## Kontrak Anti-Leakage & Anti-Retrain

1. **Jangan** membuat atau melatih ulang model di langkah evaluasi. Pakai variabel `model` yang ada.
2. Evaluasi hanya pada `df['split_set'] == 'test'` (`X_test`, `y_test`).
3. Jangan menghitung statistik dari data uji untuk preprocessing.

## Format Output yang Dibaca Aplikasi

Aplikasi membaca metrik dari baris `print` (lihat `extract_metrics_from_stdout`). Cetak persis:

```python
print(f"Accuracy: {accuracy_score(y_test, y_pred):.4f}")
print(f"Precision (weighted): {precision_score(y_test, y_pred, average='weighted', zero_division=0):.4f}")
print(f"Recall (weighted): {recall_score(y_test, y_pred, average='weighted', zero_division=0):.4f}")
print(f"F1-Score (weighted): {f1_score(y_test, y_pred, average='weighted', zero_division=0):.4f}")
print("Confusion Matrix:")
print(confusion_matrix(y_test, y_pred))
```

Simpan juga prediksi ke `df['prediction_' + target_column]` dan, bila `label_encoder` tersedia,
gunakan `label_encoder.inverse_transform` untuk menampilkan nama kelas pada laporan.

## Kejujuran Metrik

- Jangan menulis skor sintetis, pembulatan tetap, atau nilai pengganti (`0`, `0.01`) saat metrik
  gagal dihitung.
- Jika data uji kosong atau hanya satu kelas, biarkan error/peringatan muncul; jangan mengarang
  metrik.
- Nilai metrik ditulis sebagai proporsi `0..1`, bukan persen.

## Contoh Kerangka

```python
from sklearn.metrics import (
    accuracy_score, precision_score, recall_score, f1_score, confusion_matrix,
)

y_pred = model.predict(X_test)
feature_cols = [c for c in df.columns if c not in (target_column, 'split_set') and not c.startswith('prediction_')]
df['prediction_' + target_column] = model.predict(df[feature_cols])

print(f"Accuracy: {accuracy_score(y_test, y_pred):.4f}")
print(f"Precision (weighted): {precision_score(y_test, y_pred, average='weighted', zero_division=0):.4f}")
print(f"Recall (weighted): {recall_score(y_test, y_pred, average='weighted', zero_division=0):.4f}")
print(f"F1-Score (weighted): {f1_score(y_test, y_pred, average='weighted', zero_division=0):.4f}")
print("Confusion Matrix:")
print(confusion_matrix(y_test, y_pred))
```

## Batasan

- Tanpa klaim generalisasi lintas domain; F1 bergantung pada data dan pemisahan kelas.
- Dataset kecil atau kelas dengan < 2 sampel uji membuat metrik tidak stabil; laporkan apa adanya.
- Confusion matrix dan F1 hanya bermakna bila `X_test`/`y_test` berasal dari `split_set == 'test'`.
