---
id: preprocessing.scaling-normalization
version: 1
owner: system
self_learning: true
---

# Scaling & Normalization Guide

## Objective
Standardize the scale of numerical features so that distance, margin, or gradient-based algorithms are not dominated by features with large value ranges.

## When to Use
- Scale-sensitive algorithms: Logistic Regression, Linear Regression, SVM, KNN, KMeans, PCA, Neural Networks.
- Numerical features have vastly different value ranges (e.g., `age` 0–100 vs. `income` 0–1,000,000).
- **Tree-based models (Random Forest, XGBoost, LightGBM, CatBoost) do not require scaling.**

## Decision Logic

| Condition | Technique |
|---|---|
| Default for linear models, SVM, PCA, KMeans, Neural Networks | StandardScaler |
| Requires fixed output range [0, 1], bounded features | MinMaxScaler |
| Unhandled large outliers present | RobustScaler |
| Tree-based algorithms (RF, XGBoost, LightGBM) | No scaling required |
| Per-sample normalization (rarely used for tabular data) | Normalizer |

**Do not scale one-hot encoded or ID columns.**
**Do not scale the target column unless there is an explicit reason (e.g., regression with extreme target range).**

## Techniques and Code Examples

### StandardScaler (Default)
Transforms the distribution to mean=0, std=1. Suitable for linear models, SVM, PCA, KMeans.

```python
from sklearn.preprocessing import StandardScaler
import pandas as pd

num_cols = df.select_dtypes(include=["number"]).columns.tolist()
# Only scale original numerical columns, not one-hot columns (0/1) or target
cols_to_scale = [
    c for c in num_cols
    if c != target_col and df[c].nunique() > 2
]

scaler = StandardScaler()
df[cols_to_scale] = scaler.fit_transform(df[cols_to_scale])
```

### MinMaxScaler (Range [0, 1])
Transforms all values to the range [0, 1]. Sensitive to outliers.

```python
from sklearn.preprocessing import MinMaxScaler

scaler = MinMaxScaler()
df[cols_to_scale] = scaler.fit_transform(df[cols_to_scale])
```

### RobustScaler (With Outliers)
Uses median and IQR as the scaling base — unaffected by extreme outliers.

```python
from sklearn.preprocessing import RobustScaler

scaler = RobustScaler()
df[cols_to_scale] = scaler.fit_transform(df[cols_to_scale])
```

### Scaling in Pipeline (Train/Test Split)
For real training pipelines, fit the scaler **only on the train set** and transform the test set.

```python
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import Pipeline
from sklearn.linear_model import LogisticRegression

# Fit only on X_train — no data leakage
scaler = StandardScaler()
X_train_scaled = scaler.fit_transform(X_train[cols_to_scale])
X_test_scaled = scaler.transform(X_test[cols_to_scale])  # transform only, do not refit
```

Or use sklearn Pipeline for automatic execution:

```python
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.linear_model import LogisticRegression

pipeline = Pipeline([
    ("scaler", StandardScaler()),
    ("model", LogisticRegression())
])
pipeline.fit(X_train, y_train)
score = pipeline.score(X_test, y_test)
```

## Execution Order
After missing values are handled and encoding is completed. Before model training.

## Risks and Pitfalls
- **Scaling before imputation**: may cause errors because NaNs cannot be scaled.
- **Scaling all columns without filtering**: one-hot columns (0/1) or IDs must not be scaled.
- **Fitting scaler on the full dataset**: data leakage — scaler sees test set statistics during fit.
- **Extreme outliers + StandardScaler**: scaling results may be poor. Use RobustScaler or handle outliers first.

## JSON Step Relevance
```json
{
  "step_type": "scaling",
  "recommended_technique": "standard scaling",
  "technique_reason": "Linear/SVM models are sensitive to differences in numerical feature scales. StandardScaler transforms values to mean=0, std=1."
}
```
