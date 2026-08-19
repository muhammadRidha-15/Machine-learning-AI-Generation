---
id: algorithm.regression.random-forest-regressor
version: 2
owner: system
self_learning: true
---

# Random Forest Regressor

## Overview
Ensemble of hundreds of independent decision trees, each trained on a random bootstrap sample with a random feature subset. Final prediction is the average of all trees. Very robust to outliers, accurate, and resistant to overfitting compared to a single tree.

## When to Use
- **Default go-to regressor for tabular data** — when in doubt, start here.
- Non-linear, complex feature-target relationships.
- Mixed numeric and categorical data (after encoding).
- Data with outliers or noise — RF is very robust via averaging.
- Reliable feature importance needed.
- Medium to large datasets.

## When NOT to Use
- Very small datasets (< 100 rows) — insufficient data for bootstrap aggregation.
- Interpretability required — RF is a black box (use Decision Tree or Linear Regression).
- Target needs extrapolation beyond training range — RF cannot extrapolate; predictions are bounded by min/max of training target.
- Ultra-fast inference (< 1ms) — RF is slower than linear models.

## Prerequisites
- **Scaling NOT required** — tree-based, not sensitive to feature scale.
- **Encoding required**: Categoricals must be encoded (OrdinalEncoder recommended).
- **Missing values**: Must be handled.

## Hyperparameters

| Parameter | Default | Range | Guide |
|---|---|---|---|
| `n_estimators` | 100 | 50–500 | Number of trees. More = more stable but slower. 100–200 is enough. |
| `max_depth` | `None` | 5–30, `None` | Depth per tree. `None` = grow fully. Set 10–20 for speed. |
| `min_samples_split` | 2 | 2–20 | Minimum samples to split. Increase for regularization. |
| `min_samples_leaf` | 1 | 1–10 | Minimum samples in leaf. Increase for smoothing. |
| `max_features` | `1.0` | `'sqrt'`, `'log2'`, `1.0`, float | Features per split. `1.0` = all (default for regressor). Try `'sqrt'` or `0.33` to reduce overfitting on noisy data. |
| `n_jobs` | `None` | `-1` | Parallelism. `-1` = all CPU cores. |

## Code Template

### Basic Training & Evaluation

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_squared_error, mean_absolute_error, r2_score
import json

X = df.drop(columns=[target_col])
y = df[target_col]
X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)

model = RandomForestRegressor(n_estimators=200, max_depth=None, n_jobs=-1, random_state=42)
model.fit(X_train, y_train)
y_pred = model.predict(X_test)

r2 = r2_score(y_test, y_pred)
rmse = np.sqrt(mean_squared_error(y_test, y_pred))
mae = mean_absolute_error(y_test, y_pred)

print(f"R2 Score: {r2:.4f}")
print(f"RMSE: {rmse:.4f}")
print(f"MAE: {mae:.4f}")

feat_imp = sorted(zip(X.columns, model.feature_importances_), key=lambda x: x[1], reverse=True)
print("\nTop 10 Feature Importance:")
for feat, imp in feat_imp[:10]:
    print(f"  {feat}: {imp:.4f}")

results = {
    "algorithm": "Random Forest Regressor",
    "r2_score": round(r2, 4), "rmse": round(rmse, 4), "mae": round(mae, 4),
    "feature_importance": {feat: round(float(imp), 4) for feat, imp in feat_imp[:10]}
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
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_squared_error, r2_score
import json

X = df.drop(columns=[target_col])
y = df[target_col]
X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)

param_grid = {
    'n_estimators': [100, 200, 300],
    'max_depth': [10, 15, 20, None],
    'min_samples_split': [2, 5, 10],
    'max_features': ['sqrt', 'log2', 1.0]
}

grid = GridSearchCV(RandomForestRegressor(n_jobs=-1, random_state=42), param_grid, cv=5, scoring='r2', n_jobs=-1)
grid.fit(X_train, y_train)

print(f"Best params: {grid.best_params_}")
print(f"Best CV R2: {grid.best_score_:.4f}")

y_pred = grid.predict(X_test)
print(f"Test R2: {r2_score(y_test, y_pred):.4f}")
print(f"Test RMSE: {np.sqrt(mean_squared_error(y_test, y_pred)):.4f}")

results = {
    "algorithm": "Random Forest Regressor (Tuned)",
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
- **Feature Importance**: `model.feature_importances_` — key RF advantage.
- **OOB Score**: `oob_score=True` → free generalization estimate without separate validation set.

## Common Pitfalls
1. **n_estimators too small** — unstable model. Use at least 100.
2. **Not using n_jobs=-1** — training not parallelized, much slower than necessary.
3. **Cannot extrapolate** — RF predictions bounded by training target range. New targets outside range will be wrong.
4. **Over-tuning** — RF usually works well with defaults. Focus on `n_estimators` and `max_depth`.

## Dataset Size Guidelines

| Size | Rows | Recommendation |
|---|---|---|
| Small | < 500 | Can overfit. Reduce `n_estimators` (50–100), limit `max_depth`. |
| Medium | 500–50k | Sweet spot. Default params work well. |
| Large | 50k–500k | Good. Set `max_depth` 15–20 for speed. |
| Very Large | > 500k | Still OK but slow. Consider XGBoost/LightGBM. |
