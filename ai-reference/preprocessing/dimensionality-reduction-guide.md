---
id: preprocessing.dimensionality-reduction
version: 1
owner: system
---

# Dimensionality Reduction Guide

## Objective
Project high-dimensional numerical features into a lower-dimensional space while preserving as much variance/information of the data as possible. Used as a preprocessing step prior to modeling — not as the final model.

## When to Use
- Numerical features are very numerous (> 50–100 columns) and heavily correlated.
- Training time is excessively long and features can be reduced without losing significant signal.
- Algorithm used is sensitive to the curse of dimensionality: linear models, SVM, MLP, KMeans.
- **Tree-based models (XGBoost, Random Forest) typically do not require dimensionality reduction.**

## Decision Logic

| Condition | Technique |
|---|---|
| Dense numerical features, high correlation, linear projection needed | PCA |
| Sparse data (one-hot or TF-IDF output) | TruncatedSVD (LSA) |
| Dataset too large to load into memory all at once | IncrementalPCA |
| Requires 2D/3D visualization for exploration | PCA with 2–3 components (exploratory only) |

**Scaling is mandatory before PCA.** Without scaling, features with high variance will dominate components.
**PCA does not process the target column.**
**PCA components cannot be interpreted as business feature names.**

## Techniques and Code Examples

### PCA with Variance Retention
Select component count based on the target percentage of variance to retain.

```python
from sklearn.decomposition import PCA
from sklearn.preprocessing import StandardScaler
import numpy as np

num_cols = df.select_dtypes(include=["number"]).columns.tolist()
num_cols = [c for c in num_cols if c != target_col]

# Scaling mandatory before PCA
scaler = StandardScaler()
X_scaled = scaler.fit_transform(df[num_cols])

# Fit PCA
pca = PCA(n_components=0.95, random_state=42)  # retain 95% variance
X_pca = pca.fit_transform(X_scaled)

print(f"Components retained: {pca.n_components_}")

# Create new DataFrame with PCA components
import pandas as pd
pca_cols = [f"pca_{i+1}" for i in range(pca.n_components_)]
df_pca = pd.DataFrame(X_pca, columns=pca_cols, index=df.index)

# Merge back with non-numerical columns and target
non_num_cols = [c for c in df.columns if c not in num_cols]
df = pd.concat([df[non_num_cols].reset_index(drop=True), df_pca], axis=1)
```

### PCA with Fixed n_components
If an exact number of components is required.

```python
from sklearn.decomposition import PCA
from sklearn.preprocessing import StandardScaler

scaler = StandardScaler()
X_scaled = scaler.fit_transform(X_train[num_cols])

pca = PCA(n_components=30, random_state=42)
X_train_pca = pca.fit_transform(X_scaled)                       # fit + transform train
X_test_pca  = pca.transform(scaler.transform(X_test[num_cols]))  # transform test only

print(f"Variance retained: {pca.explained_variance_ratio_.sum():.2%}")
```

### Explained Variance Plot (Before Setting n_components)
Use this to determine how many components are sufficient.

```python
from sklearn.decomposition import PCA
from sklearn.preprocessing import StandardScaler
import numpy as np

scaler = StandardScaler()
X_scaled = scaler.fit_transform(X_train[num_cols])

pca_full = PCA(random_state=42)
pca_full.fit(X_scaled)

cumvar = np.cumsum(pca_full.explained_variance_ratio_)
n_90 = np.searchsorted(cumvar, 0.90) + 1
n_95 = np.searchsorted(cumvar, 0.95) + 1

print(f"Components for 90% variance: {n_90}")
print(f"Components for 95% variance: {n_95}")
```

### TruncatedSVD (Sparse Data)
Suitable for high-cardinality one-hot outputs or TF-IDF. Does not require prior centering.

```python
from sklearn.decomposition import TruncatedSVD

# X_sparse is a sparse matrix from OneHotEncoder or TfidfVectorizer
svd = TruncatedSVD(n_components=50, random_state=42)
X_train_svd = svd.fit_transform(X_train_sparse)
X_test_svd  = svd.transform(X_test_sparse)

print(f"Variance retained: {svd.explained_variance_ratio_.sum():.2%}")
```

### IncrementalPCA (Large Datasets)
Processes data in batches — no need to load all data into memory simultaneously.

```python
from sklearn.decomposition import IncrementalPCA
import numpy as np

n_components = 50
batch_size = 1000

ipca = IncrementalPCA(n_components=n_components)

# Fit incrementally
for batch_start in range(0, len(X_train_scaled), batch_size):
    batch = X_train_scaled[batch_start:batch_start + batch_size]
    ipca.partial_fit(batch)

X_train_ipca = ipca.transform(X_train_scaled)
X_test_ipca  = ipca.transform(X_test_scaled)
```

## Diagnostic Plot (Optional, Max 1 Chart)
Compact read-only scree/cumulative explained-variance curve, fit on train rows only:

```python
import matplotlib.pyplot as plt
import numpy as np
plot_df = df[df["split_set"] == "train"] if "split_set" in df.columns else df
pca_plot = PCA(random_state=42).fit(plot_df[num_cols])
cumvar = np.cumsum(pca_plot.explained_variance_ratio_)
plt.figure(figsize=(6, 3))
plt.plot(range(1, len(cumvar) + 1), cumvar, marker="o")
plt.axhline(0.95, linestyle="--", color="gray")
plt.xlabel("Jumlah Komponen"); plt.ylabel("Explained Variance Ratio Kumulatif")
plt.title("Kurva Explained Variance PCA (Train)")
plt.tight_layout(); plt.show(); plt.close()
```
Keep plotting read-only (do not transform or mutate `df` inside the plotting block).

## Execution Order
After missing values, encoding, and scaling. Before model training.
Mandatory order: `missing_values → encoding → scaling → PCA → model`.

## Risks and Pitfalls
- **PCA without scaling**: large-range features dominate — component results are unrepresentative.
- **PCA on sparse data**: use TruncatedSVD — standard PCA requires a dense matrix.
- **Business interpretation of components**: post-PCA feature names are lost — cannot explain "feature X is important".
- **Fitting PCA on full dataset**: data leakage — PCA must be fit only on the train set.

## Diagnostic Plot (Inline)

Optional single read-only scree/cumulative explained-variance chart. Fit PCA/SVD on training rows only.

```python
import matplotlib.pyplot as plt
import numpy as np
from sklearn.decomposition import PCA
from sklearn.preprocessing import StandardScaler

plot_df = df[df["split_set"] == "train"] if "split_set" in df.columns else df
num = [c for c in plot_df.select_dtypes("number").columns if c != target_col]
if num:
    X = StandardScaler().fit_transform(plot_df[num].dropna())
    cum = np.cumsum(PCA().fit(X).explained_variance_ratio_)
    plt.figure(figsize=(6, 3))
    plt.plot(range(1, len(cum) + 1), cum, marker="o")
    plt.axhline(0.95, color="gray", linestyle="--")
    plt.xlabel("jumlah komponen")
    plt.ylabel("kumulatif explained variance")
    plt.tight_layout(); plt.show(); plt.close()
```

Never fit PCA on the full dataset just to render the chart; the block must not mutate `df`.

## JSON Step Relevance
```json
{
  "step_type": "dimensionality_reduction",
  "recommended_technique": "PCA (95% variance retained)",
  "technique_reason": "High count of numerical features with high inter-feature correlation. PCA projects into components explaining 95% of total variance."
}
```
