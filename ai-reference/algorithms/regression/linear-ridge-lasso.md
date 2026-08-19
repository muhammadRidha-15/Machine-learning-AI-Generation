---
id: algorithm.regression.linear-ridge-lasso
version: 2
owner: system
self_learning: true
---

# Linear, Ridge & Lasso Regression

## Overview
Linear regression family predicting a continuous target as a weighted linear combination of features. OLS minimizes sum of squared residuals without regularization. Ridge (L2) penalizes coefficient magnitude. Lasso (L1) penalizes absolute coefficients, driving some to zero (automatic feature selection). ElasticNet combines L1 and L2.

## Variants

| Variant | Class | Key Advantage |
|---|---|---|
| Linear Regression | `sklearn.linear_model.LinearRegression` | Pure OLS, most interpretable, no hyperparameters |
| Ridge | `sklearn.linear_model.Ridge` | L2 regularization, stable under multicollinearity |
| Lasso | `sklearn.linear_model.Lasso` | L1 regularization, automatic feature selection (coefficients → 0) |
| ElasticNet | `sklearn.linear_model.ElasticNet` | L1 + L2 combined, flexible for both regularization needs |

## When to Use
- Approximately linear relationship between features and target.
- Fast, interpretable regression baseline — always compare complex models against this.
- Interpretability required — coefficients show direction and strength of each feature's influence.
- Large datasets — highly scalable and fast.
- Redundant or correlated features — Ridge/Lasso handles this.
- Automatic feature selection needed — use Lasso.

## When NOT to Use
- Highly non-linear feature-target relationship — linear model will underfit badly.
- Many unengineered feature interactions.
- Extreme outliers without handling — OLS is very sensitive to outliers.
- Discrete / categorical target — this is a regression model, not a classifier.

## Prerequisites
- **Scaling required**: StandardScaler on all numeric features. Regularization (Ridge/Lasso) is sensitive to scale — large-scale features get disproportionate penalty.
- **Encoding required**: Categoricals must be encoded (OneHotEncoder for nominal).
- **Missing values**: Must be handled.
- **Multicollinearity**: OLS is unstable with highly correlated features. Use Ridge or drop one.
- **Optional**: PolynomialFeatures to capture mild non-linearity.

## Hyperparameters

### Ridge

| Parameter | Default | Range | Guide |
|---|---|---|---|
| `alpha` | `1.0` | `0.001`–`1000` | L2 regularization strength. Larger = more constrained. Tune on log-scale. |
| `solver` | `'auto'` | `'auto'`, `'svd'`, `'cholesky'`, `'lsqr'`, `'saga'` | Leave `'auto'`. Use `'saga'` for very large datasets. |

### Lasso

| Parameter | Default | Range | Guide |
|---|---|---|---|
| `alpha` | `1.0` | `0.0001`–`100` | L1 regularization strength. Too large = too many features zeroed out. |
| `max_iter` | 1000 | 1000–50000 | Increase if "not converged" warning appears. |

### ElasticNet

| Parameter | Default | Range | Guide |
|---|---|---|---|
| `alpha` | `1.0` | `0.0001`–`100` | Total regularization strength. |
| `l1_ratio` | `0.5` | `0.0`–`1.0` | L1 vs L2 proportion. `1.0` = pure Lasso. `0.0` = pure Ridge. |

## Code Template

### Basic Training & Evaluation

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_squared_error, mean_absolute_error, r2_score
import json

X = df.drop(columns=[target_col])
y = df[target_col]

X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.2, random_state=42
)

model = Ridge(alpha=1.0)
model.fit(X_train, y_train)

y_pred = model.predict(X_test)

mse = mean_squared_error(y_test, y_pred)
rmse = np.sqrt(mse)
mae = mean_absolute_error(y_test, y_pred)
r2 = r2_score(y_test, y_pred)

print(f"R2 Score: {r2:.4f}")
print(f"RMSE: {rmse:.4f}")
print(f"MAE: {mae:.4f}")

coef_imp = sorted(zip(X.columns, model.coef_), key=lambda x: abs(x[1]), reverse=True)
print("\nTop 10 Feature Coefficients:")
for feat, coef in coef_imp[:10]:
    print(f"  {feat}: {coef:.4f}")

