---
id: algorithm.regression.xgboost-lightgbm-regressor
version: 2
owner: system
self_learning: true
---

# XGBoost & LightGBM Regressor

## Overview
Modern gradient boosting regressor — builds decision trees sequentially, each tree correcting residual errors of the previous ones. XGBoost and LightGBM are the most popular implementations. Consistently top performer for regression on tabular data.

## Variants

| Library | Class | Key Advantage |
|---|---|---|
| XGBoost | `xgboost.XGBRegressor` | Built-in L1/L2 regularization, most battle-tested |
| LightGBM | `lightgbm.LGBMRegressor` | Histogram-based splitting, very fast on large data |
| sklearn GBR | `sklearn.ensemble.GradientBoostingRegressor` | Fallback if XGBoost not installed |

**Default**: XGBoost (most stable and widely supported).

## When to Use
- **Best performer for tabular regression** — when accuracy is top priority.
- Non-linear, complex feature-target relationships.
- Mixed numeric and categorical features.
- Medium to very large datasets.
- Feature importance needed.

## When NOT to Use
- Very small datasets (< 200 rows) — high overfitting without strong regularization.
- Full interpretability required — although SHAP exists, model is inherently complex.
- Extrapolation beyond training target range needed — gradient boosting cannot extrapolate.

## Prerequisites
- **Scaling NOT required** — tree-based, not sensitive to feature scale.
- **Encoding**: Categoricals must be encoded (OrdinalEncoder recommended).
- **Missing values**: XGBoost natively supports NaN, but for pipeline safety, handle in preprocessing.

## Hyperparameters (XGBoost)

| Parameter | Default | Range | Guide |
|---|---|---|---|
| `n_estimators` | 100 | 50–1000 | Boosting rounds. Use early stopping for optimal count. |
| `max_depth` | 6 | 3–12 | Depth per tree. 4–8 usually optimal. |
| `learning_rate` | 0.3 | 0.01–0.3 | Step size. Smaller = needs more trees, generalizes better. 0.05–0.1 recommended. |
| `subsample` | 1.0 | 0.5–1.0 | Sample fraction per tree. < 1.0 reduces overfitting. |
| `colsample_bytree` | 1.0 | 0.3–1.0 | Feature fraction per tree. < 1.0 reduces overfitting. |
| `min_child_weight` | 1 | 1–10 | Minimum instance weight in leaf. Increase for regularization. |
| `reg_alpha` | 0 | 0–10 | L1 regularization. |
| `reg_lambda` | 1 | 0–10 | L2 regularization. |

## Code Template

### Basic Training & Evaluation

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.metrics import mean_squared_error, mean_absolute_error, r2_score
import json

try:
    from xgboost import XGBRegressor
    xgb_available = True
except ImportError:
    xgb_available = False
    from sklearn.ensemble import GradientBoostingRegressor as XGBRegressor

X = df.drop(columns=[target_col])
y = df[target_col]
X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)

model = XGBRegressor(n_estimators=200, max_depth=6, learning_rate=0.1, subsample=0.8,
                     colsample_bytree=0.8, random_state=42)
model.fit(X_train, y_train)
y_pred = model.predict(X_test)

r2 = r2_score(y_test, y_pred)
rmse = np.sqrt(mean_squared_error(y_test, y_pred))
mae = mean_absolute_error(y_test, y_pred)

print(f"R2 Score: {r2:.4f}")
print(f"RMSE: {rmse:.4f}")
print(f"MAE: {mae:.4f}")

if hasattr(model, 'feature_importances_'):
    feat_imp = sorted(zip(X.columns, model.feature_importances_), key=lambda x: x[1], reverse=True)
    print("\nTop 10 Feature Importance:")
    for feat, imp in feat_imp[:10]:
        print(f"  {feat}: {imp:.4f}")

results = {
    "algorithm": "XGBoost Regressor",
    "r2_score": round(r2, 4), "rmse": round(rmse, 4), "mae": round(mae, 4)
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
from sklearn.metrics import mean_squared_error, r2_score
import json

try:
    from xgboost import XGBRegressor
except ImportError:
    from sklearn.ensemble import GradientBoostingRegressor as XGBRegressor

X = df.drop(columns=[target_col])
y = df[target_col]
X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)

param_grid = {
    'n_estimators': [100, 200, 300],
    'max_depth': [3, 5, 7],
    'learning_rate': [0.01, 0.05, 0.1],
    'subsample': [0.7, 0.8, 1.0]
}

grid = GridSearchCV(XGBRegressor(random_state=42), param_grid, cv=5, scoring='r2', n_jobs=-1)
grid.fit(X_train, y_train)

print(f"Best params: {grid.best_params_}")
print(f"Best CV R2: {grid.best_score_:.4f}")

y_pred = grid.predict(X_test)
print(f"Test R2: {r2_score(y_test, y_pred):.4f}")
print(f"Test RMSE: {np.sqrt(mean_squared_error(y_test, y_pred)):.4f}")

results = {
    "algorithm": "XGBoost Regressor (Tuned)",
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
- **Feature Importance**: `model.feature_importances_` (gain, weight, cover).

## Common Pitfalls
1. **Overfitting without regularization** — set `max_depth` 4–8, `subsample < 1.0`, `colsample_bytree < 1.0`.
2. **Learning rate too high** — default 0.3 often overfits. Lower to 0.05–0.1 and increase `n_estimators`.
3. **Large GridSearchCV** — XGBoost tuning is slow for big grids. Use RandomizedSearchCV.
4. **XGBoost not installed** — fallback to `sklearn.ensemble.GradientBoostingRegressor`.
5. **Cannot extrapolate** — boosted trees predictions bounded by training target range.

## Dataset Size Guidelines

| Size | Rows | Recommendation |
|---|---|---|
| Small | < 500 | High overfit risk. Strong regularization (`max_depth` 3–5, `learning_rate` 0.01). |
| Medium | 500–50k | Sweet spot. Default tuning usually sufficient. |
| Large | 50k–500k | Excellent. Use `tree_method='hist'` for speed. |
| Very Large | > 500k | Consider LightGBM (faster) or subsampling. |
