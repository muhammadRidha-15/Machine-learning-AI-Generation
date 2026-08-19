---
id: preprocessing.feature-selection
version: 1
owner: system
self_learning: true
---

# Feature Selection Guide

## Objective
Reduce redundant, constant, or noisy features to make models more stable, faster, and easier to interpret.

## When to Use
- Large feature count after encoding.
- Constant, duplicate, or high-missing features exist.
- Highly correlated numerical features exist.
- Model is overfitting or feature interpretability is required.

## Decision Logic

| Condition | Technique |
|---|---|
| All values in a feature are identical | Remove constant features |
| Columns have identical values despite different names | Remove duplicate columns |
| Features have very high missingness after imputation phase | Drop high-missing |
| Two numerical features correlated > 0.90–0.95 | Correlation filter |
| Supervised selection based on feature-target relationship | Mutual information / SelectKBest |
| Tree/linear model already fit | Model-based importance |

**All supervised selections must fit only on the train set.**
**Do not drop features without understanding the domain meaning of the column.**

## Techniques and Code Examples

### Remove Constant Features
Features with a single unique value provide no predictive information.

```python
constant_cols = [c for c in df.columns if df[c].nunique() <= 1 and c != target_col]
df.drop(columns=constant_cols, inplace=True)
print(f"Dropped constant features: {constant_cols}")
```

### Remove Duplicate Columns
Different column names with identical content are redundant.

```python
# Efficiently compare column pairs
seen = set()
duplicate_cols = []
for col in df.columns:
    col_hash = tuple(df[col])
    if col_hash in seen:
        duplicate_cols.append(col)
    else:
        seen.add(col_hash)

df.drop(columns=duplicate_cols, inplace=True)
```

### Correlation Filter (Numerical)
Drop one of two features that are extremely correlated (> threshold).

```python
import numpy as np

threshold = 0.92
num_cols = df.select_dtypes(include=["number"]).columns.tolist()
num_cols = [c for c in num_cols if c != target_col]

corr_matrix = df[num_cols].corr().abs()
upper_triangle = corr_matrix.where(np.triu(np.ones(corr_matrix.shape), k=1).astype(bool))

cols_to_drop = [
    col for col in upper_triangle.columns
    if any(upper_triangle[col] > threshold)
]
df.drop(columns=cols_to_drop, inplace=True)
print(f"Dropped correlated features: {cols_to_drop}")
```

### Mutual Information (Supervised, Fit Train Only)
Measures statistical dependency between feature and target without assuming linearity.

```python
from sklearn.feature_selection import SelectKBest, mutual_info_classif, mutual_info_regression

feature_cols = [c for c in df.columns if c != target_col]
X = df[feature_cols]
y = df[target_col]

# For classification
selector = SelectKBest(score_func=mutual_info_classif, k=20)
selector.fit(X_train, y_train)  # fit on train set only

selected_mask = selector.get_support()
selected_features = X_train.columns[selected_mask].tolist()

X_train = X_train[selected_features]
X_test = X_test[selected_features]
```

### Model-Based Importance (Tree Model)
Use feature importances from a tree model to select features.

```python
from sklearn.ensemble import RandomForestClassifier
import pandas as pd

rf = RandomForestClassifier(n_estimators=100, random_state=42)
rf.fit(X_train, y_train)  # fit on train set only

importance_df = pd.DataFrame({
    "feature": X_train.columns,
    "importance": rf.feature_importances_
}).sort_values("importance", ascending=False)

# Retain features with importance above threshold
threshold = 0.01
selected_features = importance_df[importance_df["importance"] > threshold]["feature"].tolist()

X_train = X_train[selected_features]
X_test = X_test[selected_features]
```

### VarianceThreshold (Quasi-Constant Filter)
Remove features with extremely low variance (nearly all values are identical).

```python
from sklearn.feature_selection import VarianceThreshold

# Remove features where 95% or more of values are identical
selector = VarianceThreshold(threshold=0.05 * (1 - 0.05))
X_train_filtered = selector.fit_transform(X_train)
X_test_filtered = selector.transform(X_test)

selected_cols = X_train.columns[selector.get_support()].tolist()
```

## Execution Order
After numerical and categorical features are ready (post-encoding). For actual training, selection belongs inside the pipeline/CV loop.

## Risks and Pitfalls
- **Selection on full dataset before split**: data leakage — model has observed test set distribution.
- **Removing correlated features without domain check**: may drop important signals that are only statistically, not domain, redundant.
- **Feature importance from a single model**: not universally applicable to all model types.
- **Do not drop target from features without an explicit guard.**

## JSON Step Relevance
```json
{
  "step_type": "feature_selection",
  "recommended_technique": "correlation filter",
  "technique_reason": "High feature count with strong multicollinearity. Correlation filter removes features with correlation > 0.90."
}
```