results = {
    "algorithm": "Ridge Regression",
    "r2_score": round(r2, 4),
    "rmse": round(rmse, 4),
    "mae": round(mae, 4),
    "intercept": round(float(model.intercept_), 4),
    "top_features": {feat: round(float(coef), 4) for feat, coef in coef_imp[:10]}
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
from sklearn.linear_model import Ridge

X = df.drop(columns=[target_col])
y = df[target_col]

model = Ridge(alpha=1.0)
scores = cross_val_score(model, X, y, cv=5, scoring='r2')

print(f"CV R2: {scores.mean():.4f} (+/- {scores.std():.4f})")
print(f"Per-fold scores: {[round(s, 4) for s in scores]}")
```

### Hyperparameter Tuning (Ridge vs Lasso)

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split, GridSearchCV
from sklearn.linear_model import Ridge, Lasso
from sklearn.metrics import mean_squared_error, r2_score
import json

X = df.drop(columns=[target_col])
y = df[target_col]

X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)

best_score = -999
best_name = ""
best_model = None

ridge_grid = GridSearchCV(
    Ridge(), {'alpha': [0.01, 0.1, 1.0, 10.0, 100.0]},
    cv=5, scoring='r2', n_jobs=-1
)
ridge_grid.fit(X_train, y_train)
if ridge_grid.best_score_ > best_score:
    best_score = ridge_grid.best_score_
    best_name = f"Ridge (alpha={ridge_grid.best_params_['alpha']})"
    best_model = ridge_grid

lasso_grid = GridSearchCV(
    Lasso(max_iter=10000), {'alpha': [0.001, 0.01, 0.1, 1.0, 10.0]},
    cv=5, scoring='r2', n_jobs=-1
)
lasso_grid.fit(X_train, y_train)
if lasso_grid.best_score_ > best_score:
    best_score = lasso_grid.best_score_
    best_name = f"Lasso (alpha={lasso_grid.best_params_['alpha']})"
    best_model = lasso_grid

print(f"Best model: {best_name}")
print(f"Best CV R2: {best_score:.4f}")

y_pred = best_model.predict(X_test)
r2 = r2_score(y_test, y_pred)
rmse = np.sqrt(mean_squared_error(y_test, y_pred))

print(f"Test R2: {r2:.4f}")
print(f"Test RMSE: {rmse:.4f}")

results = {
    "algorithm": best_name,
    "best_cv_r2": round(best_score, 4),
    "test_r2": round(r2, 4),
    "test_rmse": round(rmse, 4)
}
print("\n=== RESULTS_JSON ===")
print(json.dumps(results, default=str))
```

## Evaluation Metrics
- **R2 Score**: Proportion of variance explained. 1.0 = perfect. Negative = worse than mean.
- **RMSE**: Error in target units. Sensitive to outliers.
- **MAE**: More robust to outliers than RMSE.
- **Coefficients**: `model.coef_` — direct interpretation of feature influence (after scaling).

## Common Pitfalls
1. **Forgetting to scale before Ridge/Lasso** — regularization penalizes large-scale features disproportionately. ALWAYS scale.
2. **Multicollinearity with OLS** — unstable coefficients. Use Ridge.
3. **Lasso alpha too large** — all coefficients become 0. Start with small alpha.
4. **ConvergenceWarning on Lasso** — increase `max_iter` to 10000+.
5. **Interpreting coefficients without scaling** — coefficient magnitude is meaningless if features have different scales.
6. **Expecting high performance on non-linear data** — this is a linear model. Add PolynomialFeatures or use tree-based.
7. **Severe outliers** — OLS is very sensitive. Consider `HuberRegressor` or handle outliers first.

## Dataset Size Guidelines

| Size | Rows | Recommendation |
|---|---|---|
| Small | < 500 | Good. Use Ridge for stability. |
| Medium | 500–50k | Ideal. Defaults work well. |
| Large | 50k–1M | Very fast. Use `solver='saga'` for Ridge. |
| Very Large | > 1M | Still very efficient. Linear models are the most scalable. |
