---
id: preprocessing.feature-engineering
version: 1
owner: system
self_learning: true
---

# Feature Engineering Guide

## Objective
Create more informative derived features from original columns to help models capture relevant patterns more easily.

## When to Use
- Unextracted datetime columns exist.
- Ratios or differences between columns have domain meaning.
- Numerical distributions are highly skewed (log transform).
- Short text columns can be converted into simple statistical features.

## Decision Logic

| Condition | Technique |
|---|---|
| Datetime column present | Extract year, month, day, dayofweek, hour, is_weekend |
| Two numerical columns with ratio relation (income/expense) | Ratio feature |
| Positive numerical, highly skewed distribution (skewness > 1) | Log1p transform |
| Continuous values need grouping (age, price) | Binning/cut |
| Clear domain interaction pattern between two features | Interaction feature |
| Short text/description | Text length, word count as numerical features |

**Do not create speculative features without signals from the dataset profile.**
**Do not use future information or columns dependent on the target.**

## Techniques and Code Examples

### Datetime Feature Extraction
Splits date columns into components directly usable by models.

```python
import pandas as pd

date_cols = df.select_dtypes(include=["datetime64"]).columns.tolist()

for col in date_cols:
    df[f"{col}_year"] = df[col].dt.year
    df[f"{col}_month"] = df[col].dt.month
    df[f"{col}_day"] = df[col].dt.day
    df[f"{col}_dayofweek"] = df[col].dt.dayofweek  # 0=Monday, 6=Sunday
    df[f"{col}_is_weekend"] = df[col].dt.dayofweek.isin([5, 6]).astype(int)
    df[f"{col}_quarter"] = df[col].dt.quarter

# Drop raw datetime columns after extraction
df.drop(columns=date_cols, inplace=True)
```

If date columns are string format, parse them first:

```python
df["order_date"] = pd.to_datetime(df["order_date"], errors="coerce")
```

### Elapsed Time (Difference Between Dates)
Useful when two date columns have a meaningful relationship.

```python
df["account_start"] = pd.to_datetime(df["account_start"], errors="coerce")
df["transaction_date"] = pd.to_datetime(df["transaction_date"], errors="coerce")

# Difference in days
df["days_since_signup"] = (df["transaction_date"] - df["account_start"]).dt.days
```

### Ratio Feature
Creates features from the ratio of two domain-meaningful numerical columns.

```python
# Guard against division by zero
df["revenue_per_visit"] = df["total_revenue"] / (df["visit_count"] + 1e-6)
df["expense_ratio"] = df["expenses"] / (df["income"] + 1e-6)
```

### Log Transform (Skewed Numerical)
Compresses highly skewed distributions to a scale closer to normal.

```python
import numpy as np

skewed_cols = ["income", "transaction_amount", "page_views"]

for col in skewed_cols:
    # log1p is safe for zero; do not use log() directly
    if df[col].min() >= 0:
        df[f"{col}_log"] = np.log1p(df[col])
    # Optional: drop original column if transform is sufficiently representative
    # df.drop(columns=[col], inplace=True)
```

### Binning (Grouping Continuous Values)
Transforms continuous numerical values into meaningful categorical groups.

```python
# Bin age into groups
df["age_group"] = pd.cut(
    df["age"],
    bins=[0, 18, 35, 50, 65, 120],
    labels=["<18", "18-35", "35-50", "50-65", "65+"]
)
```

### Text-Based Features (Short Text)
For short description columns, simple statistical features are often more useful than full vectorization.

```python
df["desc_length"] = df["description"].str.len().fillna(0)
df["desc_word_count"] = df["description"].str.split().str.len().fillna(0)
df["has_description"] = df["description"].notna().astype(int)
```

## Execution Order
After missing values and type parsing (datetime/text). Before encoding (as new features may be categorical) and feature selection.

## Risks and Pitfalls
- **Target leakage**: do not use features calculated from information available after the target occurs.
- **Log transform on negative/zero values**: use `log1p` or guard `min >= 0`.
- **Excessive interaction features**: adds noise and slows down training without clear benefit.
- **Aggregate features from full dataset**: if using `groupby` for aggregates, fit only on the train set.

## JSON Step Relevance
```json
{
  "step_type": "feature_engineering",
  "recommended_technique": "datetime feature extraction",
  "technique_reason": "Raw date columns are not directly meaningful to models. Extracting year, month, and dayofweek yields usable temporal signals."
}
```
