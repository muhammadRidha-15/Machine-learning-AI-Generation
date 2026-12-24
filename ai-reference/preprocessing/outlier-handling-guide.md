---
id: preprocessing.outlier-handling
version: 1
owner: system

id: preprocessing.outlier-handling
version: 1
owner: system

id: preprocessing.outlier-handling
version: 1
owner: system

id: preprocessing.outlier-handling
version: 1
owner: system
---

# Outlier Handling Guide

## Objective
Limit the impact of extreme values on imputation, scaling, and linear/statistical models, without discarding valid data.

## When to Use
- Extreme numerical values exist based on IQR, z-score, or business domain boundaries.
- Outliers do not represent critical cases that must be preserved (e.g., anomaly detection — do not clean).
- Executed after missing values, before scaling.

## Decision Logic

| Condition | Technique |
|---|---|
| Skewed distribution, outliers have no specific domain meaning | IQR capping (winsorization) |
| Distribution is near normal | Z-score filtering or capping |
| Clear domain business value limits exist | Domain bounds capping |
| Outlier is clearly a data entry error, proportion is very small (< 1%) | Drop rows |
| Problem is anomaly detection | Do not handle outliers — they are the signal |

**Prefer capping/winsorization before dropping rows.**
**Do not delete large amounts of data without calculating the proportion.**

## Techniques and Code Examples

### IQR Capping (Winsorization)
Caps values below Q1 − 1.5×IQR and above Q3 + 1.5×IQR. Safe for skewed distributions.

```python
import numpy as np

num_cols = df.select_dtypes(include=["number"]).columns.tolist()
num_cols = [c for c in num_cols if c != target_col]

for col in num_cols:
    Q1 = df[col].quantile(0.25)
    Q3 = df[col].quantile(0.75)
    IQR = Q3 - Q1
    lower = Q1 - 1.5 * IQR
    upper = Q3 + 1.5 * IQR
    df[col] = df[col].clip(lower=lower, upper=upper)
```

### Z-Score Capping (Normal Distribution)
Caps values further than N standard deviations from the mean. Use N=3 as default.

```python
from scipy import stats
import numpy as np

z_threshold = 3
for col in num_cols:
    mean = df[col].mean()
    std = df[col].std()
    lower = mean - z_threshold * std
    upper = mean + z_threshold * std
    df[col] = df[col].clip(lower=lower, upper=upper)
```

### Domain Bounds Capping
Use when logical domain limits exist (e.g., age cannot be negative, percentage cannot be > 100).

```python
# Example: "age" column cannot be < 0 or > 120
df["age"] = df["age"].clip(lower=0, upper=120)

# Example: "percentage" column cannot be < 0 or > 100
df["percentage"] = df["percentage"].clip(lower=0, upper=100)
```

### Scipy Winsorize (Percentile-Based)
Trims lower and upper percentiles symmetrically. Useful when precise control is required.

```python
from scipy.stats.mstats import winsorize
import numpy as np

# Trim bottom 1% and top 1%
for col in num_cols:
    df[col] = winsorize(df[col], limits=[0.01, 0.01])
```

### Drop Outlier Rows (Data Error, Small Proportion)
Only when outliers are clearly data entry errors and their proportion is very small.

```python
before = len(df)
for col in num_cols:
    Q1 = df[col].quantile(0.25)
    Q3 = df[col].quantile(0.75)
    IQR = Q3 - Q1
    mask = (df[col] >= Q1 - 1.5 * IQR) & (df[col] <= Q3 + 1.5 * IQR)
    df = df[mask]

after = len(df)
dropped_ratio = (before - after) / before
if dropped_ratio > 0.05:
    raise ValueError(f"Too many rows dropped: {dropped_ratio:.1%}. Use capping instead.")
```

## Diagnostic Plot (Optional, Max 1 Chart)
Compact read-only before-vs-after boxplot, computed on train rows when `split_set` exists:

```python
import matplotlib.pyplot as plt
plot_df = df[df["split_set"] == "train"] if "split_set" in df.columns else df
col = num_cols[0]
fig, ax = plt.subplots(figsize=(6, 3))
ax.boxplot([before[col].dropna(), plot_df[col].dropna()], tick_labels=["Sebelum", "Sesudah"])
ax.set_title(f"Distribusi {col} Sebelum vs Sesudah Penanganan Outlier")
plt.tight_layout(); plt.show(); plt.close()
```
Keep plotting read-only (`before` is a saved copy of the column taken before transformation).

## Execution Order
After missing values. Before scaling so that scalers are not distorted by extreme values.

## Risks and Pitfalls
- **Valid outliers**: extreme values may represent critical business cases; verify with domain experts.
- **Mass deletion**: can unintentionally alter class/target distributions.
- **Z-score on skewed data**: inaccurate if distribution deviates significantly from normal; use IQR.
- **Anomaly detection**: outliers are the signal — do not clean them.

## Diagnostic Plot (Inline)

Optional single read-only boxplot/distribution comparing values before vs after outlier capping. Plot only training rows when `split_set` exists.

```python
import matplotlib.pyplot as plt

plot_df = df[df["split_set"] == "train"] if "split_set" in df.columns else df
col = next((c for c in plot_df.select_dtypes("number").columns if c != target_col), None)
if col:
    q1, q3 = plot_df[col].quantile([0.25, 0.75])
    iqr = q3 - q1
    before = plot_df[col].dropna()
    after = before.clip(q1 - 1.5 * iqr, q3 + 1.5 * iqr)
    plt.figure(figsize=(7, 3))
    plt.boxplot([before, after])
    plt.xticks([1, 2], ["before", "after"])
    plt.title(f"Outlier capping: {col}")
    plt.tight_layout(); plt.show(); plt.close()
```

The plotting block is read-only: it must not reassign columns or rows in `df`.

## JSON Step Relevance
```json
{
  "step_type": "outlier_removal",
  "recommended_technique": "IQR capping",
  "technique_reason": "Capping restricts extreme values without discarding rows. Safer than row deletion for datasets with numerous outliers."
}
```
