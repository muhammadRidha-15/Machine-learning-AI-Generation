---
id: algorithm.anomaly-detection.isolation-forest
version: 1
owner: system
self_learning: true
---

# Isolation Forest Anomaly Detection

## Overview
Isolation Forest detects anomalies by isolating observations via random recursive partitioning. The core idea: anomalies are few and different, so they are easier to isolate (require fewer splits) than normal points. Each tree randomly selects a feature and split value; anomalous points end up in shorter paths. No distance computation needed — purely tree-based isolation.

## When to Use
- Unsupervised anomaly/outlier detection — no labeled anomaly data needed.
- High-dimensional data — Isolation Forest scales well with many features.
- Dataset with a small proportion of anomalies (typically 1–10%).
- Fraud detection, network intrusion, sensor data anomaly, data quality checks.
- Fast anomaly scoring needed — Isolation Forest is very efficient.
- Baseline anomaly detection before domain-specific methods.

## When NOT to Use
- Anomalies are the majority class — Isolation Forest assumes anomalies are rare.
- Need supervised classification with labeled anomaly data — use a classifier instead.
- Data is purely sequential/temporal — consider time series anomaly detection methods.
- Local anomaly detection needed (anomaly only relative to neighbors) — use Local Outlier Factor (LOF).
- Need explainable anomaly reasons per feature — Isolation Forest gives scores, not explanations.

## Prerequisites
- **Scaling optional but recommended**: StandardScaler improves consistency, though tree-based splits are technically scale-invariant. Recommended for mixed-range features.
- **Encoding required**: Categorical features must be encoded to numeric.
- **Missing values**: Must be handled — sklearn IsolationForest does not support NaN.
- **No target variable needed**: This is unsupervised. If target_col exists, drop it before fitting.

## Hyperparameters

| Parameter | Default | Range | Guide |
|---|---|---|---|
| `n_estimators` | 100 | 50–300 | Number of isolation trees. 100 is usually sufficient. More trees = more stable scores. |
| `contamination` | `'auto'` | `0.01`–`0.2`, `'auto'` | Expected proportion of anomalies. `'auto'` uses offset-based threshold. Set explicitly if anomaly rate is known. |
| `max_samples` | `'auto'` | `'auto'`, int, float | Samples per tree. `'auto'` = min(256, n_samples). Smaller = faster and often more accurate for anomaly detection. |
| `max_features` | `1.0` | `0.5`–`1.0` | Features per tree. `1.0` = all features. Lower values add more randomness. |
| `random_state` | `None` | integer | Reproducibility. |

## Code Template

### Basic Anomaly Detection

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.ensemble import IsolationForest
import json

X = df.copy()
if target_col in X.columns:
    X = X.drop(columns=[target_col])

model = IsolationForest(
    n_estimators=100,
    contamination=0.05,
    max_samples='auto',
    random_state=42
)
model.fit(X)

# Predictions: 1 = normal, -1 = anomaly
predictions = model.predict(X)
scores = model.decision_function(X)

df['anomaly'] = predictions
df['anomaly_score'] = scores

n_anomalies = (predictions == -1).sum()
n_normal = (predictions == 1).sum()

print(f"Total samples: {len(X)}")
print(f"Normal: {n_normal} ({n_normal/len(X)*100:.1f}%)")
print(f"Anomalies: {n_anomalies} ({n_anomalies/len(X)*100:.1f}%)")
print(f"\nAnomaly Score Statistics:")
print(f"  Min (most anomalous): {scores.min():.4f}")
print(f"  Max (most normal): {scores.max():.4f}")
print(f"  Mean: {scores.mean():.4f}")
print(f"  Threshold: {np.percentile(scores, 5):.4f} (approx)")

# Feature summary for anomalies vs normal
anomaly_mask = predictions == -1
if anomaly_mask.sum() > 0:
    print("\nAnomaly vs Normal — Feature Mean Comparison (top 5 features):")
    for col in X.columns[:5]:
        normal_mean = X.loc[~anomaly_mask, col].mean()
        anomaly_mean = X.loc[anomaly_mask, col].mean()
        print(f"  {col}: Normal={normal_mean:.3f}, Anomaly={anomaly_mean:.3f}")

