---
id: algorithm.regression.decision-tree-regressor
version: 2
owner: system
self_learning: true
---

# Decision Tree Regressor

## Overview
Builds a decision tree that partitions data into segments based on features, then predicts the mean target value in each leaf node. Captures non-linear patterns without feature scaling, highly interpretable, but prone to overfitting without pruning.

## When to Use
- Non-linear feature-target relationships with complex interactions.
- Interpretability needed — user can inspect decision rules.
- Mixed numeric and categorical data (after encoding).
- Baseline before ensembles (Random Forest / XGBoost Regressor).
- Small to medium datasets.

## When NOT to Use
- High accuracy needed — single tree usually loses to ensembles.
- Noisy data — tree is very sensitive to outliers and noise.
- Very smooth continuous target — tree predicts piecewise constant (staircase-like).
- Stability required — small data changes can produce very different trees.

## Prerequisites
- **Scaling NOT required** — tree splits on thresholds, not distances.
- **Encoding required**: Categoricals must be encoded (OrdinalEncoder preferred for tree-based).
- **Missing values**: Must be handled.

## Hyperparameters

| Parameter | Default | Range | Guide |
|---|---|---|---|
| `max_depth` | `None` | 3–20 | **Most important.** `None` = grows to pure leaves (overfits). Start 5–10. |
| `min_samples_split` | 2 | 2–50 | Minimum samples to split. Increase for regularization. |
| `min_samples_leaf` | 1 | 1–20 | Minimum samples in leaf. Increase for smoothing. |
| `criterion` | `'squared_error'` | `'squared_error'`, `'friedman_mse'`, `'absolute_error'` | Standard is `'squared_error'`. `'absolute_error'` is more outlier-robust but slower. |

## Code Template

### Basic Training & Evaluation

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.tree import DecisionTreeRegressor
from sklearn.metrics import mean_squared_error, mean_absolute_error, r2_score
import json

X = df.drop(columns=[target_col])
y = df[target_col]

X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)

model = DecisionTreeRegressor(max_depth=10, min_samples_split=5, min_samples_leaf=2, random_state=42)
model.fit(X_train, y_train)
y_pred = model.predict(X_test)

r2 = r2_score(y_test, y_pred)
rmse = np.sqrt(mean_squared_error(y_test, y_pred))
mae = mean_absolute_error(y_test, y_pred)

print(f"R2 Score: {r2:.4f}")
print(f"RMSE: {rmse:.4f}")
print(f"MAE: {mae:.4f}")
print(f"Tree depth: {model.get_depth()}, Leaves: {model.get_n_leaves()}")

feat_imp = sorted(zip(X.columns, model.feature_importances_), key=lambda x: x[1], reverse=True)
print("\nTop 10 Feature Importance:")
for feat, imp in feat_imp[:10]:
    print(f"  {feat}: {imp:.4f}")

results = {
    "algorithm": "Decision Tree Regressor",
    "r2_score": round(r2, 4), "rmse": round(rmse, 4), "mae": round(mae, 4),
    "tree_depth": model.get_depth(), "n_leaves": model.get_n_leaves(),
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
from sklearn.tree import DecisionTreeRegressor
from sklearn.metrics import mean_squared_error, r2_score
import json

X = df.drop(columns=[target_col])
y = df[target_col]
X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)

param_grid = {
    'max_depth': [3, 5, 7, 10, 15, None],
    'min_samples_split': [2, 5, 10, 20],
    'min_samples_leaf': [1, 2, 5, 10]
}

grid = GridSearchCV(DecisionTreeRegressor(random_state=42), param_grid, cv=5, scoring='r2', n_jobs=-1)
grid.fit(X_train, y_train)

print(f"Best params: {grid.best_params_}")
print(f"Best CV R2: {grid.best_score_:.4f}")

y_pred = grid.predict(X_test)
print(f"Test R2: {r2_score(y_test, y_pred):.4f}")
print(f"Test RMSE: {np.sqrt(mean_squared_error(y_test, y_pred)):.4f}")

results = {
    "algorithm": "Decision Tree Regressor (Tuned)",
    "best_params": grid.best_params_,
    "best_cv_r2": round(grid.best_score_, 4),
    "test_r2": round(r2_score(y_test, y_pred), 4)
}
print("\n=== RESULTS_JSON ===")
print(json.dumps(results, default=str))
```

## Evaluation Metrics
- **R2 Score**: Proportion of variance explained. Primary metric.
- **RMSE**: Error in target units. Sensitive to outliers.
- **MAE**: More robust to outliers.
- **Feature Importance**: `model.feature_importances_` for interpretation.
- **Tree Depth & Leaves**: Monitor size — too large = overfit.

## Common Pitfalls
1. **max_depth=None** — tree overfits heavily. ALWAYS set `max_depth`.
2. **Piecewise constant predictions** — tree cannot extrapolate. Predictions outside training range = nearest leaf value.
3. **Instability** — small data changes drastically change the tree. Consider Random Forest.
4. **Overfitting on noise** — single tree is very sensitive. Use `min_samples_leaf >= 2`.

## Dataset Size Guidelines

| Size | Rows | Recommendation |
|---|---|---|
| Small | < 1k | OK but high overfit risk. Limit `max_depth` 3–5. |
| Medium | 1k–50k | Ideal. Set `max_depth` 5–15. |
| Large | > 50k | Consider Random Forest / XGBoost Regressor instead. |
