---
id: algorithm.classification.knn
version: 2
owner: system
self_learning: true
---

# K-Nearest Neighbors (KNN) Classifier

## Overview
KNN classifies a sample by majority vote of its k nearest neighbors using a distance metric (default: Euclidean). Lazy learner — no training phase; all computation at prediction time.

## When to Use
- Small to medium datasets (< 50k rows, ideally < 10k).
- Numeric features already scaled/standardized.
- Non-linear, complex decision boundaries.
- Few features (< 20) — avoids curse of dimensionality.
- Quick baseline before trying complex models.
- Binary or multiclass classification.

## When NOT to Use
- Large datasets (> 50k rows) — prediction is slow (computes distances to all points).
- High-dimensional features (> 50) without dimensionality reduction — Euclidean distance becomes meaningless.
- Mixed numeric + categorical features without proper encoding + scaling.
- Many irrelevant/noisy features — KNN is sensitive to all features equally.
- Highly imbalanced classes without resampling.

## Prerequisites
- **Scaling required**: StandardScaler or MinMaxScaler on all numeric features. KNN is distance-based — different scales = heavy bias.
- **Encoding required**: All categorical features must be encoded (OrdinalEncoder / OneHotEncoder) before training.
- **Missing values**: Must be handled (impute/drop) — sklearn KNN does not support NaN.
- **Optional**: PCA if features > 20 to mitigate curse of dimensionality.

## Hyperparameters

| Parameter | Default | Range | Guide |
|---|---|---|---|
| `n_neighbors` | 5 | 3–25 (odd) | Use odd numbers to avoid ties. Start at 5, tune via CV. Smaller = more complex/overfit, larger = smoother/underfit. |
| `weights` | `'uniform'` | `'uniform'`, `'distance'` | `'distance'` weights closer neighbors more — generally better for noisy data. |
| `metric` | `'minkowski'` | `'euclidean'`, `'manhattan'`, `'minkowski'` | Euclidean is standard. Manhattan is more robust to outliers. |
| `p` | 2 | 1 or 2 | p=2 → Euclidean, p=1 → Manhattan. |
| `algorithm` | `'auto'` | `'auto'`, `'ball_tree'`, `'kd_tree'`, `'brute'` | Leave `'auto'` — sklearn selects automatically. |

## Code Template

### Basic Training & Evaluation

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.neighbors import KNeighborsClassifier
from sklearn.metrics import classification_report, confusion_matrix, accuracy_score
import json

X = df.drop(columns=[target_col])
y = df[target_col]

X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.2, random_state=42, stratify=y
)

model = KNeighborsClassifier(n_neighbors=5, weights='distance', metric='minkowski', p=2)
model.fit(X_train, y_train)

y_pred = model.predict(X_test)

accuracy = accuracy_score(y_test, y_pred)
print(f"Accuracy: {accuracy:.4f}")
print("\nClassification Report:")
print(classification_report(y_test, y_pred))
print("\nConfusion Matrix:")
print(confusion_matrix(y_test, y_pred))

results = {
    "algorithm": "KNN",
    "accuracy": round(accuracy, 4),
    "report": classification_report(y_test, y_pred, output_dict=True)
}
print("\n=== RESULTS_JSON ===")
print(json.dumps(results, default=str))
```

### With Cross-Validation

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.model_selection import cross_val_score
from sklearn.neighbors import KNeighborsClassifier

X = df.drop(columns=[target_col])
y = df[target_col]

model = KNeighborsClassifier(n_neighbors=5, weights='distance')
scores = cross_val_score(model, X, y, cv=5, scoring='accuracy')

print(f"CV Accuracy: {scores.mean():.4f} (+/- {scores.std():.4f})")
print(f"Per-fold scores: {[round(s, 4) for s in scores]}")
```

### Hyperparameter Tuning

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split, GridSearchCV
from sklearn.neighbors import KNeighborsClassifier
from sklearn.metrics import classification_report, accuracy_score
import json

X = df.drop(columns=[target_col])
y = df[target_col]

X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.2, random_state=42, stratify=y
)

param_grid = {
    'n_neighbors': [3, 5, 7, 9, 11],
    'weights': ['uniform', 'distance'],
    'metric': ['euclidean', 'manhattan']
}

grid = GridSearchCV(
    KNeighborsClassifier(),
    param_grid,
    cv=5,
    scoring='accuracy',
    n_jobs=-1
)
grid.fit(X_train, y_train)

print(f"Best params: {grid.best_params_}")
print(f"Best CV score: {grid.best_score_:.4f}")

y_pred = grid.predict(X_test)
accuracy = accuracy_score(y_test, y_pred)
print(f"Test Accuracy: {accuracy:.4f}")
print("\nClassification Report:")
print(classification_report(y_test, y_pred))

results = {
    "algorithm": "KNN (Tuned)",
    "best_params": grid.best_params_,
    "best_cv_score": round(grid.best_score_, 4),
    "test_accuracy": round(accuracy, 4),
    "report": classification_report(y_test, y_pred, output_dict=True)
}
print("\n=== RESULTS_JSON ===")
print(json.dumps(results, default=str))
```

## Evaluation Metrics
- **Accuracy**: Primary metric when classes are balanced.
- **Precision / Recall / F1**: Required for imbalanced data — inspect per-class.
- **Confusion Matrix**: Identify which classes are most often misclassified.
- **CV Score**: Use 5-fold CV for more reliable generalization estimate.

## Common Pitfalls
1. **Forgetting to scale** — features with larger ranges dominate distance. ALWAYS scale before KNN.
2. **k too small** — overfits to noise. Start from 5 and tune upward.
3. **k too large** — underfits, predictions collapse to majority class.
4. **Too many features** — curse of dimensionality makes distance meaningless. Consider PCA.
5. **Using even k** — can cause tie votes. Use odd numbers.
6. **Ignoring class imbalance** — KNN biases toward majority class. Use `weights='distance'` or resample.

## Dataset Size Guidelines

| Size | Rows | Recommendation |
|---|---|---|
| Small | < 1k | Ideal for KNN. Use CV for reliable evaluation. |
| Medium | 1k–10k | Still good. Consider `algorithm='kd_tree'` for speed. |
| Large | 10k–50k | Getting slow. Consider subsampling or Random Forest. |
| Very Large | > 50k | Not recommended. Use tree-based or linear models. |
