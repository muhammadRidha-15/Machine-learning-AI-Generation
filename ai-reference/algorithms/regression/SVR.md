---
id: algorithm.regression.svr
version: 2
owner: system
self_learning: true
---

# Support Vector Regressor (SVR)

## Overview
SVR predicts continuous values by finding a function with at most epsilon deviation from actual targets while minimizing model complexity. Uses kernel trick to capture non-linear patterns. Effective on small-to-medium datasets with scaled numeric features.

## When to Use
- Small to medium datasets (< 10k rows).
- Non-linear feature-target relationships (with RBF kernel).
- Numeric features already scaled.
- Model robust to outliers needed (epsilon-insensitive loss ignores small errors).
- High-dimensional data (many features, few samples).

## When NOT to Use
- Large datasets (> 10k rows) — training is O(n^2) to O(n^3), very slow. Likely exceeds 30s timeout.
- Many categorical features — SVR is distance-based, not ideal.
- Interpretability required — non-linear kernel SVR is a black box.
- Feature importance needed — SVR does not provide feature importances natively.

## Prerequisites
- **Scaling required**: StandardScaler on ALL numeric features. SVR is EXTREMELY sensitive to scale — RBF kernel uses Euclidean distance.
- **Consider scaling target**: If target range is very large, scale y too (StandardScaler) then inverse-transform predictions.
- **Encoding required**: Categoricals must be encoded.
- **Missing values**: Must be handled.

## Hyperparameters

| Parameter | Default | Range | Guide |
|---|---|---|---|
| `C` | `1.0` | `0.01`–`1000` | Regularization. Small = underfit (wide margin). Large = overfit. Tune log-scale. |
| `kernel` | `'rbf'` | `'linear'`, `'rbf'`, `'poly'` | `'rbf'` is best default for non-linear. `'linear'` for linear relationships. |
| `gamma` | `'scale'` | `'scale'`, `'auto'`, float | Influence radius of support vectors. `'scale'` = 1/(n_features * X.var()). Large = overfit. |
| `epsilon` | `0.1` | `0.01`–`1.0` | Insensitive tube width. Errors within tube are ignored. Larger = more tolerant. |

## Code Template

### Basic Training & Evaluation

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.svm import SVR
from sklearn.metrics import mean_squared_error, mean_absolute_error, r2_score
import json

X = df.drop(columns=[target_col])
y = df[target_col]
X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)

model = SVR(C=1.0, kernel='rbf', gamma='scale', epsilon=0.1)
model.fit(X_train, y_train)
y_pred = model.predict(X_test)

r2 = r2_score(y_test, y_pred)
rmse = np.sqrt(mean_squared_error(y_test, y_pred))
mae = mean_absolute_error(y_test, y_pred)

print(f"R2 Score: {r2:.4f}")
print(f"RMSE: {rmse:.4f}")
print(f"MAE: {mae:.4f}")
print(f"Support Vectors: {model.n_support_}")

results = {
    "algorithm": "SVR (RBF Kernel)",
    "r2_score": round(r2, 4), "rmse": round(rmse, 4), "mae": round(mae, 4),
    "n_support_vectors": int(sum(model.n_support_))
}
print("\n=== RESULTS_JSON ===")
print(json.dumps(results, default=str))
```

### Hyperparameter Tuning

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split, GridSearchCV
from sklearn.svm import SVR
from sklearn.metrics import mean_squared_error, r2_score
import json

X = df.drop(columns=[target_col])
y = df[target_col]
X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)

param_grid = {
    'C': [0.1, 1.0, 10.0, 100.0],
    'kernel': ['rbf', 'linear'],
    'gamma': ['scale', 'auto', 0.01, 0.1],
    'epsilon': [0.01, 0.1, 0.5]
}

grid = GridSearchCV(SVR(), param_grid, cv=5, scoring='r2', n_jobs=-1)
grid.fit(X_train, y_train)

print(f"Best params: {grid.best_params_}")
print(f"Best CV R2: {grid.best_score_:.4f}")

y_pred = grid.predict(X_test)
print(f"Test R2: {r2_score(y_test, y_pred):.4f}")
print(f"Test RMSE: {np.sqrt(mean_squared_error(y_test, y_pred)):.4f}")

results = {
    "algorithm": "SVR (Tuned)",
    "best_params": {k: str(v) for k, v in grid.best_params_.items()},
    "best_cv_r2": round(grid.best_score_, 4),
    "test_r2": round(r2_score(y_test, y_pred), 4)
}
print("\n=== RESULTS_JSON ===")
print(json.dumps(results, default=str))
```

## Evaluation Metrics
- **R2 Score**: Primary metric.
- **RMSE / MAE**: Error in target units.
- **Support Vector count**: Too many SVs relative to total data = possible overfit or very noisy data.

## Common Pitfalls
1. **Forgetting to scale** — SVR is THE MOST sensitive to scale. Without scaling = terrible performance. ALWAYS StandardScaler.
2. **Dataset too large** — SVR training is O(n^2)–O(n^3). > 10k rows will likely timeout at 30s. Use tree-based regressors.
3. **Epsilon too large** — model too tolerant of errors, underfitting.
4. **Gamma too large** — severe overfitting. Use `'scale'` default.
5. **No feature importance** — SVR does not output importances. Use permutation importance if needed.

## Dataset Size Guidelines

| Size | Rows | Recommendation |
|---|---|---|
| Small | < 1k | Ideal for SVR. RBF kernel generally best. |
| Medium | 1k–10k | Still OK. Training takes a few seconds. |
| Large | > 10k | Not recommended — likely timeout. Use RF/XGBoost Regressor. |
