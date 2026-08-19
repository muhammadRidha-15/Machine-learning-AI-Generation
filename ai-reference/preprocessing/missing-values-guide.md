---
id: preprocessing.missing-values
version: 1
owner: system
self_learning: true
---

---
id: preprocessing.missing-values
version: 1
owner: system
self_learning: true
---

---
id: preprocessing.missing-values
version: 1
owner: system
self_learning: true
---

# Missing Values Guide

## Objective
Remove NaNs/nulls from features prior to scaling, encoding, or training, as most sklearn estimators do not support missing values natively.

## When to Use
- Columns with missing values exist in numerical or categorical features.
- Always executed before encoding, scaling, feature selection, and model training.

## Decision Logic

| Condition | Technique |
|---|---|
| Numerical, missing ≤ 40%, skewed distribution or outliers present | Median imputation |
| Numerical, missing ≤ 40%, relatively normal distribution | Mean imputation |
| Categorical, missing ≤ 40% | Most-frequent imputation or fill `"Unknown"` |
| Missing > 60%, not target, low information content | Drop column |
| Proportion of affected rows is very small (< 1–2%) and not systemic bias | Drop rows |
| Missingness has business meaning (e.g., un-filled = not applicable) | Fill with explicit constant |

**Do not add this step if there are no missing values.**
**Do not impute or drop the target column.**

## Techniques and Code Examples

### Median Imputation (Numerical)
Safe for skewed distributions or columns containing outliers. Median is unaffected by extreme values.

```python
from sklearn.impute import SimpleImputer
import pandas as pd

num_cols = df.select_dtypes(include=["number"]).columns.tolist()
# Ensure target is excluded
num_cols = [c for c in num_cols if c != target_col]

imputer = SimpleImputer(strategy="median")
df[num_cols] = imputer.fit_transform(df[num_cols])
```

### Mean Imputation (Normal Numerical)
Only if the distribution is near normal and outliers are low. Mean can shift due to extreme values.

```python
from sklearn.impute import SimpleImputer

imputer = SimpleImputer(strategy="mean")
df[num_cols] = imputer.fit_transform(df[num_cols])
```

### Categorical Imputation (Most-Frequent / Constant)

```python
from sklearn.impute import SimpleImputer

cat_cols = df.select_dtypes(include=["object", "category"]).columns.tolist()
cat_cols = [c for c in cat_cols if c != target_col]

# Option A: Fill with mode (most frequent category)
imputer = SimpleImputer(strategy="most_frequent")
df[cat_cols] = imputer.fit_transform(df[cat_cols])

# Option B: Fill with explicit string constant
df[cat_cols] = df[cat_cols].fillna("Unknown")
```

### Drop High-Missing Columns (> 60%)
Remove columns where missing values exceed the threshold and cannot be meaningfully imputed.

```python
threshold = 0.60
cols_to_drop = [
    c for c in df.columns
    if df[c].isna().mean() > threshold and c != target_col
]
df.drop(columns=cols_to_drop, inplace=True)
```

### Drop Rows (Very Small Proportion)
Only if affected rows are < 2% of total and missingness is not systemic to a specific class.

```python
before = len(df)
df.dropna(inplace=True)
after = len(df)
assert (before - after) / before < 0.02, "Too many rows dropped, please re-check."
```

## Execution Order
First step after the target is separated from features. All subsequent transformations (encoding, scaling) wait for missing values to be cleared.

## Risks and Pitfalls
- **Leakage**: do not fit imputer on the full dataset if a training pipeline exists. Fit only on `X_train`.
- **Mean on skewed data**: shifts the distribution; default to median.
- **Mass row deletion**: can alter class distribution, especially in imbalanced datasets.
- **Do not impute target**: target column must not be filled automatically.

## JSON Step Relevance
```json
{
  "step_type": "missing_values",
  "recommended_technique": "median imputation",
  "technique_reason": "Numerical columns contain missing values. Median is chosen due to skewed distribution and presence of outliers."
}
```
