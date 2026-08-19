---
id: algorithm.classification.logistic-regression
version: 2
owner: system
self_learning: true
---

# Logistic Regression

## Overview
Classic statistical linear model that predicts class probabilities using the logistic (sigmoid) function. Despite its name, it is a classifier. Very fast, interpretable, and produces well-calibrated probability estimates.

## When to Use
- Strong, fast classification baseline — always compare complex models against LR.
- Accurate, well-calibrated prediction probabilities needed.
- Approximately linear relationship between features and log-odds of target.
- Interpretability matters — coefficients show direction and strength of each feature's influence.
- Large datasets — highly scalable.
- Binary classification (also supports multiclass via OvR or Multinomial).
- Regulated industries requiring explainable models.

## When NOT to Use
- Highly non-linear feature-target relationships — LR cannot capture these without feature engineering.
- Many unengineered feature interactions.
- Very non-linear class boundaries.
- Very high-dimensional sparse data without regularization.

## Prerequisites
- **Scaling required**: StandardScaler or MinMaxScaler. LR uses gradient descent — different feature scales hinder convergence and make coefficients incomparable.
- **Encoding required**: All categoricals must be encoded (OneHotEncoder for nominal, OrdinalEncoder for ordinal).
- **Missing values**: Must be handled.
- **Optional**: Polynomial features / interaction terms to capture non-linearity.
- **Multicollinearity**: Reduce highly correlated features — causes unstable coefficients. Ridge (L2) helps.

## Hyperparameters

| Parameter | Default | Range | Guide |
|---|---|---|---|
| `C` | `1.0` | `0.001`–`100` | Inverse regularization strength. Small = strong regularization (underfit). Large = weak regularization (overfit). Tune on log-scale. |
| `penalty` | `'l2'` | `'l1'`, `'l2'`, `'elasticnet'`, `None` | `'l2'` (Ridge) is standard. `'l1'` (Lasso) for automatic feature selection. `'elasticnet'` combines both. |
| `solver` | `'lbfgs'` | `'lbfgs'`, `'liblinear'`, `'saga'` | `'lbfgs'` for L2 + medium data. `'liblinear'` for L1 + small data. `'saga'` for large data + elasticnet. |
| `max_iter` | 100 | 100–10000 | Convergence iterations. Increase if "not converged" warning appears. |
| `class_weight` | `None` | `None`, `'balanced'` | `'balanced'` for imbalanced data. |
| `multi_class` | `'auto'` | `'auto'`, `'ovr'`, `'multinomial'` | `'auto'` selects automatically. `'multinomial'` for mutually exclusive multiclass. |

## Code Template

### Basic Training & Evaluation

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import classification_report, confusion_matrix, accuracy_score
import json

X = df.drop(columns=[target_col])
y = df[target_col]

X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.2, random_state=42, stratify=y
)

model = LogisticRegression(
    C=1.0,
    penalty='l2',
    solver='lbfgs',
    max_iter=1000,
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

if len(model.classes_) == 2:
    coef_imp = sorted(zip(X.columns, model.coef_[0]), key=lambda x: abs(x[1]), reverse=True)
    print("\nTop 10 Feature Coefficients:")
    for feat, coef in coef_imp[:10]:
        print(f"  {feat}: {coef:.4f}")

results = {
    "algorithm": "Logistic Regression",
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
from sklearn.linear_model import LogisticRegression

X = df.drop(columns=[target_col])
y = df[target_col]

model = LogisticRegression(C=1.0, max_iter=1000, random_state=42)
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
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import classification_report, accuracy_score
import json

X = df.drop(columns=[target_col])
y = df[target_col]

X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.2, random_state=42, stratify=y
)

param_grid = {
    'C': [0.01, 0.1, 1.0, 10.0, 100.0],
    'penalty': ['l1', 'l2'],
    'solver': ['liblinear']
}

grid = GridSearchCV(
    LogisticRegression(max_iter=1000, random_state=42),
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
    "algorithm": "Logistic Regression (Tuned)",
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
- **ROC-AUC**: Ideal for LR — probabilities are well-calibrated. Use `model.predict_proba()`.
- **Confusion Matrix**: Error pattern per class.
- **Coefficients**: `model.coef_` — direct interpretation of each feature's influence.

## Common Pitfalls
1. **Forgetting to scale** — LR coefficients are meaningless if features have different scales. ALWAYS scale.
2. **ConvergenceWarning** — `max_iter` too low. Increase to 1000–5000.
3. **Multicollinearity** — highly correlated features make coefficients unstable. Use L2 regularization or drop one.
4. **Using L1 penalty with incompatible solver** — `'lbfgs'` does not support L1. Use `'liblinear'` or `'saga'`.
5. **Overfitting without regularization** — don't set `C` too large. Default `C=1.0` is usually fine.
6. **Expecting high performance on non-linear data** — LR is linear. Add polynomial features or use a different model.

## Dataset Size Guidelines

| Size | Rows | Recommendation |
|---|---|---|
| Small | < 500 | Good with strong regularization (small C). |
| Medium | 500–50k | Ideal. Default params usually fine. |
| Large | 50k–1M | Very fast. Use `solver='saga'` for performance. |
| Very Large | > 1M | Still very efficient. One of the fastest models for large data. |
