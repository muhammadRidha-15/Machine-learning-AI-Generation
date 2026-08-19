---
id: preprocessing.datetime-text
version: 1
owner: system
self_learning: true
---

# Datetime & Text Guide

## Objective
Convert raw datetime and text columns into safe and meaningful numerical or categorical features for ML models.

## When to Use
- Date/time columns exist (`datetime64` dtype or string containing dates).
- Free text columns exist (descriptions, comments, product names).
- ID-like columns exist (long string codes or unique identifiers).
- Executed after basic missing values and before encoding/scaling/selection.

## Decision Logic

| Condition | Technique |
|---|---|
| Datetime column (or date string) | Parse to datetime, extract components |
| Two date columns with meaningful relationship | Calculate elapsed time (day/hour difference) |
| Short free text (descriptions, names) | Text length, word count, presence flag |
| Long free text, content matters | TF-IDF or CountVectorizer |
| Unique ID column without meaningful pattern | Drop column |
| ID column with domain pattern (region code, product prefix) | Extract prefix/suffix as feature |

## Techniques and Code Examples

### Parse Datetime from String
Safe conversion with `errors="coerce"` — invalid values become `NaT` instead of raising errors.

```python
import pandas as pd

# Detect columns that likely contain dates based on column name
potential_date_cols = [c for c in df.columns if any(
    kw in c.lower() for kw in ["date", "time", "dt", "created", "updated", "timestamp"]
)]

for col in potential_date_cols:
    if df[col].dtype == "object":
        df[col] = pd.to_datetime(df[col], errors="coerce")
```

### Datetime Component Extraction
After parsing, split into individual numerical features.

```python
date_cols = df.select_dtypes(include=["datetime64"]).columns.tolist()

for col in date_cols:
    df[f"{col}_year"]       = df[col].dt.year
    df[f"{col}_month"]      = df[col].dt.month
    df[f"{col}_day"]        = df[col].dt.day
    df[f"{col}_dayofweek"]  = df[col].dt.dayofweek   # 0=Monday, 6=Sunday
    df[f"{col}_hour"]       = df[col].dt.hour
    df[f"{col}_quarter"]    = df[col].dt.quarter
    df[f"{col}_is_weekend"] = df[col].dt.dayofweek.isin([5, 6]).astype(int)

# Drop raw datetime columns after extracting features
df.drop(columns=date_cols, inplace=True)
```

### Elapsed Time (Difference Between Two Dates)
Useful when two dates have a meaningful relationship — for example, time since registration.

```python
df["signup_date"]      = pd.to_datetime(df["signup_date"], errors="coerce")
df["last_login_date"]  = pd.to_datetime(df["last_login_date"], errors="coerce")

df["days_since_signup"]   = (pd.Timestamp.now() - df["signup_date"]).dt.days
df["days_between_logins"] = (df["last_login_date"] - df["signup_date"]).dt.days
```

### Text Feature (Short Text)
For short text columns, simple statistical features are sufficient — lighter than full vectorization.

```python
text_cols = ["description", "product_name", "notes"]

for col in text_cols:
    if col in df.columns:
        df[f"{col}_len"]        = df[col].str.len().fillna(0)
        df[f"{col}_word_count"] = df[col].str.split().str.len().fillna(0)
        df[f"{col}_has_value"]  = df[col].notna().astype(int)
        df.drop(columns=[col], inplace=True)
```

### TF-IDF (Long Text / Meaningful Content)
For text where content is relevant. Generates sparse features — use `max_features` for size control.

```python
from sklearn.feature_extraction.text import TfidfVectorizer
import pandas as pd
import scipy.sparse

text_col = "review_text"
df[text_col] = df[text_col].fillna("")

vectorizer = TfidfVectorizer(max_features=100, stop_words="english")
tfidf_matrix = vectorizer.fit_transform(df[text_col])  # fit on train set only

tfidf_df = pd.DataFrame(
    tfidf_matrix.toarray(),
    columns=[f"tfidf_{f}" for f in vectorizer.get_feature_names_out()]
)
df = pd.concat([df.drop(columns=[text_col]).reset_index(drop=True), tfidf_df], axis=1)
```

### Drop Unique ID Columns
Unique ID columns are noise — models may memorize rows rather than learn patterns.

```python
# Detect columns that are nearly all unique (identifiers)
id_like_cols = [
    c for c in df.columns
    if df[c].nunique() / len(df) > 0.95 and c != target_col
]
df.drop(columns=id_like_cols, inplace=True)
print(f"Dropped ID-like columns: {id_like_cols}")
```

### Extract Prefix from Meaningful IDs
When IDs contain domain information (region code, product type).

```python
# Example: Product ID format "PRD-ELECTRONICS-001" — product type prefix is meaningful
df["product_type"] = df["product_id"].str.split("-").str[1]
df.drop(columns=["product_id"], inplace=True)
```

## Execution Order
After basic missing values. Before encoding (new features may be categorical) and feature selection.

## Risks and Pitfalls
- **Incorrect date format parsing**: generates many `NaT` values — verify string format before parsing.
- **TF-IDF without `max_features`**: can produce thousands of sparse columns, consuming memory.
- **ID columns as direct features**: causes models to memorize training data, resulting in poor test scores.
- **TF-IDF fit on full dataset**: data leakage — vectorizer sees vocabulary from test set.

## JSON Step Relevance
```json
{
  "step_type": "feature_engineering",
  "recommended_technique": "datetime and text feature extraction",
  "technique_reason": "Raw datetime columns cannot be directly used by models. Extracting components yields meaningful temporal signals."
}
```
