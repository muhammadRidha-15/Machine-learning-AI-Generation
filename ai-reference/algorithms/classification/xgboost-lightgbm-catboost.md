---
id: algorithm.classification.xgboost-lightgbm
version: 2
owner: system
self_learning: true
---

# XGBoost / LightGBM / CatBoost Classifier

## Overview
Modern gradient boosting ensemble that builds decision trees sequentially — each new tree corrects errors of the previous ones. XGBoost, LightGBM, and CatBoost are three popular implementations. Consistently the top-performing algorithm for tabular data in competitions and production.

## Variants

| Library | Class | Key Advantage |
|---|---|---|
| XGBoost | `xgboost.XGBClassifier` | Built-in L1/L2 regularization, most battle-tested |
| LightGBM | `lightgbm.LGBMClassifier` | Histogram-based splitting, very fast on large datasets |
| CatBoost | `catboost.CatBoostClassifier` | Native categorical feature support, minimal tuning |

**Default used**: XGBoost (most stable and widely supported via sklearn API).

## When to Use
- **Best performer for tabular data** — if accuracy is top priority, start here.
- Medium to very large datasets.
- Mixed numeric and categorical features.
- Data with missing values (XGBoost handles natively).
- Non-linear patterns and complex feature interactions.
- Competitions and benchmarking — almost always a top model.
- Binary and multiclass classification.

## When NOT to Use
- Very small datasets (< 200 rows) — high overfitting risk, strong regularization required.
- Interpretability required — although SHAP exists, the model itself is complex.
- Very high-dimensional sparse data (> 10k features) without feature selection.

## Prerequisites
- **Scaling NOT required** — tree-based, not sensitive to feature scale.
- **Encoding**: XGBoost sklearn API requires numeric inputs. Categoricals must be encoded (OrdinalEncoder recommended for tree-based).
- **Missing values**: XGBoost natively supports NaN (internal split on missing). For pipeline safety, still handle in preprocessing.

## Hyperparameters (XGBoost)

| Parameter | Default | Range | Guide |
|---|---|---|---|
| `n_estimators` | 100 | 50–1000 | Number of boosting rounds. More = more complex. Use `early_stopping_rounds` for optimal. |
| `max_depth` | 6 | 3–12 | Depth per tree. Deeper = more complex/overfit. 4–8 usually optimal. |
| `learning_rate` | 0.3 | 0.01–0.3 | Step size shrinkage. Smaller = needs more trees but generalizes better. 0.05–0.1 recommended. |
| `subsample` | 1.0 | 0.5–1.0 | Sample fraction per tree. < 1.0 = stochastic boosting, reduces overfitting. |
| `colsample_bytree` | 1.0 | 0.3–1.0 | Feature fraction per tree. < 1.0 = more random, reduces overfitting. |
| `min_child_weight` | 1 | 1–10 | Minimum sum of instance weight in leaf. Increase to prevent overfitting. |
| `reg_alpha` | 0 | 0–10 | L1 regularization. Increase for sparsity (feature selection). |
| `reg_lambda` | 1 | 0–10 | L2 regularization. Increase to prevent overfitting. |
| `scale_pos_weight` | 1 | ratio | For imbalanced binary: set = count(negative)/count(positive). |
| `eval_metric` | `'logloss'` | `'logloss'`, `'error'`, `'auc'`, `'mlogloss'` | Evaluation metric. |
| `use_label_encoder` | `False` | `False` | Always False (deprecated warning). |
| `random_state` | `None` | integer | Reproducibility. |

## Code Template

### Basic Training & Evaluation

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.metrics import classification_report, confusion_matrix, accuracy_score
import json

try:
    from xgboost import XGBClassifier
    xgb_available = True
except ImportError:
    xgb_available = False

if not xgb_available:
    from sklearn.ensemble import GradientBoostingClassifier as XGBClassifier

X = df.drop(columns=[target_col])
y = df[target_col]

from sklearn.preprocessing import LabelEncoder
le = None
if y.dtype == 'object' or y.dtype.name == 'category':
    le = LabelEncoder()
    y = pd.Series(le.fit_transform(y), name=target_col)

X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.2, random_state=42, stratify=y
)

if xgb_available:
    model = XGBClassifier(
        n_estimators=200, max_depth=6, learning_rate=0.1,
        subsample=0.8, colsample_bytree=0.8,
        use_label_encoder=False, eval_metric='logloss', random_state=42
    )
else:
    model = XGBClassifier(
        n_estimators=200, max_depth=6, learning_rate=0.1,
        subsample=0.8, random_state=42
    )

model.fit(X_train, y_train)
y_pred = model.predict(X_test)

if le is not None:
    y_test_display = pd.Series(le.inverse_transform(y_test))
    y_pred_display = le.inverse_transform(y_pred)
else:
    y_test_display = y_test
    y_pred_display = y_pred

accuracy = accuracy_score(y_test, y_pred)
print(f"Accuracy: {accuracy:.4f}")
print("\nClassification Report:")
print(classification_report(y_test_display, y_pred_display))
print("\nConfusion Matrix:")
print(confusion_matrix(y_test_display, y_pred_display))

