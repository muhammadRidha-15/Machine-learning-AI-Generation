# Targeted ML Pipeline Upgrade — Specification & Architecture Design

> **Document ID:** SPEC-2026-09-25-ML-UPGRADE  
> **Date:** 2026-09-25  
> **Status:** Approved  
> **Author:** Antigravity  

---

## 1. Executive Summary

This specification outlines the targeted, non-breaking upgrade to the existing Machine Learning pipeline in **MLFlow Studio**. The goal is to eliminate data leakage, introduce cross-validation empirical model comparison, add hyperparameter tuning via `RandomizedSearchCV`, improve feature importance readability across diverse model families, generate reproducible `sklearn.Pipeline` scripts, and provide actionable model quality diagnostics without rewriting the existing desktop application architecture.

---

## 2. Identified Vulnerabilities & Technical Debt

1. **Direct Trainer Pre-Split Leakage (`python-engine/core/trainer.py:213-221`):**
   Categorical one-hot encoding (`pd.get_dummies`) and median imputation run globally on the full feature matrix `X` before `train_test_split`. Test fold distribution leaks into training preprocessing.
2. **Kernel Safety Net Evaluation on Train Set (`python-engine/core/kernel.py:114-118`):**
   When `split_set` column is missing, `test_mask` defaults to `train_mask`, evaluating models on training samples.
3. **Ignored Cross-Validation:**
   `cv_folds` parameter accepted in FastAPI and Tauri boundaries, but `trainer.py` only executes a single train/test split.
4. **Heuristic-Only Model Selection:**
   Model recommendation relies solely on static scoring heuristics without empirical validation.
5. **Absence of Hyperparameter Optimization:**
   Estimators instantiate with fixed defaults or raw kwargs; no search loops exist.
6. **Feature Importance Fragility:**
   Only tree-based `feature_importances_` handled cleanly; linear coefficients (`coef_`), permutation importance, and post-OneHotEncoder feature names are incomplete.
7. **Discrepancy Between Execution & Generated Script:**
   Exported script concatenates individual step strings rather than wrapping into an encapsulated, reproducible `sklearn.Pipeline`.

---

## 3. Architecture & Target Design

### 3.1 Architecture: Hybrid Encapsulated Pipeline Pattern

To preserve the interactive step-by-step UX while ensuring zero data leakage:

```
Dataset Ingestion
       │
       ▼
train_test_split (stratify on target if classification)
       │
       ├───► X_train ──────► ColumnTransformer.fit(X_train) ──► Estimator.fit(X_train_trans)
       │                           (Impute + OHE + Scale)
       │
       └───► X_test  ──────► ColumnTransformer.transform(X_test) ──► Metrics & Evaluation
```

1. **Preprocessor Pipeline:**
   - **Numeric Features:** `SimpleImputer(strategy='median')` -> `StandardScaler()` (conditional on model sensitivity, e.g., Linear, SVM, KNN).
   - **Categorical Features:** `SimpleImputer(strategy='constant', fill_value='Missing')` -> `OneHotEncoder(handle_unknown='ignore', sparse_output=False)`.
2. **Estimator Pipeline:**
   Combined via `sklearn.pipeline.Pipeline([('preprocessor', preprocessor), ('model', estimator)])`.

### 3.2 Two-Stage Model Selection

- **Stage A (Heuristic Candidates):** Existing `AlgorithmDomainService` filters 3-5 candidates based on dataset size, cardinality, missing ratios, and problem type.
- **Stage B (Empirical Validation):** `cross_val_score` (5-fold) runs on `X_train` for all candidate models. Candidates ranked by mean CV performance and fit latency. Best candidate selected for final test set evaluation.

### 3.3 Desktop-Optimized Hyperparameter Tuning

`RandomizedSearchCV` operates strictly within `X_train` with three runtime profiles:
- **Quick:** No hyperparameter search (CV score only).
- **Balanced (Default):** 10 iterations, 5-fold CV. Target runtime < 60s.
- **Thorough:** 30 iterations, 5-fold CV. Target runtime < 180s.

Search spaces categorized per family in `algorithm_registry.py`:
- *Tree-based:* `n_estimators`, `max_depth`, `min_samples_split`, `min_samples_leaf`.
- *Linear:* `C` (Logistic), `alpha` (Ridge/Lasso), `penalty` / `l1_ratio`.
- *Boosting:* `learning_rate`, `n_estimators`, `subsample`, `max_depth`.
- *SVM:* `C`, `gamma`, `kernel`.

### 3.4 Model Quality Warning System

Heuristic diagnostics returned alongside metrics:
- **Overfitting Alert:** `CV_score - Test_score > 0.15`.
- **High Error Warning:** Regression `MAE > 0.25 * (y_test.max() - y_test.min())`.
- **Low Explained Variance:** Regression `R² < 0.30`.
- **Severe Class Imbalance:** Minority class representation `< 15%`.
- **Data Leakage Indicator:** Any single feature showing `|Pearson_corr(feature, target)| > 0.98`.

---

## 4. Tickets Breakdown & Phasing

- **TICK-901:** Fix Data Leakage in `trainer.py` Direct Path
- **TICK-902:** Fix Safety Net Bug in `kernel.py` `_ensure_model_context`
- **TICK-903:** Fix Pipeline Mode Leakage in Preprocessing Prompts & Reference Guides
- **TICK-904:** Multi-Model Comparison & Empirical CV Validation
- **TICK-905:** Hyperparameter Tuning via `RandomizedSearchCV`
- **TICK-906:** Multi-Model Feature Importance & Post-OHE Column Names
- **TICK-907:** Automated Model Quality Warnings
- **TICK-908:** Reproducible `sklearn.Pipeline` Python Script Export
- **TICK-909:** Regression Test Suite for `student_performance_dataset.csv`

---

## 5. Verification & Acceptance Criteria

- `pytest python-engine/tests/` passes 100% with 0 regressions.
- `cargo check` in `src-tauri/` passes with 0 warnings, 0 errors.
- `npx tsc --noEmit` in root passes with 0 errors.
- Regression suite proves zero preprocessing leakage, valid multi-model comparison, readable feature names, and runnable export scripts.
