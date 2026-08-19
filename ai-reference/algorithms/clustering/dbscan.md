---
id: algorithm.clustering.dbscan
version: 2
owner: system
self_learning: true
---

# DBSCAN Clustering

## Overview
DBSCAN (Density-Based Spatial Clustering of Applications with Noise) groups data by density. Points with enough neighbors within radius epsilon are core points forming clusters. Points belonging to no cluster are labeled noise (-1). Does not require k upfront and finds clusters of arbitrary shapes.

## When to Use
- Non-spherical, elongated, concentric, or arbitrarily shaped clusters.
- Data has noise/outliers that need detection and separation.
- Number of clusters unknown — DBSCAN determines it from density.
- Clusters of varying size and shape.
- Outlier detection as a side product of clustering.
- Medium datasets (more scalable than hierarchical).

## When NOT to Use
- Clusters with very different densities — DBSCAN uses one global eps, cannot capture mixed-density.
- Very high-dimensional data (> 50 features) — curse of dimensionality makes eps hard to determine. PCA first.
- Need to assign new data to clusters — DBSCAN has no `predict()` (only `fit_predict()`).
- Very large datasets (> 100k rows) without spatial indexing — can be slow.
- All data expected in clusters — DBSCAN may label most data as noise if parameters are wrong.

## Prerequisites
- **Scaling required**: StandardScaler. DBSCAN is distance-based — feature scales must be uniform.
- **Encoding required**: Categoricals must be encoded to numeric.
- **Missing values**: Must be handled.
- **Optional**: PCA if features > 20.

## Hyperparameters

| Parameter | Default | Range | Guide |
|---|---|---|---|
| `eps` | `0.5` | data-dependent | **Most critical.** Neighborhood radius. Use k-distance plot (knee method) to determine. Too small = all noise. Too large = single cluster. |
| `min_samples` | 5 | 3–50 | Minimum points within eps to form a core point. Rule of thumb: `min_samples >= n_features + 1`. Increase for noisy data. |
| `metric` | `'euclidean'` | `'euclidean'`, `'manhattan'`, `'cosine'` | Euclidean is standard. Manhattan for high-dimensional data. |

## Code Template

### Basic Clustering & Evaluation

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.cluster import DBSCAN
from sklearn.metrics import silhouette_score
import json

X = df.copy()
if target_col in X.columns:
    X = X.drop(columns=[target_col])

model = DBSCAN(eps=0.5, min_samples=5, metric='euclidean')
labels = model.fit_predict(X)
df['cluster'] = labels

n_clusters = len(set(labels)) - (1 if -1 in labels else 0)
n_noise = (labels == -1).sum()

print(f"Clusters found: {n_clusters}")
print(f"Noise points: {n_noise} ({n_noise/len(labels)*100:.1f}%)")

if n_clusters >= 2:
    mask = labels != -1
    if mask.sum() > 1:
        sil = silhouette_score(X[mask], labels[mask])
        print(f"Silhouette Score (excl. noise): {sil:.4f}")
    else:
        sil = None
else:
    sil = None
    print("Warning: < 2 clusters found. Adjust eps/min_samples.")

cluster_counts = pd.Series(labels).value_counts().sort_index()
print("\nCluster Sizes:")
for cid, count in cluster_counts.items():
    label = "Noise" if cid == -1 else f"Cluster {cid}"
    print(f"  {label}: {count} ({count/len(labels)*100:.1f}%)")

results = {
    "algorithm": "DBSCAN",
    "n_clusters": n_clusters,
    "n_noise": int(n_noise),
    "noise_pct": round(n_noise/len(labels)*100, 1),
    "silhouette_score": round(sil, 4) if sil is not None else None,
    "cluster_sizes": {str(k): int(v) for k, v in cluster_counts.items()}
}
print("\n=== RESULTS_JSON ===")
print(json.dumps(results, default=str))
```

### Optimal eps via k-Distance Plot

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.neighbors import NearestNeighbors
from sklearn.cluster import DBSCAN
from sklearn.metrics import silhouette_score
import json

X = df.copy()
if target_col in X.columns:
    X = X.drop(columns=[target_col])

min_samples = max(5, X.shape[1] + 1)

nn = NearestNeighbors(n_neighbors=min_samples)
nn.fit(X)
distances, _ = nn.kneighbors(X)
k_distances = np.sort(distances[:, -1])

eps_candidates = sorted(set(
    round(np.percentile(k_distances, p), 4) for p in [85, 90, 93, 95, 97]
))

print(f"min_samples: {min_samples}")
print(f"k-distance: min={k_distances.min():.4f}, median={np.median(k_distances):.4f}, max={k_distances.max():.4f}")
print(f"\n{'eps':>8} | {'Clusters':>8} | {'Noise%':>7} | {'Silhouette':>10}")
print("-" * 42)

best_eps, best_sil = eps_candidates[0], -1
for eps in eps_candidates:
    lbl = DBSCAN(eps=eps, min_samples=min_samples).fit_predict(X)
    nc = len(set(lbl)) - (1 if -1 in lbl else 0)
    noise_pct = (lbl == -1).sum() / len(lbl) * 100
    sil = silhouette_score(X[lbl != -1], lbl[lbl != -1]) if nc >= 2 and (lbl != -1).sum() > 1 else -1
    print(f"{eps:>8} | {nc:>8} | {noise_pct:>6.1f}% | {sil:>10.4f}")
    if sil > best_sil and nc >= 2 and noise_pct < 50:
        best_sil, best_eps = sil, eps

print(f"\nRecommended eps: {best_eps} (Silhouette: {best_sil:.4f})")

results = {"analysis": "k-Distance Eps Selection", "recommended_eps": best_eps, "best_silhouette": round(best_sil, 4)}
print("\n=== RESULTS_JSON ===")
print(json.dumps(results, default=str))
```

## Evaluation Metrics
- **Silhouette Score** (exclude noise): > 0.5 = strong. Compute only on non-noise points.
- **Noise Percentage**: Too high (> 30–40%) means eps/min_samples need adjustment.
- **Number of Clusters**: Automatically determined. Only 1 cluster = eps too large.
- **Cluster Sizes**: Very small clusters may be artifacts.

## Common Pitfalls
1. **eps chosen arbitrarily** — ALWAYS use k-distance plot or percentile heuristic. Default 0.5 is rarely optimal.
2. **Forgetting to scale** — eps=0.5 means very different things on features ranging 0–1 vs 0–1000. ALWAYS scale.
3. **Too much noise** — eps too small or min_samples too large. Relax both.
4. **Single giant cluster** — eps too large. All data connected via density chain.
5. **High dimensions** — Euclidean distance becomes less meaningful above ~50 features. PCA first.
6. **Mixed-density clusters** — one global eps cannot capture both dense and sparse clusters. Consider HDBSCAN.
7. **No predict() support** — DBSCAN only has `fit_predict()`. Must re-run for new data.

## Dataset Size Guidelines

| Size | Rows | Recommendation |
|---|---|---|
| Small | < 1k | Good. eps easy to determine via k-distance. |
| Medium | 1k–50k | Ideal. DBSCAN is efficient. |
| Large | 50k–100k | Still OK but getting slow. Use `algorithm='ball_tree'`. |
| Very Large | > 100k | Can be slow. Consider MiniBatchKMeans or subsample. |
