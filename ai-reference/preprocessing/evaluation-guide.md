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
| F1 macro | `f1_macro` | **Metrik utama** pemilihan model dan dasar *quality gate* (`TICK-966`) |
| Precision macro | `precision_macro` | Wajib |
| Recall macro | `recall_macro` | Wajib |
| Precision/Recall/F1 per kelas | `precision_per_class`, `recall_per_class`, `f1_per_class` | Wajib, map label -> skor |
| PR-AUC | `pr_auc` | Wajib; biner skalar kelas positif, multikelas map per kelas + `macro`/`weighted` |
| Accuracy | `accuracy` | Pendukung, bukan metrik utama |
| F1 weighted | `f1_weighted` | Pelengkap saja, bukan dasar gerbang |
| Precision/Recall weighted | `precision`, `recall` | Pelengkap/kompatibilitas |
| Confusion matrix | `confusion_matrix` | Bukti per kelas |

Gunakan `average="macro"` untuk precision/recall/F1 utama. Jangan memakai `accuracy`,
`f1_weighted`, atau `f1_micro` sebagai metrik utama pada jalur klasifikasi teks.

## Kontrak Anti-Leakage & Anti-Retrain

1. **Jangan** membuat atau melatih ulang model di langkah evaluasi. Pakai variabel `model` yang ada.
2. Evaluasi hanya pada `df['split_set'] == 'test'` (`X_test`, `y_test`).
3. Jangan menghitung statistik dari data uji untuk preprocessing.
4. **Invariant fitur:** semua kolom `prediction_*` dan `prediction_proba_*` serta kolom sumber label numerik/kategori WAJIB dikeluarkan dari `feature_cols` di semua step (pemilihan fitur, encoding, scaling, training, evaluasi). Kernel menegakkan invariant ini sebelum step fitur.
5. Token hasil vektorisasi teks (`tfidf_*`, `count_*`) BUKAN kandidat leakage dan tidak boleh diblokir/dihapus otomatis; pipeline teks sentimen harus tetap selesai.
6. Kandidat fitur bocor dari laporan `data_labeling` (`leakage_candidates`, mis. `Mental_Health_Index`, `Overall_Impact`) dilaporkan untuk konfirmasi user; jangan dipakai sebagai fitur sebelum dikonfirmasi.

## Format Output yang Dibaca Aplikasi

Aplikasi membaca metrik dari baris `print` (lihat `extract_metrics_from_stdout`). Cetak persis:

```text
Accuracy: <0..1>
Precision (macro): <0..1>
Recall (macro): <0..1>
F1-Macro: <0..1>
Precision (weighted): <0..1>
Recall (weighted): <0..1>
F1-Score (weighted): <0..1>
Precision (per class): {"<label>": <0..1>, ...}
Recall (per class): {"<label>": <0..1>, ...}
F1 (per class): {"<label>": <0..1>, ...}
PR-AUC: <0..1> atau {"<label>": <0..1>, ..., "macro": <0..1>, "weighted": <0..1>}
Confusion Matrix: [[...], [...]]
Unique Predictions: <int>
Baseline F1-Macro: <0..1>
```

`F1-Macro` tidak boleh mengisi `f1_weighted`; keduanya dilaporkan terpisah. Nilai JSON harus valid.

## Baseline Dummy & Quality Gate (`TICK-967`)

- Baseline wajib `DummyClassifier(strategy="most_frequent")` yang **di-fit pada `y_train`** dan
  dinilai pada `y_test`; cetak macro F1 dummy sebagai `Baseline F1-Macro: <0..1>`.
- Baseline tidak boleh diambil dari proporsi CSV atau `class_counts` sumber; finalisasi membaca
  artifact evaluasi (`baseline_score`, `dummy_f1_macro`, `baseline_metric`, `baseline_strategy`).
- Status `verified` hanya jika `f1_macro` model **lebih besar ketat** dari baseline dummy.
  `f1_weighted` dan `accuracy` tidak pernah menjadi fallback gerbang.
- Model dengan prediksi konstan/identik dummy ditolak (`low_quality`), walau skor cetaknya tinggi.

## Peringatan Kualitas

- Laporkan `class_imbalance` bila proporsi kelas mayoritas pada data uji `>= 0.9` (atau minoritas `< 0.15`).
- Laporkan `small_class` bila ada kelas uji dengan `< 2` sampel.
- Peringatan tidak menggantikan metrik; tetap laporkan semua metrik apa adanya.

## Kejujuran Metrik

- Jangan menulis skor sintetis, pembulatan tetap, atau nilai pengganti (`0`, `0.01`) saat metrik
  gagal dihitung.
