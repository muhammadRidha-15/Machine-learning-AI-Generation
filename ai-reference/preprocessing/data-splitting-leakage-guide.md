---
id: preprocessing.data-splitting-leakage
version: 1
owner: system
---

# Data Splitting & Leakage Guide

## Objective
Prevent data leakage — a condition where information from the test set or target column influences preprocessing or training, causing model performance to appear artificially inflated compared to reality.

## When to Use
This concept governs **all steps**. Before fitting imputers, encoders, scalers, feature selectors, samplers, or any model.

## Decision Logic

| Condition | Technique |
|---|---|
| Standard tabular data, classification/regression | Train/test split (70–80% train) |
| Classification with imbalanced classes | Stratified split |
| Time-series or chronologically ordered data | Chronological split — do not shuffle |
| Robust validation for model evaluation | Cross-validation (K-Fold or Stratified K-Fold) |
| Consistent pipeline fit + predict | sklearn Pipeline / ColumnTransformer |

## Techniques and Code Examples

### 2-Phase Data Splitting (MLFlow Studio Pattern)

#### Phase 1: `split_data` (Executed BEFORE Stateful Preprocessing)
Creates `df['split_set']` column with values `'train'` and `'test'` to mark data boundaries without modifying features yet.

```python
from sklearn.model_selection import train_test_split

train_idx, test_idx = train_test_split(df.index, test_size=0.2, random_state=42)
df['split_set'] = 'test'
df.loc[train_idx, 'split_set'] = 'train'
```

#### Intermediate Preprocessing (Imputation, Encoding, Scaling)
Stateful transformers and statistic calculations fit ONLY on `df['split_set'] == 'train'`, then transform the whole `df`.

##### 1. Safe Imputation (Mean/Median/Mode from Train Only)
```python
is_train = df['split_set'] == 'train'
for col in num_cols:
    median_val = df.loc[is_train, col].median()
    df[col] = df[col].fillna(median_val)

for col in cat_cols:
    mode_series = df.loc[is_train, col].mode()
    mode_val = mode_series.iloc[0] if not mode_series.empty else "Missing"
    df[col] = df[col].fillna(mode_val)
```

##### 2. Safe One-Hot Encoding (Categories from Train Only)
```python
is_train = df['split_set'] == 'train'
# Get dummy categories only present in training set
encoded_train = pd.get_dummies(df.loc[is_train, cat_cols], drop_first=True)
train_dummy_cols = encoded_train.columns

# Transform full dataframe and align columns
encoded_full = pd.get_dummies(df[cat_cols], drop_first=True)
encoded_full = encoded_full.reindex(columns=train_dummy_cols, fill_value=0)

df = df.drop(columns=cat_cols).join(encoded_full)
```

##### 3. Safe Target / Frequency Encoding
```python
is_train = df['split_set'] == 'train'
target_col = target_column

for col in cat_cols:
    target_map = df[is_train].groupby(col)[target_col].mean()
    global_mean = df.loc[is_train, target_col].mean()
    df[col] = df[col].map(target_map).fillna(global_mean)
```

##### 4. Safe Scaling & Normalization
```python
is_train = df['split_set'] == 'train'
from sklearn.preprocessing import StandardScaler

scaler = StandardScaler()
scaler.fit(df.loc[is_train, num_cols])
df[num_cols] = scaler.transform(df[num_cols])
```

#### Phase 2: `train_test_data` (Executed AFTER All Preprocessing, BEFORE Training)
Extracts the preprocessed feature matrix `X_train`, `X_test` and target vector `y_train`, `y_test`.

```python
target_col = target_column  # or resolved target name
exclude_cols = [target_col, 'split_set'] + [c for c in df.columns if c.lower().endswith('_id')]
feature_cols = [c for c in df.columns if c not in exclude_cols]

is_train = df['split_set'] == 'train'
X_train = df.loc[is_train, feature_cols]
X_test  = df.loc[~is_train, feature_cols]
y_train = df.loc[is_train, target_col]
y_test  = df.loc[~is_train, target_col]
```

### Stratified Split (Imbalanced Classification)
Maintains representative class proportions across train and test sets.

```python
from sklearn.model_selection import train_test_split

X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.2, stratify=y, random_state=42
)
```

### Chronological Split (Time-Series)
Never shuffle time-series data. Training data must be entirely earlier than test data.

```python
# Sort by time column first
df = df.sort_values("timestamp").reset_index(drop=True)

split_point = int(len(df) * 0.8)
train_df = df.iloc[:split_point]
test_df  = df.iloc[split_point:]

X_train = train_df.drop(columns=[target_col])
y_train = train_df[target_col]
X_test  = test_df.drop(columns=[target_col])
y_test  = test_df[target_col]
```

### Pipeline to Prevent Leakage
`sklearn.Pipeline` guarantees transformers fit only on the train fold — best practice for production.

```python
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression

pipeline = Pipeline([
    ("imputer", SimpleImputer(strategy="median")),
    ("scaler", StandardScaler()),
    ("model", LogisticRegression(max_iter=1000))
])

# Fit on train only — test set never affects imputer/scaler
pipeline.fit(X_train, y_train)
y_pred = pipeline.predict(X_test)
```

### Cross-Validation (Robust Evaluation)
Evaluate models across multiple folds — more representative than a single split.

```python
from sklearn.model_selection import StratifiedKFold, cross_val_score

cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
scores = cross_val_score(pipeline, X_train, y_train, cv=cv, scoring="f1_weighted")

print(f"CV F1: {scores.mean():.4f} ± {scores.std():.4f}")
```

### Examples of Leakage to Avoid

```python
# INCORRECT — scaler fit on full dataset before split
scaler = StandardScaler()
df[num_cols] = scaler.fit_transform(df[num_cols])  # leakage!
X_train, X_test = train_test_split(df, ...)

# CORRECT — scaler fit on train set only
X_train, X_test, y_train, y_test = train_test_split(X, y, ...)
scaler = StandardScaler()
X_train[num_cols] = scaler.fit_transform(X_train[num_cols])
X_test[num_cols]  = scaler.transform(X_test[num_cols])  # transform only
```

```python
# INCORRECT — target column included as feature
X = df.drop(columns=[])  # forgot to drop target
model.fit(X, y)  # target leaks as feature

# CORRECT — target separated explicitly
X = df.drop(columns=[target_col])
y = df[target_col]
```

## Risks and Pitfalls
- **Fitting transformers on full dataset**: scaler/imputer/encoder observes test set statistics during fit → false performance scores.
- **Supervised feature selection before split**: selection utilizes signals from test set → leakage.
- **Oversampling/SMOTE before split**: duplicate minority samples leak into test set.
- **Future columns as features**: using values available only after target event occurs.
- **Shuffling time-series data**: future information leaks into training due to disrupted temporal order.

## JSON Step Relevance
```json
{
  "leakage_guard": "Fit imputer, encoder, scaler, and selector only on train set. Target is not included as feature. Transformers are transformed (not fit) on test set."
}
```
