---
id: preprocessing.preprocessing-index
version: 1
owner: system
self_learning: true
---

---
id: preprocessing.preprocessing-index
version: 1
owner: system
self_learning: true
---

---
id: preprocessing.guide-index
version: 1
owner: system
self_learning: true
---

# Preprocessing Knowledge Base

Primary best-practice preprocessing index for the AI agent. This file serves as a reference when the agent plans or executes a step-by-step preprocessing pipeline based on the dataset profile provided by the user.

## Multi-Dataset Preprocessing & Integration

When `secondary_profiles` (e.g. `df2`, `df3`, etc.) are present alongside `df`:
1. **Identical Schema / Split Datasets**: If DataFrames share the same structure (e.g., flight route batches like `PAR_NYC.csv`, `NYC_PAR.csv`):
   - Perform batch preprocessing across all DataFrames (`for d in [df, df2, df3]: d['Duration'] = ...`) or concatenate them (`df = pd.concat([df, df2, df3], ignore_index=True)`).
2. **Relational Datasets**: If DataFrames share key join columns (e.g., `user_id`):
   - Merge DataFrames into `df` using `pd.merge(df, df2, on='key', how='left')`.
3. **Independent Datasets**:
   - Preprocess each DataFrame (`df`, `df2`, etc.) as required, ensuring `df` holds the final target-bearing dataset for model training.

## Recommended Preprocessing Sequence

This sequence is not rigid — some steps can be skipped if conditions are not met. Each step is executed only if conditions in its respective guide file are satisfied.

| Order | Step | Guide File | Executed If |
|---|---|---|---|
| 1 | Data splitting & leakage guard | `data-splitting-leakage-guide.md` | Always — target must be separated before any step |
| 2 | Missing values | `missing-values-guide.md` | Features contain NaNs/nulls |
| 3 | Datetime & text parsing | `datetime-text-guide.md` | Date columns, free text, or ID-like strings are present |
| 4 | Categorical encoding | `categorical-encoding-guide.md` | Object/category/string columns exist. Check `unique_counts` in profile: `unique_counts <= 10` -> One-Hot Encoding; `unique_counts > 10` -> Target Encoding / Frequency Encoding to avoid column explosion |
| 5 | Feature engineering | `feature-engineering-guide.md` | Datetime, ratios, text, or skewed transformable columns exist |
| 6 | Outlier handling | `outlier-handling-guide.md` | Extreme numerical values exist based on IQR/z-score/domain |
| 7 | Scaling & normalization | `scaling-normalization-guide.md` | Scale-sensitive algorithms used (linear, SVM, KNN, PCA, KMeans) |
| 8 | Class balancing | `class-balancing-guide.md` | Classification problem with imbalanced class distribution |
| 9 | Feature selection | `feature-selection-guide.md` | High feature count, redundancy exists, or model overfits |
| 10 | Dimensionality reduction | `dimensionality-reduction-guide.md` | High count of numerical features with high correlation |
| 11 | Safe execution guard | `safe-execution-guide.md` | Always — applies to every generated code snippet |

## How to Use This Guide

Before generating any code, validate:
- [ ] Target is separated from features
- [ ] Transformers are fit only on `X_train`, transformed on `X_test`
- [ ] No future columns are present (information only available after target occurs)
- [ ] SMOTE/oversampling is run after split, not before
- [ ] Supervised feature selection is run after split

## Mapping Problem Type to Steps

| Problem Type | Additional Steps / Special Considerations |
|---|---|
| Binary Classification | Class balancing if imbalanced; use F1/AUC instead of Accuracy |
| Multi-class Classification | Stratified split; `class_weight="balanced"` if supported |
| Regression | No class balancing needed; consider log transform for skewed target |
| Clustering | Scaling required; no class balancing or stratified split needed |
| Time-Series | Chronological split required; do not shuffle; aggregate features must be train-only |
