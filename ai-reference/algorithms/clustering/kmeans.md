---
id: algorithm.clustering.kmeans
version: 2
owner: system
self_learning: true
---

# K-Means & MiniBatch K-Means Clustering

## Overview
K-Means partitions data into k clusters by minimizing within-cluster sum of squares (WCSS). Each point is assigned to its nearest centroid, then centroids are updated iteratively (Lloyd's algorithm). MiniBatch K-Means uses mini-batch sampling for much faster training on large datasets.

## Variants

| Variant | Class | Key Advantage |
|---|---|---|
| K-Means | `sklearn.cluster.KMeans` | Standard, accurate, deterministic with `n_init` |
| MiniBatch K-Means | `sklearn.cluster.MiniBatchKMeans` | Much faster on large datasets (> 10k rows) |

## When to Use
- Spherical/convex clusters of roughly equal size.
- Number of clusters k is known or estimable (Elbow / Silhouette).
- Medium to large datasets.
- Numeric features already scaled.
- Quick clustering baseline before more complex methods.
- Customer segmentation, document clustering, color compression.

## When NOT to Use
- Non-spherical, elongated, or concentric clusters — K-Means fails (use DBSCAN).
- Clusters with very different sizes or densities.
- Number of clusters unknown and hard to estimate.
- Data with heavy noise/outliers — outliers pull centroids (use DBSCAN).
- Pure categorical data without numeric encoding.

## Prerequisites
- **Scaling required**: StandardScaler or MinMaxScaler. K-Means uses Euclidean distance — different feature scales bias clustering.
- **Encoding required**: Categoricals must be encoded to numeric.
- **Missing values**: Must be handled — K-Means does not support NaN.
- **Optional**: PCA to 2–3 dimensions for cluster visualization.

## Hyperparameters

| Parameter | Default | Range | Guide |
|---|---|---|---|
| `n_clusters` | 8 | 2–20 | **Most important.** Use Elbow method or Silhouette score to determine. |
| `init` | `'k-means++'` | `'k-means++'`, `'random'` | `'k-means++'` is standard — smart initialization, faster convergence. |
| `n_init` | `10` | 5–20 | Number of different initializations. More = more stable but slower. |
| `max_iter` | 300 | 100–1000 | Convergence iterations. 300 is usually enough. |
| `random_state` | `None` | integer | Reproducibility. |

## Code Template

### Basic Clustering & Evaluation

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.cluster import KMeans
from sklearn.metrics import silhouette_score, calinski_harabasz_score, davies_bouldin_score
import json

X = df.copy()
if target_col in X.columns:
    X = X.drop(columns=[target_col])

model = KMeans(n_clusters=3, init='k-means++', n_init=10, random_state=42)
labels = model.fit_predict(X)
df['cluster'] = labels

sil = silhouette_score(X, labels)
ch = calinski_harabasz_score(X, labels)
db = davies_bouldin_score(X, labels)

print(f"Clusters: {model.n_clusters}")
print(f"Silhouette Score: {sil:.4f} (-1 to 1, higher = better)")
print(f"Calinski-Harabasz: {ch:.2f} (higher = better)")
print(f"Davies-Bouldin: {db:.4f} (lower = better)")
print(f"Inertia (WCSS): {model.inertia_:.2f}")

cluster_counts = pd.Series(labels).value_counts().sort_index()
print("\nCluster Sizes:")
for cid, count in cluster_counts.items():
    print(f"  Cluster {cid}: {count} ({count/len(labels)*100:.1f}%)")

results = {
    "algorithm": "K-Means",
    "n_clusters": model.n_clusters,
    "silhouette_score": round(sil, 4),
    "calinski_harabasz": round(ch, 2),
    "davies_bouldin": round(db, 4),
    "inertia": round(model.inertia_, 2),
    "cluster_sizes": {str(k): int(v) for k, v in cluster_counts.items()}
}
print("\n=== RESULTS_JSON ===")
print(json.dumps(results, default=str))
```

### Elbow Method (Optimal k)

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.cluster import KMeans
from sklearn.metrics import silhouette_score
import json

X = df.copy()
if target_col in X.columns:
    X = X.drop(columns=[target_col])

k_range = range(2, min(11, len(X)))
inertias = []
silhouettes = []

for k in k_range:
    km = KMeans(n_clusters=k, init='k-means++', n_init=10, random_state=42)
    km.fit(X)
    inertias.append(km.inertia_)
    silhouettes.append(silhouette_score(X, km.labels_))

print("Elbow Analysis:")
print(f"{'k':>3} | {'Inertia':>12} | {'Silhouette':>10}")
print("-" * 32)
for k, inertia, sil in zip(k_range, inertias, silhouettes):
    print(f"{k:>3} | {inertia:>12.2f} | {sil:>10.4f}")

best_k = list(k_range)[np.argmax(silhouettes)]
print(f"\nBest k by Silhouette: {best_k} (score: {max(silhouettes):.4f})")

results = {
    "analysis": "Elbow Method",
    "best_k": best_k,
    "best_silhouette": round(max(silhouettes), 4)
}
print("\n=== RESULTS_JSON ===")
print(json.dumps(results, default=str))
```

## Evaluation Metrics
- **Silhouette Score**: -1 to 1. > 0.5 = strong structure. > 0.25 = reasonable. < 0 = bad assignment.
- **Calinski-Harabasz**: Higher = denser, well-separated clusters.
- **Davies-Bouldin**: Lower = better. 0 = perfect.
- **Inertia (WCSS)**: Lower = more compact. Use Elbow plot to choose k.
- **Cluster Sizes**: Check balance — very small clusters may be noise.

## Common Pitfalls
1. **Forgetting to scale** — features with larger ranges dominate distance. ALWAYS scale.
2. **Choosing k arbitrarily** — ALWAYS use Elbow + Silhouette analysis.
3. **Non-spherical clusters** — K-Means fails on elongated/concentric shapes. Use DBSCAN or GMM.
4. **Sensitive to outliers** — outliers pull centroids. Consider removing outliers first or using MiniBatch.
5. **Not setting random_state** — results differ each run due to random initialization.
6. **n_init=1** — single initialization can get stuck in local minimum. Use n_init >= 10.

## Dataset Size Guidelines

| Size | Rows | Recommendation |
|---|---|---|
| Small | < 1k | KMeans is fast enough. |
| Medium | 1k–50k | KMeans works well. Increase `n_init` for stability. |
| Large | 50k–500k | Use MiniBatchKMeans. Standard KMeans gets slow. |
| Very Large | > 500k | MiniBatchKMeans required with `batch_size` 1024–4096. |
