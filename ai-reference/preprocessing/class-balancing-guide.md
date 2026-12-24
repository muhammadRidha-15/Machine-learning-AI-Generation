---
id: preprocessing.class-balancing
version: 1
owner: system
---

# Class Balancing Guide

## Objective
Prevent models from predicting only the majority class due to skewed target distribution in classification problems.

## When to Use
- Problem type is **classification**.
- Class distribution is imbalanced — minority/majority ratio < 1:3 or more extreme.
- **Do not use for**: regression, clustering, or time-series forecasting.
- **Must not be applied to test or validation sets.**

## Decision Logic

| Condition | Technique |
|---|---|
| Model supports `class_weight` parameter | `class_weight="balanced"` — safest initial choice |
| Dataset large, majority heavily dominant | Random undersampling |
| Minority very sparse, small-to-medium dataset | Random oversampling |
| Features already numerical-ready, use post-split | SMOTE |
| Model evaluation on imbalanced data | F1, Recall, Precision, ROC-AUC, PR-AUC — not Accuracy |

**SMOTE only on train set, post-split, post-encoding.**
**Oversampling prior to split leaks duplicates into the test set.**
**Accuracy is misleading on imbalanced datasets — do not use as primary metric.**

## Techniques and Code Examples

### class_weight="balanced" (First Choice)
Model calculates class weights automatically based on proportion. Does not alter data, no leakage risk.

```python
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import RandomForestClassifier
from sklearn.svm import SVC

# Logistic Regression
model = LogisticRegression(class_weight="balanced", max_iter=1000)

# Random Forest
model = RandomForestClassifier(class_weight="balanced", n_estimators=100, random_state=42)

# SVM
model = SVC(class_weight="balanced", kernel="rbf")

model.fit(X_train, y_train)
```

For XGBoost:
```python
from xgboost import XGBClassifier

neg_count = (y_train == 0).sum()
pos_count = (y_train == 1).sum()
scale = neg_count / pos_count  # majority/minority ratio

model = XGBClassifier(scale_pos_weight=scale, random_state=42)
model.fit(X_train, y_train)
```

### SMOTE (Synthetic Minority Oversampling)
Generates synthetic samples for the minority class based on k-nearest neighbors. Valid only on numerical features.

`imblearn` (`imbalanced-learn`) is part of the default catalog and ships with the app. If it is
missing, fall back to `sklearn.utils.resample` instead of `pip install`:

```python
from sklearn.utils import resample

minority = train_df[train_df[target_col] == minority_label]
majority = train_df[train_df[target_col] != minority_label]
minority_upsampled = resample(minority, replace=True, n_samples=len(majority), random_state=42)
train_df = pd.concat([majority, minority_upsampled]).sample(frac=1, random_state=42)
```

```python
from imblearn.over_sampling import SMOTE
import numpy as np

# Ensure: post-split, post-encoding, features are numerical
smote = SMOTE(random_state=42, k_neighbors=5)
X_train_resampled, y_train_resampled = smote.fit_resample(X_train, y_train)

print(f"Before SMOTE: {dict(zip(*np.unique(y_train, return_counts=True)))}")
print(f"After SMOTE:  {dict(zip(*np.unique(y_train_resampled, return_counts=True)))}")
```

### Random Oversampling (Simple Baseline)
Randomly duplicates minority samples. Simpler than SMOTE, risks overfitting on small datasets.

```python
from imblearn.over_sampling import RandomOverSampler

ros = RandomOverSampler(random_state=42)
X_train_resampled, y_train_resampled = ros.fit_resample(X_train, y_train)
```

### Random Undersampling (Large Dataset)
Randomly reduces majority samples. Suitable when dataset is very large and majority dominates heavily.

```python
from imblearn.under_sampling import RandomUnderSampler

rus = RandomUnderSampler(random_state=42)
X_train_resampled, y_train_resampled = rus.fit_resample(X_train, y_train)
```

### Proper Evaluation for Imbalanced Datasets
Do not use Accuracy as the primary metric.

```python
from sklearn.metrics import classification_report, roc_auc_score, average_precision_score

y_pred = model.predict(X_test)
y_proba = model.predict_proba(X_test)[:, 1]

print(classification_report(y_test, y_pred))
print(f"ROC-AUC:  {roc_auc_score(y_test, y_proba):.4f}")
print(f"PR-AUC:   {average_precision_score(y_test, y_proba):.4f}")
```

## Diagnostic Plot (Optional, Max 1 Chart)
Compact read-only bar chart of train class counts before vs after balancing:

```python
import matplotlib.pyplot as plt
import pandas as pd
plot_df = df[df["split_set"] == "train"] if "split_set" in df.columns else df
counts = pd.DataFrame({"Sebelum": before_counts, "Sesudah": plot_df[target_col].value_counts()}).fillna(0)
counts.plot(kind="bar", figsize=(6, 3), title="Jumlah Sampel per Kelas (Train) Sebelum vs Sesudah Balancing")
plt.tight_layout(); plt.show(); plt.close()
```
Keep plotting read-only (`before_counts` is `plot_df[target_col].value_counts()` captured before balancing).

## Execution Order
After train/test split. After encoding complete (SMOTE requires numerical features). Before fitting model on train set.

## Risks and Pitfalls
- **SMOTE on raw categorical features**: invalid — SMOTE requires numerical features.
- **Oversampling/SMOTE before split**: minority duplicates leak into test set → false metrics.
- **Balancing test/validation set**: test set must reflect real-world distribution.
- **Accuracy as primary metric**: can score 95%+ even if model never predicts minority class.

## Diagnostic Plot (Inline)

Optional single read-only bar chart of training-row class counts before vs after balancing. Never plot `test` rows.

```python
import matplotlib.pyplot as plt

plot_df = df[df["split_set"] == "train"] if "split_set" in df.columns else df
counts = plot_df[target_col].value_counts().sort_index()
plt.figure(figsize=(6, 3))
plt.bar([str(c) for c in counts.index], counts.values)
plt.title("Distribusi kelas train setelah balancing")
plt.xlabel("kelas")
plt.ylabel("jumlah baris")
plt.tight_layout(); plt.show(); plt.close()
```

For resampling techniques, capture `before` counts prior to resampling and plot them beside `after` counts; keep the block read-only.

## JSON Step Relevance
```json
{
  "step_type": "class_balancing",
  "recommended_technique": "class_weight balanced",
  "technique_reason": "Target classification is imbalanced. class_weight='balanced' is the safest step without altering train data distribution."
}
```
