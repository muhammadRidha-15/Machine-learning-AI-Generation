---
id: preprocessing.scaling-normalization
version: 1
owner: system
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

target_col = "final_exam_score" # Replace with actual target column
exclude_cols = {target_col, "student_id", "split_set"} | {c for c in df.columns if c.lower() == "id" or c.lower().endswith("_id") or c.startswith("final_grade")}
num_cols = df.select_dtypes(include=["number"]).columns.tolist()

# Only scale original numerical features with continuous range (> 2 unique values), not 0/1 dummies, targets, or IDs
cols_to_scale = [
    c for c in num_cols
    if c not in exclude_cols and df[c].nunique() > 2
]

if cols_to_scale:
    scaler = StandardScaler()
    if "split_set" in df.columns:
        is_train = df["split_set"] == "train"
        scaler.fit(df.loc[is_train, cols_to_scale])
        df[cols_to_scale] = scaler.transform(df[cols_to_scale])
    else:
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

## Diagnostic Plot (Inline)

Optional single read-only histogram grid comparing up to 6 representative numeric features on training rows after scaling. Never plot `test` rows.

```python
import matplotlib.pyplot as plt

plot_df = df[df["split_set"] == "train"] if "split_set" in df.columns else df
cols = [c for c in plot_df.select_dtypes("number").columns if c != target_col][:6]
if cols:
    fig, axes = plt.subplots(1, len(cols), figsize=(2.2 * len(cols), 2.6), squeeze=False)
    for ax, col in zip(axes[0], cols):
        ax.hist(plot_df[col].dropna(), bins=20)
        ax.set_title(col, fontsize=8)
    fig.suptitle("Distribusi fitur train setelah scaling")
    plt.tight_layout(); plt.show(); plt.close()
```

Capture "before" values before `scaler.transform` if a before/after comparison is wanted; the plotting block itself stays read-only.

## JSON Step Relevance
```json
{
  "step_type": "scaling",
  "recommended_technique": "standard scaling",
  "technique_reason": "Linear/SVM models are sensitive to differences in numerical feature scales. StandardScaler transforms values to mean=0, std=1."
}
```
