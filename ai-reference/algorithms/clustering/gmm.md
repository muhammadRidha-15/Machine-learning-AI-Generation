---
id: algorithm.clustering.gmm
version: 2
owner: system
self_learning: true
---

# Gaussian Mixture Models (GMM)

## Overview
GMM models data as a mixture of multiple Gaussian distributions. Each cluster is represented by a Gaussian with its own mean and covariance. GMM is a soft clustering method — each point has a probability of membership to every cluster, rather than a hard assignment like K-Means.

## When to Use
- Elliptical clusters (non-spherical) with varying orientation and size.
- Soft cluster membership probabilities needed instead of hard labels.
- Data well-modeled as a mixture of Gaussian distributions.
- Number of clusters estimable via BIC/AIC.
- Cluster overlap — GMM handles overlap better than K-Means.
- Density estimation needed alongside clustering.

## When NOT to Use
- Highly non-Gaussian cluster shapes (arbitrary, chain-like) — use DBSCAN.
- Data with heavy noise/outliers — GMM is sensitive to outliers.
- Very large datasets (> 50k rows) — EM algorithm can be slow.
- Very high-dimensional data — risk of singular covariance matrix.
- Many clusters (> 20) — GMM parameter space grows quadratically.

## Prerequisites
- **Scaling required**: StandardScaler. GMM computes covariance — feature scale matters heavily.
- **Encoding required**: Categoricals must be encoded to numeric.
- **Missing values**: Must be handled.
- **Optional**: PCA if features > 30 to avoid singular covariance.

## Hyperparameters

| Parameter | Default | Range | Guide |
|---|---|---|---|
| `n_components` | 1 | 2–20 | Number of Gaussian components (clusters). Use BIC/AIC to select optimal. |
| `covariance_type` | `'full'` | `'full'`, `'tied'`, `'diag'`, `'spherical'` | `'full'` is most flexible (each cluster has its own cov). `'diag'` is faster, assumes feature independence. `'spherical'` ≈ probabilistic K-Means. |
| `max_iter` | 100 | 100–500 | EM iterations. Increase if "not converged" warning. |
| `n_init` | 1 | 1–10 | Number of initializations. More = more stable but slower. |
| `init_params` | `'kmeans'` | `'kmeans'`, `'random'` | K-Means initialization is usually better. |
| `reg_covar` | `1e-6` | `1e-6` – `1e-2` | Covariance regularization. Increase if "singular matrix" error. |

## Code Template

### Basic Clustering & Evaluation

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.mixture import GaussianMixture
from sklearn.metrics import silhouette_score, calinski_harabasz_score
import json

X = df.copy()
if target_col in X.columns:
    X = X.drop(columns=[target_col])

model = GaussianMixture(n_components=3, covariance_type='full', n_init=5, random_state=42)
model.fit(X)
labels = model.predict(X)
probs = model.predict_proba(X)
df['cluster'] = labels

sil = silhouette_score(X, labels)
ch = calinski_harabasz_score(X, labels)
bic = model.bic(X)
aic = model.aic(X)

print(f"Components: {model.n_components}")
print(f"Silhouette: {sil:.4f}")
print(f"Calinski-Harabasz: {ch:.2f}")
print(f"BIC: {bic:.2f} (lower = better)")
print(f"AIC: {aic:.2f} (lower = better)")

cluster_counts = pd.Series(labels).value_counts().sort_index()
print("\nCluster Sizes:")
for cid, count in cluster_counts.items():
    print(f"  Cluster {cid}: {count} ({count/len(labels)*100:.1f}%)")

print("\nAvg Membership Probability:")
for i in range(model.n_components):
    mask = labels == i
    avg = probs[mask, i].mean() if mask.sum() > 0 else 0
    print(f"  Cluster {i}: {avg:.4f}")

results = {
    "algorithm": "GMM",
    "n_components": model.n_components,
    "silhouette_score": round(sil, 4),
    "bic": round(bic, 2), "aic": round(aic, 2),
    "cluster_sizes": {str(k): int(v) for k, v in cluster_counts.items()}
}
print("\n=== RESULTS_JSON ===")
print(json.dumps(results, default=str))
```

### Optimal n_components via BIC/AIC

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.mixture import GaussianMixture
from sklearn.metrics import silhouette_score
import json

X = df.copy()
if target_col in X.columns:
    X = X.drop(columns=[target_col])

n_range = range(2, min(11, len(X) // 10 + 1))

print(f"{'k':>3} | {'BIC':>12} | {'AIC':>12} | {'Silhouette':>10}")
print("-" * 44)

best_k, best_bic = 2, float('inf')
for k in n_range:
    gmm = GaussianMixture(n_components=k, covariance_type='full', n_init=3, random_state=42)
    gmm.fit(X)
    labels = gmm.predict(X)
    bic, aic = gmm.bic(X), gmm.aic(X)
    sil = silhouette_score(X, labels) if len(set(labels)) >= 2 else -1
    print(f"{k:>3} | {bic:>12.2f} | {aic:>12.2f} | {sil:>10.4f}")
    if bic < best_bic:
        best_bic, best_k = bic, k

print(f"\nBest k by BIC: {best_k} (BIC: {best_bic:.2f})")

results = {"analysis": "GMM BIC/AIC Selection", "best_k": best_k, "best_bic": round(best_bic, 2)}
print("\n=== RESULTS_JSON ===")
print(json.dumps(results, default=str))
```

## Evaluation Metrics
- **BIC**: Lower = better. Penalizes model complexity. Primary metric for choosing k.
- **AIC**: Lower = better. Less conservative than BIC.
- **Silhouette Score**: > 0.5 = strong. Compatible with soft clustering.
- **Log-Likelihood**: `model.score(X)` — goodness of fit (but can overfit).
- **Membership Probabilities**: `predict_proba()` — unique advantage of GMM over hard clustering.

## Common Pitfalls
1. **Singular covariance matrix** — happens with perfectly correlated features or single-point clusters. Fix: increase `reg_covar` to `1e-4` or use `covariance_type='diag'`.
2. **Forgetting to scale** — GMM computes covariance. Large-scale features dominate.
3. **n_components too large** — overfitting. ALWAYS use BIC to choose k.
4. **'full' covariance on high-dimensional data** — too many parameters. Use `'diag'` if features > 30.
5. **n_init=1** — EM can get stuck in local optima. Use `n_init >= 3`.
6. **Convergence warning** — increase `max_iter` to 300–500.
7. **Outliers** — GMM is Gaussian-based; outliers distort mean/covariance estimates. Handle outliers first.

## Dataset Size Guidelines

| Size | Rows | Recommendation |
|---|---|---|
| Small | < 1k | Good. Use `'diag'` covariance if many features relative to samples. |
| Medium | 1k–20k | Ideal. `'full'` covariance works well. |
| Large | 20k–50k | Still OK. Consider `'diag'` for speed. |
| Very Large | > 50k | Getting slow. Consider K-Means or MiniBatchKMeans. |