- Jika data uji kosong atau hanya satu kelas, biarkan error/peringatan muncul; jangan mengarang
  metrik.
- Nilai metrik ditulis sebagai proporsi `0..1`, bukan persen.

## Contoh Kerangka

```python
import json
import numpy as np
from sklearn.dummy import DummyClassifier
from sklearn.metrics import (
    accuracy_score, precision_score, recall_score, f1_score,
    average_precision_score, confusion_matrix,
)

y_pred = model.predict(X_test)
feature_cols = [c for c in df.columns if c not in (target_column, 'split_set') and not c.startswith(('prediction_', 'prediction_proba_'))]
df['prediction_' + target_column] = model.predict(df[feature_cols])

y_true = np.asarray(y_test)
y_pred = np.asarray(y_pred)
present = np.unique(np.concatenate([y_true, y_pred]))
try:
    label_encoder
except NameError:
    label_encoder = None
if label_encoder is not None and np.issubdtype(np.asarray(y_test).dtype, np.integer):
    names = [str(v) for v in label_encoder.inverse_transform(present)]
else:
    names = [str(v) for v in present]

precision_per_class = dict(zip(names, precision_score(y_true, y_pred, labels=present, average=None, zero_division=0)))
recall_per_class = dict(zip(names, recall_score(y_true, y_pred, labels=present, average=None, zero_division=0)))
f1_per_class = dict(zip(names, f1_score(y_true, y_pred, labels=present, average=None, zero_division=0)))

pr_auc = None
if hasattr(model, 'predict_proba'):
    proba = model.predict_proba(X_test)
    model_classes = list(getattr(model, 'classes_', present))
    if len(model_classes) == 2:
        pos = model_classes[1]
        pr_auc = average_precision_score((y_true == pos).astype(int), proba[:, 1])
    elif len(model_classes) > 2:
        raw = [average_precision_score((y_true == cls).astype(int), proba[:, idx]) for idx, cls in enumerate(model_classes)]
        support = [float(np.sum(y_true == cls)) for cls in model_classes]
        pr_auc = {
            **{str(cls): round(float(v), 4) for cls, v in zip(model_classes, raw)},
            'macro': round(float(np.mean(raw)), 4),
            'weighted': round(float(np.average(raw, weights=support)), 4),
        }

print(f"Accuracy: {accuracy_score(y_true, y_pred):.4f}")
print(f"Precision (macro): {precision_score(y_true, y_pred, labels=present, average='macro', zero_division=0):.4f}")
print(f"Recall (macro): {recall_score(y_true, y_pred, labels=present, average='macro', zero_division=0):.4f}")
f1_macro = f1_score(y_true, y_pred, labels=present, average='macro', zero_division=0)
print(f"F1-Macro: {f1_macro:.4f}")
dummy = DummyClassifier(strategy='most_frequent')
dummy.fit(np.zeros((len(y_train), 1)), np.asarray(y_train))
dummy_pred = dummy.predict(np.zeros((len(y_test), 1)))
dummy_f1_macro = f1_score(y_true, dummy_pred, average='macro', zero_division=0)
print(f"Unique Predictions: {len(np.unique(y_pred))}")
print(f"Baseline F1-Macro: {dummy_f1_macro:.4f}")
print(f"Precision (weighted): {precision_score(y_true, y_pred, average='weighted', zero_division=0):.4f}")
print(f"Recall (weighted): {recall_score(y_true, y_pred, average='weighted', zero_division=0):.4f}")
print(f"F1-Score (weighted): {f1_score(y_true, y_pred, average='weighted', zero_division=0):.4f}")
print(f"Precision (per class): {json.dumps({k: round(float(v), 4) for k, v in precision_per_class.items()})}")
print(f"Recall (per class): {json.dumps({k: round(float(v), 4) for k, v in recall_per_class.items()})}")
print(f"F1 (per class): {json.dumps({k: round(float(v), 4) for k, v in f1_per_class.items()})}")
if pr_auc is None:
    print("PR-AUC: null")
elif isinstance(pr_auc, dict):
    print(f"PR-AUC: {json.dumps(pr_auc)}")
else:
    print(f"PR-AUC: {float(pr_auc):.4f}")
print(f"Confusion Matrix: {json.dumps(confusion_matrix(y_true, y_pred).tolist())}")
```

## Batasan

- Tanpa klaim generalisasi lintas domain; F1 bergantung pada data dan pemisahan kelas.
- Dataset kecil atau kelas dengan < 2 sampel uji membuat metrik tidak stabil; laporkan apa adanya.
- Confusion matrix dan F1 hanya bermakna bila `X_test`/`y_test` berasal dari `split_set == 'test'`.