results = {
    "algorithm": "Isolation Forest",
    "total_samples": len(X),
    "n_anomalies": int(n_anomalies),
    "n_normal": int(n_normal),
    "anomaly_percentage": round(n_anomalies/len(X)*100, 1),
    "contamination": 0.05,
    "score_min": round(float(scores.min()), 4),
    "score_max": round(float(scores.max()), 4)
}
print("\n=== RESULTS_JSON ===")
print(json.dumps(results, default=str))
```

### Contamination Sensitivity Analysis

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.ensemble import IsolationForest
import json

X = df.copy()
if target_col in X.columns:
    X = X.drop(columns=[target_col])

print("Contamination Sensitivity Analysis:")
print(f"{'Contam':>8} | {'Anomalies':>9} | {'%':>6} | {'Score Thresh':>13}")
print("-" * 44)

for contam in [0.01, 0.02, 0.05, 0.10, 0.15, 0.20]:
    iso = IsolationForest(n_estimators=100, contamination=contam, random_state=42)
    iso.fit(X)
    preds = iso.predict(X)
    scores = iso.decision_function(X)
    n_anom = (preds == -1).sum()
    thresh = scores[preds == -1].max() if n_anom > 0 else float('nan')

    print(f"{contam:>8} | {n_anom:>9} | {n_anom/len(X)*100:>5.1f}% | {thresh:>13.4f}")

results = {"analysis": "Contamination Sensitivity", "total_samples": len(X)}
print("\n=== RESULTS_JSON ===")
print(json.dumps(results, default=str))
```

### With Supervised Labels (If Available)

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.ensemble import IsolationForest
from sklearn.metrics import classification_report, confusion_matrix
import json

X = df.copy()
has_labels = target_col in X.columns

if has_labels:
    y = X[target_col]
    X = X.drop(columns=[target_col])

    model = IsolationForest(n_estimators=100, contamination=0.05, random_state=42)
    model.fit(X)
    predictions = model.predict(X)

    # Convert IF labels: -1 → 1 (anomaly), 1 → 0 (normal) to match binary label convention
    y_pred = (predictions == -1).astype(int)

    # If target is also binary (0=normal, 1=anomaly)
    y_true = y.astype(int)

    print("Isolation Forest Evaluation (with ground truth):")
    print(classification_report(y_true, y_pred, target_names=['Normal', 'Anomaly']))
    print("Confusion Matrix:")
    print(confusion_matrix(y_true, y_pred))

    results = {
        "algorithm": "Isolation Forest (Supervised Evaluation)",
        "report": classification_report(y_true, y_pred, output_dict=True, target_names=['Normal', 'Anomaly'])
    }
else:
    print("No target labels available for supervised evaluation.")
    results = {"note": "Unsupervised mode — no ground truth labels"}

print("\n=== RESULTS_JSON ===")
print(json.dumps(results, default=str))
```

## Evaluation Metrics
- **Anomaly Score**: `decision_function()` — lower = more anomalous. Continuous score for ranking.
- **Contamination-based Precision**: If ground truth available, measure precision/recall of detected anomalies.
- **Anomaly Percentage**: Should roughly match expected contamination rate.
- **Feature Comparison**: Compare mean feature values between normal and anomaly groups for interpretability.
- **Visual Inspection**: Scatter plot of top 2 PCA components colored by anomaly label.

## Common Pitfalls
1. **Contamination set wrong** — too high = too many false positives. Too low = misses real anomalies. Start with 0.05 and adjust.
2. **Using Isolation Forest for classification** — it's an anomaly detector, not a classifier. Labels are 1 (normal) and -1 (anomaly), not class labels.
3. **All features are noise** — Isolation Forest can find spurious anomalies on random data. Validate results with domain knowledge.
4. **High-dimensional data without feature selection** — irrelevant features dilute anomaly signals. Consider PCA or feature selection first.
5. **Expecting feature-level explanations** — Isolation Forest gives an overall anomaly score, not per-feature reasons. Use SHAP for explanations.
6. **Evaluating without ground truth** — anomaly detection is often unsupervised. Use domain expertise, not just scores.

## Dataset Size Guidelines

| Dataset Size | Rows | Recommendation |
|---|---|---|
| Small | < 500 | Marginal — few samples make isolation unreliable. |
| Medium | 500–50.000 | Ideal range. Default parameters work well. |
| Large | 50.000–500.000 | Excellent. `max_samples=256` keeps it efficient. |
| Very Large | > 500.000 | Still efficient due to subsampling. Reduce `max_samples` if needed. |