if hasattr(model, 'feature_importances_'):
    importances = model.feature_importances_
    feat_imp = sorted(zip(X.columns, importances), key=lambda x: x[1], reverse=True)
    print("\nTop 10 Feature Importance:")
    for feat, imp in feat_imp[:10]:
        print(f"  {feat}: {imp:.4f}")

results = {
    "algorithm": "XGBoost",
    "accuracy": round(accuracy, 4),
    "report": classification_report(y_test_display, y_pred_display, output_dict=True)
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
from sklearn.preprocessing import LabelEncoder
import json

try:
    from xgboost import XGBClassifier
    xgb_available = True
except ImportError:
    xgb_available = False
    from sklearn.ensemble import GradientBoostingClassifier as XGBClassifier

X = df.drop(columns=[target_col])
y = df[target_col]

if y.dtype == 'object' or y.dtype.name == 'category':
    le = LabelEncoder()
    y = pd.Series(le.fit_transform(y), name=target_col)

if xgb_available:
    model = XGBClassifier(n_estimators=200, max_depth=6, learning_rate=0.1, use_label_encoder=False, eval_metric='logloss', random_state=42)
else:
    model = XGBClassifier(n_estimators=200, max_depth=6, learning_rate=0.1, random_state=42)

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
from sklearn.metrics import classification_report, accuracy_score
from sklearn.preprocessing import LabelEncoder
import json

try:
    from xgboost import XGBClassifier
    xgb_available = True
except ImportError:
    xgb_available = False
    from sklearn.ensemble import GradientBoostingClassifier as XGBClassifier

X = df.drop(columns=[target_col])
y = df[target_col]

le = None
if y.dtype == 'object' or y.dtype.name == 'category':
    le = LabelEncoder()
    y = pd.Series(le.fit_transform(y), name=target_col)

X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.2, random_state=42, stratify=y
)

param_grid = {
    'n_estimators': [100, 200, 300],
    'max_depth': [3, 5, 7],
    'learning_rate': [0.01, 0.05, 0.1],
    'subsample': [0.7, 0.8, 1.0]
}

if xgb_available:
    base_model = XGBClassifier(use_label_encoder=False, eval_metric='logloss', random_state=42)
else:
    base_model = XGBClassifier(random_state=42)

grid = GridSearchCV(base_model, param_grid, cv=5, scoring='accuracy', n_jobs=-1)
grid.fit(X_train, y_train)

print(f"Best params: {grid.best_params_}")
print(f"Best CV score: {grid.best_score_:.4f}")

y_pred = grid.predict(X_test)
accuracy = accuracy_score(y_test, y_pred)
print(f"Test Accuracy: {accuracy:.4f}")

if le is not None:
    y_test_d = pd.Series(le.inverse_transform(y_test))
    y_pred_d = le.inverse_transform(y_pred)
else:
    y_test_d, y_pred_d = y_test, y_pred

print("\nClassification Report:")
print(classification_report(y_test_d, y_pred_d))

results = {
    "algorithm": "XGBoost (Tuned)",
    "best_params": {k: str(v) for k, v in grid.best_params_.items()},
    "best_cv_score": round(grid.best_score_, 4),
    "test_accuracy": round(accuracy, 4),
    "report": classification_report(y_test_d, y_pred_d, output_dict=True)
}
print("\n=== RESULTS_JSON ===")
print(json.dumps(results, default=str))
```

## Evaluation Metrics
- **Accuracy**: Primary metric when classes are balanced.
- **Precision / Recall / F1**: Required for imbalanced data.
- **ROC-AUC**: XGBoost produces good probabilities.
- **Log Loss**: Evaluates prediction probability quality.
- **Feature Importance**: `model.feature_importances_` (gain, weight, or cover).
- **Confusion Matrix**: Error pattern per class.

## Common Pitfalls
1. **Overfitting without regularization** — set `max_depth` 4–8, use `subsample < 1.0` and `colsample_bytree < 1.0`.
2. **Learning rate too high** — 0.3 (default) often overfits. Lower to 0.05–0.1 and increase `n_estimators`.
3. **Not encoding string target** — XGBoost requires numeric integer target. ALWAYS LabelEncoder if target is string.
4. **Not setting `use_label_encoder=False`** — produces deprecation warning on XGBoost >= 1.3.
5. **GridSearchCV with too many combinations** — XGBoost is slow for large grids. Use RandomizedSearchCV for large param space.
6. **Not handling imbalanced data** — use `scale_pos_weight` for binary or `sample_weight` for multiclass.
7. **XGBoost not installed** — fallback to `sklearn.ensemble.GradientBoostingClassifier` with similar API but slower.

## Dataset Size Guidelines

| Size | Rows | Recommendation |
|---|---|---|
| Small | < 500 | High overfit risk. Strong regularization (`max_depth` 3–5, `learning_rate` 0.01). |
| Medium | 500–50k | Sweet spot. Default tuning usually good enough. |
| Large | 50k–500k | Excellent. XGBoost is very efficient. Use `tree_method='hist'` for speed. |
| Very Large | > 500k | Consider LightGBM (faster) or subsampling. |
