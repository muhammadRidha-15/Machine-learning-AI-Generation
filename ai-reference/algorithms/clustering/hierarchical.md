---
id: algorithm.clustering.hierarchical
version: 2
owner: system
self_learning: true
---

# Hierarchical / Agglomerative Clustering

## Overview
Bottom-up hierarchical clustering: starts with each point as its own cluster, iteratively merges the two closest clusters until the target number is reached. Produces a dendrogram visualizing hierarchical relationships. Does not require k upfront if using dendrogram analysis.

## When to Use
- Hierarchy visualization (dendrogram) needed to understand data structure.
- Number of clusters unknown — dendrogram helps determine k visually.
- Nested or hierarchically structured clusters.
- Small to medium datasets (< 10k rows).
- Domains with natural hierarchy (taxonomy, organization, phylogenetics).

## When NOT to Use
- Large datasets (> 20k rows) — memory O(n^2) and time O(n^3). Very slow, may crash.
- Need to predict cluster for new data — agglomerative only has `fit_predict()`, no `predict()`.
- Speed required — K-Means is much faster.

## Prerequisites
- **Scaling required**: StandardScaler. Distance-based — different scales bias results.
- **Encoding required**: Categoricals must be encoded to numeric.
- **Missing values**: Must be handled.
- **Watch dataset size**: > 20k rows risks timeout/memory errors.

## Hyperparameters

| Parameter | Default | Range | Guide |
|---|---|---|---|
| `n_clusters` | 2 | 2–20 | Target cluster count. Use dendrogram to choose. |
| `linkage` | `'ward'` | `'ward'`, `'complete'`, `'average'`, `'single'` | `'ward'` minimizes intra-cluster variance (K-Means-like). `'complete'` = compact clusters. `'single'` = chain-like (rarely optimal). |
| `metric` | `'euclidean'` | `'euclidean'`, `'manhattan'`, `'cosine'` | `'ward'` only supports `'euclidean'`. |

## Code Template

### Basic Clustering & Evaluation

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.cluster import AgglomerativeClustering
from sklearn.metrics import silhouette_score, calinski_harabasz_score, davies_bouldin_score
import json

X = df.copy()
if target_col in X.columns:
    X = X.drop(columns=[target_col])

model = AgglomerativeClustering(n_clusters=3, linkage='ward', metric='euclidean')
labels = model.fit_predict(X)
df['cluster'] = labels

sil = silhouette_score(X, labels)
ch = calinski_harabasz_score(X, labels)
db = davies_bouldin_score(X, labels)

print(f"Clusters: {model.n_clusters}")
print(f"Silhouette Score: {sil:.4f}")
print(f"Calinski-Harabasz: {ch:.2f}")
print(f"Davies-Bouldin: {db:.4f}")

cluster_counts = pd.Series(labels).value_counts().sort_index()
print("\nCluster Sizes:")
for cid, count in cluster_counts.items():
    print(f"  Cluster {cid}: {count} ({count/len(labels)*100:.1f}%)")

results = {
    "algorithm": "Agglomerative Clustering",
    "n_clusters": model.n_clusters,
    "linkage": "ward",
    "silhouette_score": round(sil, 4),
    "calinski_harabasz": round(ch, 2),
    "davies_bouldin": round(db, 4),
    "cluster_sizes": {str(k): int(v) for k, v in cluster_counts.items()}
}
print("\n=== RESULTS_JSON ===")
print(json.dumps(results, default=str))
```

### Dendrogram Analysis (Optimal k)

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from scipy.cluster.hierarchy import linkage, fcluster
from sklearn.metrics import silhouette_score
import json

X = df.copy()
if target_col in X.columns:
    X = X.drop(columns=[target_col])

sample_size = min(len(X), 5000)
X_sample = X.sample(n=sample_size, random_state=42) if len(X) > sample_size else X

Z = linkage(X_sample, method='ward', metric='euclidean')

print("Silhouette Analysis per k:")
print(f"{'k':>3} | {'Silhouette':>10}")
print("-" * 20)

best_k, best_sil = 2, -1
for k in range(2, min(11, len(X_sample))):
    labels = fcluster(Z, t=k, criterion='maxclust')
    sil = silhouette_score(X_sample, labels)
    print(f"{k:>3} | {sil:>10.4f}")
    if sil > best_sil:
        best_sil = sil
        best_k = k

print(f"\nBest k: {best_k} (Silhouette: {best_sil:.4f})")

results = {"analysis": "Dendrogram + Silhouette", "best_k": best_k, "best_silhouette": round(best_sil, 4)}
print("\n=== RESULTS_JSON ===")
print(json.dumps(results, default=str))
```

## Evaluation Metrics
- **Silhouette Score**: > 0.5 = strong. > 0.25 = reasonable.
- **Calinski-Harabasz / Davies-Bouldin**: Higher/lower = better respectively.
- **Dendrogram**: Cut at the height with the largest gap.
- **Cluster Sizes**: Check balance.

## Common Pitfalls
1. **Dataset too large** — > 20k rows risks timeout or OOM. ALWAYS subsample for dendrogram. Consider K-Means.
2. **Forgetting to scale** — distance-based clustering biased by large-scale features.
3. **Ward with non-Euclidean metric** — `linkage='ward'` only supports `metric='euclidean'`. Other combinations error.
4. **No predict() support** — cannot assign new data to clusters. Only `fit_predict()`.
5. **Single linkage chaining** — `linkage='single'` tends to create elongated chain clusters. Rarely optimal.

## Dataset Size Guidelines

| Size | Rows | Recommendation |
|---|---|---|
| Small | < 1k | Ideal. Dendrogram is informative. |
| Medium | 1k–10k | Still OK. Training takes a few seconds. |
| Large | 10k–20k | Getting slow. Subsample for dendrogram. |
| Very Large | > 20k | Not recommended — risk timeout/OOM. Use K-Means/MiniBatchKMeans. |
