---
id: algorithm.classification.random-forest
version: 2
owner: system
self_learning: true
---

# Random Forest Classifier

## Overview
Ensemble of hundreds of independent decision trees, each trained on a random bootstrap sample with a random feature subset. Final prediction via majority voting. Very robust, accurate, and resistant to overfitting compared to a single tree.

## When to Use
- **Default go-to classifier for tabular data** — when in doubt, start here.
- Medium to large datasets.
- Mixed numeric and categorical features (after encoding).
- Non-linear patterns and feature interactions.
- Reliable feature importance needed.
- Data with noise or outliers — RF is very robust.
- Binary or multiclass classification.

## When NOT to Use
- Very small datasets (< 100 rows) — not enough data for bootstrap aggregation.
- Interpretability required — RF is a black box (use Decision Tree instead).
- Ultra-fast inference (< 1ms) — RF is slower than linear models.
- Very high-dimensional sparse data (NB or SVM may be more suitable).

## Prerequisites
- **Scaling NOT required** — tree-based, not sensitive to feature scale.
- **Encoding required**: Categoricals must be encoded. OrdinalEncoder is more efficient for tree-based models.
- **Missing values**: Must be handled — sklearn RF does not support NaN.

## Hyperparameters

| Parameter | Default | Range | Guide |
|---|---|---|---|
| `n_estimators` | 100 | 50–500 | Number of trees. More = more stable but slower. 100–200 is usually enough. |
| `max_depth` | `None` | 5–30, `None` | Depth per tree. `None` = grow fully. Set 10–20 for large datasets for speed. |
| `min_samples_split` | 2 | 2–20 | Minimum samples to split. Increase to prevent overfitting. |
| `min_samples_leaf` | 1 | 1–10 | Minimum samples in leaf. Increase for smoothing. |
| `max_features` | `'sqrt'` | `'sqrt'`, `'log2'`, `None` | Features per split. `'sqrt'` is standard for classification. Provides randomness. |
| `class_weight` | `None` | `None`, `'balanced'`, `'balanced_subsample'` | `'balanced'` for imbalanced data. |
| `n_jobs` | `None` | `-1` | Parallelism. `-1` = use all CPU cores. |
| `random_state` | `None` | integer | Reproducibility. |

## Code Template

### Basic Training & Evaluation

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import classification_report, confusion_matrix, accuracy_score
import json

X = df.drop(columns=[target_col])
y = df[target_col]

X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.2, random_state=42, stratify=y
)

model = RandomForestClassifier(
    n_estimators=200,
    max_depth=None,
    min_samples_split=2,
    min_samples_leaf=1,
    max_features='sqrt',
    n_jobs=-1,
    random_state=42
)
model.fit(X_train, y_train)

y_pred = model.predict(X_test)

accuracy = accuracy_score(y_test, y_pred)
print(f"Accuracy: {accuracy:.4f}")
print("\nClassification Report:")
print(classification_report(y_test, y_pred))
print("\nConfusion Matrix:")
print(confusion_matrix(y_test, y_pred))

importances = model.feature_importances_
feat_imp = sorted(zip(X.columns, importances), key=lambda x: x[1], reverse=True)
print("\nTop 10 Feature Importance:")
for feat, imp in feat_imp[:10]:
    print(f"  {feat}: {imp:.4f}")

results = {
    "algorithm": "Random Forest",
    "accuracy": round(accuracy, 4),
    "n_estimators": 200,
    "feature_importance": {feat: round(imp, 4) for feat, imp in feat_imp[:10]},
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
from sklearn.ensemble import RandomForestClassifier

X = df.drop(columns=[target_col])
y = df[target_col]

model = RandomForestClassifier(n_estimators=200, max_features='sqrt', n_jobs=-1, random_state=42)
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
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import classification_report, accuracy_score
import json

X = df.drop(columns=[target_col])
y = df[target_col]

X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.2, random_state=42, stratify=y
)

param_grid = {
    'n_estimators': [100, 200, 300],
    'max_depth': [10, 15, 20, None],
    'min_samples_split': [2, 5, 10],
    'max_features': ['sqrt', 'log2']
}

grid = GridSearchCV(
    RandomForestClassifier(n_jobs=-1, random_state=42),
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
    "algorithm": "Random Forest (Tuned)",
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
- **Precision / Recall / F1**: Required for imbalanced data.
- **Confusion Matrix**: Error pattern per class.
- **Feature Importance**: `model.feature_importances_` — a key RF advantage.
- **OOB Score**: `oob_score=True` → generalization estimate without a separate validation set.

## Common Pitfalls
1. **n_estimators too small** — model is unstable. Use at least 100, ideally 200+.
2. **Not setting random_state** — results not reproducible across runs.
3. **max_depth=None on large datasets** — slow training, high memory. Set a finite depth.
4. **Not using n_jobs=-1** — training is not parallelized, much slower than necessary.
5. **Ignoring class_weight on imbalanced data** — RF biases toward majority class.
6. **Over-tuning** — RF usually works well with defaults. Focus on `n_estimators` and `max_depth`.

## Dataset Size Guidelines

| Size | Rows | Recommendation |
|---|---|---|
| Small | < 500 | Can overfit. Reduce `n_estimators` (50–100), limit `max_depth` (5–10). |
| Medium | 500–50k | Sweet spot. Default params usually good. |
| Large | 50k–500k | Good. Set `max_depth` 15–20 for speed. |
| Very Large | > 500k | Still OK but slow. Consider XGBoost/LightGBM for efficiency. |
