---
id: algorithm.classification.svm
version: 2
owner: system
self_learning: true
---

# Support Vector Machine (SVM) Classifier

## Overview
SVM finds the optimal hyperplane that maximizes the margin between classes. Uses the kernel trick to map data into higher dimensions, making linearly inseparable data separable. Very effective on high-dimensional data and medium-sized datasets.

## When to Use
- High-dimensional data (many features, even more than samples).
- Non-linear, complex decision boundaries (with RBF/poly kernel).
- Small to medium datasets (< 50k rows) — SVM is very accurate in this range.
- Binary classification (also supports multiclass via OvO/OvR).
- Text / NLP data after TF-IDF vectorization.
- Clear margin of separation between classes needed.

## When NOT to Use
- Large datasets (> 50k rows) — training is O(n^2) to O(n^3), very slow.
- Heavy noise and class overlap — SVM can overfit or converge slowly.
- Prediction probabilities needed — SVM doesn't output probabilities by default; `probability=True` is slow.
- Interpretability required — non-linear kernel SVM is a black box.
- Highly imbalanced data without handling.

## Prerequisites
- **Scaling required**: StandardScaler on all numeric features. SVM is EXTREMELY sensitive to scale — RBF kernel uses Euclidean distance.
- **Encoding required**: Categoricals must be encoded (OneHotEncoder or OrdinalEncoder).
- **Missing values**: Must be handled.
- **Optional**: PCA if features > 100 to speed up training.

## Hyperparameters

| Parameter | Default | Range | Guide |
|---|---|---|---|
| `C` | `1.0` | `0.01`–`1000` | Regularization. Small = wide margin (underfit). Large = narrow margin, fits data tightly (overfit). Tune on log-scale. |
| `kernel` | `'rbf'` | `'linear'`, `'rbf'`, `'poly'`, `'sigmoid'` | `'rbf'` is best default for non-linear. `'linear'` if data is linearly separable and many features. |
| `gamma` | `'scale'` | `'scale'`, `'auto'`, float | Influence radius per support vector. `'scale'` = 1/(n_features * X.var()). Small = smooth boundary. Large = overfit. |
| `degree` | 3 | 2–5 | Only for `kernel='poly'`. Higher = more flexible but slower. |
| `class_weight` | `None` | `None`, `'balanced'` | `'balanced'` for imbalanced data. |
| `probability` | `False` | `True`, `False` | Enables `predict_proba()`. Makes training significantly slower (internal 5-fold CV). Only enable if probabilities are needed. |

## Code Template

### Basic Training & Evaluation

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.svm import SVC
from sklearn.metrics import classification_report, confusion_matrix, accuracy_score
import json

X = df.drop(columns=[target_col])
y = df[target_col]

X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.2, random_state=42, stratify=y
)

model = SVC(
    C=1.0,
    kernel='rbf',
    gamma='scale',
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

print(f"\nSupport Vectors per class: {model.n_support_}")
print(f"Total Support Vectors: {sum(model.n_support_)}")

results = {
    "algorithm": "SVM (RBF Kernel)",
    "accuracy": round(accuracy, 4),
    "n_support_vectors": int(sum(model.n_support_)),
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
from sklearn.svm import SVC

X = df.drop(columns=[target_col])
y = df[target_col]

model = SVC(C=1.0, kernel='rbf', gamma='scale', random_state=42)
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
from sklearn.svm import SVC
from sklearn.metrics import classification_report, accuracy_score
import json

X = df.drop(columns=[target_col])
y = df[target_col]

X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.2, random_state=42, stratify=y
)

param_grid = {
    'C': [0.1, 1.0, 10.0, 100.0],
    'kernel': ['rbf', 'linear'],
    'gamma': ['scale', 'auto', 0.01, 0.1]
}

grid = GridSearchCV(
    SVC(random_state=42),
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
    "algorithm": "SVM (Tuned)",
    "best_params": {k: str(v) for k, v in grid.best_params_.items()},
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
- **Support Vector count**: Too many SVs relative to total data = model may be overfitting or data is very noisy.
- **ROC-AUC**: If `probability=True`, use `predict_proba()`.

## Common Pitfalls
1. **Forgetting to scale** — SVM is THE MOST sensitive algorithm to feature scale. Without scaling, performance is terrible. ALWAYS StandardScaler.
2. **Dataset too large** — SVM training is O(n^2)–O(n^3). > 50k rows = very slow, likely exceeds 30s timeout. Use LinearSVC for large linear cases.
3. **Gamma too large** — severe overfitting with very complex decision boundary. Use `'scale'` as default.
4. **C too large** — model fits training data tightly including noise. Tune via CV.
5. **Enabling probability=True unnecessarily** — significantly slows training (internal 5-fold CV). Only enable if `predict_proba()` is needed.
6. **Using poly kernel with high degree** — very slow and often overfits. Start with RBF.

## Dataset Size Guidelines

| Size | Rows | Recommendation |
|---|---|---|
| Small | < 1k | Ideal for SVM. RBF kernel generally best. |
| Medium | 1k–10k | Still good. Training takes a few seconds. |
| Large | 10k–50k | Getting slow. Consider LinearSVC or Random Forest. |
| Very Large | > 50k | Not recommended — likely timeout. Use tree-based models (RF/XGBoost). |
