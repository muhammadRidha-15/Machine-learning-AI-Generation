---
id: preprocessing.categorical-encoding
version: 1
owner: system
---

# Categorical Encoding Guide

## Objective
Convert categorical columns into valid numerical representations for ML algorithms.

## When to Use
- Columns with `object`, `string`, or `category` dtype exist.
- Executed after missing values are handled, before scaling and model training.

## Decision Logic

| Condition | Technique | Scikit-Learn / Pandas Code |
|---|---|---|
| Nominal, low cardinality (`unique_counts <= 10`) | One-Hot Encoding | `pd.get_dummies(df, columns=low_card_cols, dtype=int)` |
| High cardinality (`unique_counts > 10`), nominal (e.g. Airline, City, ID) | Frequency Encoding (fit on train only) / Target Encoding (train/OOF only) | `is_train = df['split_set'] == 'train'; freq_map = df.loc[is_train, col].value_counts(normalize=True); df[col] = df[col].map(freq_map).fillna(0)` OR `train_means = df.loc[is_train].groupby(col)[target_col].mean(); df[col] = df[col].map(train_means).fillna(df.loc[is_train, target_col].mean())` |
| Ordinal with clear domain order | Ordinal Encoding with explicit mapping | `OrdinalEncoder(categories=...)` |
| Very rare categories (frequency < 1–5%) | Group rare categories into `"Other"` first | `df[col] = df[col].replace(rare_categories, "Other")` |

**CRITICAL CARDINALITY RULE**:
- If `unique_counts > 10`, **NEVER use One-Hot Encoding**. One-Hot Encoding on high cardinality creates explosive column inflation (dimension explosion) which severely degrades model training.
- Use **Frequency Encoding** (default) or **Target Encoding** for high-cardinality nominal columns. Both maps MUST be fit on training rows only (`split_set == 'train'`, `X_train`, or `is_train`); never compute them on full `df`/`X`.

## Techniques and Code Examples

### One-Hot Encoding (Nominal, Low-Cardinality)
Create separate binary columns for each category. Use `drop="first"` to avoid multicollinearity in linear models.

```python
import pandas as pd

target_col = "final_exam_score" # Replace with actual target column
exclude_cols = {target_col} | {c for c in df.columns if c.lower() == "id" or c.lower().endswith("_id") or c.startswith("final_grade")}
cat_cols = [c for c in df.select_dtypes(include=["object", "category", "string"]).columns if c not in exclude_cols]

# Filter low-cardinality only
low_card_cols = [c for c in cat_cols if df[c].nunique() <= 20]

if low_card_cols:
    df = pd.get_dummies(df, columns=low_card_cols, drop_first=False, dtype=int)
```

For sklearn pipelines (safe when predicting on unseen categories):

```python
from sklearn.preprocessing import OneHotEncoder
from sklearn.compose import ColumnTransformer

encoder = OneHotEncoder(handle_unknown="ignore", sparse_output=False)
ct = ColumnTransformer(
    transformers=[("ohe", encoder, low_card_cols)],
    remainder="passthrough"
)
X_encoded = ct.fit_transform(X_train)
```

### Ordinal Encoding (Ordinal with Clear Order)
Only if real domain order exists. Mapping must be explicit, not automatic.

```python
from sklearn.preprocessing import OrdinalEncoder

# Example: "education_level" column with clear order
ordinal_mapping = [["Elementary", "Junior High", "High School", "Diploma", "Bachelor", "Master", "Doctorate"]]
encoder = OrdinalEncoder(categories=ordinal_mapping, handle_unknown="use_encoded_value", unknown_value=-1)

df[["education_level"]] = encoder.fit_transform(df[["education_level"]])
```

### Frequency Encoding (High-Cardinality, Train-Only)
Replace category values with their occurrence frequency computed from training rows only, then transform all rows with the train map. Does not add new columns.

```python
is_train = df["split_set"] == "train"
high_card_cols = [c for c in cat_cols if df.loc[is_train, c].nunique() > 20]

for col in high_card_cols:
    freq_map = df.loc[is_train, col].value_counts(normalize=True)
    df[col] = df[col].map(freq_map).fillna(0)
```

### Rare Category Grouping
Group categories with training frequency < threshold into `"Other"` label before encoding.

```python
is_train = df["split_set"] == "train"
rare_threshold = 0.01  # categories with train proportion < 1% considered rare

for col in cat_cols:
    freq = df.loc[is_train, col].value_counts(normalize=True)
    rare_categories = freq[freq < rare_threshold].index
    df[col] = df[col].replace(rare_categories, "Other")
```

### Target Encoding (Supervised, High-Cardinality, Train-Only)
Replace categories with the target mean per category. **Fit on train set only** — high leakage risk.

```python
# Run only after split. Fit the map on train rows, then transform all rows.
is_train = df["split_set"] == "train"
target_col = "target"  # Replace with actual target column
for col in high_card_cols:
    train_means = df.loc[is_train].groupby(col)[target_col].mean()
    train_mean = df.loc[is_train, target_col].mean()
    df[col] = df[col].map(train_means).fillna(train_mean)
```

For production or high-cardinality train features, use out-of-fold target encoding on train (`category_encoders.TargetEncoder` with cross-validation) and apply the train map to test.

## Execution Order
After missing values are cleared. Before scaling (for newly generated numerical features) and model training.

## Risks and Pitfalls
- **Label encoding nominal**: imposes false order, bad for linear/SVM models.
- **One-hot on high-cardinality**: can inflate dataset to hundreds/thousands of columns — use frequency encoding instead.
- **Target or frequency encoding on full data**: leakage — always fit the map on train rows only (`split_set == 'train'`, `X_train`, or `is_train`).
- **Unseen categories during predict**: encoder must have `handle_unknown="ignore"` for production; train-only maps fall back to `fillna(0)` (frequency) or train target mean (target encoding).

## JSON Step Relevance
```json
{
  "step_type": "encoding",
  "recommended_technique": "one-hot encoding",
  "technique_reason": "Nominal categorical column with low cardinality. One-hot yields a representation without imposing false order."
}
```
