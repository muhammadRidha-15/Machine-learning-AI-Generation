---
id: algorithm.recommendation.collaborative-filtering
version: 1
owner: system
self_learning: true
---

# Collaborative Filtering Recommendation

## Overview
Collaborative Filtering builds a recommendation system by finding patterns in user-item interaction data (ratings, purchases, clicks). It predicts a user's preference for an item based on preferences of similar users (user-based CF) or similar items (item-based CF). Matrix factorization techniques like SVD decompose the user-item matrix into latent factors.

## Variants

| Approach | Library | Best For |
|---|---|---|
| SVD (Matrix Factorization) | `surprise.SVD` | Explicit ratings (1–5 stars) |
| KNN-based CF | `surprise.KNNBasic` / `KNNWithMeans` | Small datasets, interpretable similarity |
| NMF | `surprise.NMF` | Non-negative latent factors |
| sklearn NMF | `sklearn.decomposition.NMF` | Fallback if surprise not installed |

**Note**: The `scikit-surprise` library is the primary tool for collaborative filtering. If not available, sklearn's NMF can be used as a basic fallback for matrix factorization.

## When to Use
- User-item interaction data available (ratings, purchases, views).
- Enough users AND items (cold start problem otherwise).
- Patterns exist in user preferences — users with similar taste exist.
- Explicit ratings (1–5 scale) or implicit feedback (clicks, views).
- Product/content recommendation, movie suggestions, similar items.

## When NOT to Use
- No user-item interaction data — collaborative filtering requires interaction history.
- Severe cold start — brand new users or items with no interactions cannot be recommended.
- Non-recommendation tabular data — use classification/regression instead.
- Very sparse interaction matrix (> 99.5% empty) — insufficient signal.
- Need content-based features (item descriptions, metadata) — use content-based filtering or hybrid approach.
- `surprise` library not installed — basic NMF fallback provides limited functionality.

## Prerequisites
- **User-item matrix**: Data must be transformable into a user × item matrix (or long-format with user_id, item_id, rating columns).
- **Surprise library** (recommended): `pip install scikit-surprise`. Provides SVD, KNN-based CF, cross-validation.
- **Rating scale**: Explicit ratings should have a known range (e.g., 1–5).
- **No scaling needed**: Surprise handles normalization internally.
- **Missing values**: Expected — the goal is to predict missing ratings.

## Hyperparameters (SVD — Surprise)

| Parameter | Default | Range | Guide |
|---|---|---|---|
| `n_factors` | 100 | 10–200 | Number of latent factors. More = more capacity but risk overfitting. 20–100 typical. |
| `n_epochs` | 20 | 10–50 | Training iterations. More = better fit but slower. |
| `lr_all` | 0.005 | 0.001–0.01 | Learning rate for all parameters. |
| `reg_all` | 0.02 | 0.01–0.1 | Regularization for all parameters. Higher = less overfitting. |
| `biased` | `True` | `True`, `False` | Include user/item bias terms. Almost always True. |
| `random_state` | `None` | integer | Reproducibility. |

## Code Template

### SVD with Surprise Library

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
import json

try:
    from surprise import Dataset, Reader, SVD
    from surprise.model_selection import cross_validate
    surprise_available = True
except ImportError:
    surprise_available = False

if not surprise_available:
    print("WARNING: scikit-surprise not installed. Using sklearn NMF fallback.")
    print("Install with: pip install scikit-surprise")

    # Fallback: sklearn NMF on pivoted matrix
    from sklearn.decomposition import NMF
    from sklearn.metrics import mean_squared_error

    # Assume df has columns: user_id, item_id, rating (or similar)
    cols = df.columns.tolist()
    if len(cols) >= 3:
        user_col, item_col, rating_col = cols[0], cols[1], cols[2]
    else:
        user_col, item_col, rating_col = cols[0], cols[1], target_col

    pivot = df.pivot_table(index=user_col, columns=item_col, values=rating_col, fill_value=0)

    model = NMF(n_components=20, init='random', random_state=42, max_iter=200)
    W = model.fit_transform(pivot.values)
    H = model.components_
    reconstructed = np.dot(W, H)

    # Evaluate on known ratings
    mask = pivot.values > 0
    known_true = pivot.values[mask]
    known_pred = reconstructed[mask]
    rmse = np.sqrt(mean_squared_error(known_true, known_pred))

    print(f"\nNMF Fallback Results:")
    print(f"  RMSE (on known ratings): {rmse:.4f}")
    print(f"  Matrix shape: {pivot.shape}")
    print(f"  Latent factors: 20")

    results = {
        "algorithm": "NMF (sklearn fallback)",
        "rmse": round(rmse, 4),
        "matrix_shape": list(pivot.shape),
        "n_factors": 20
    }
else:
    # Determine columns: expect user, item, rating
    cols = df.columns.tolist()
    if len(cols) >= 3:
        user_col, item_col, rating_col = cols[0], cols[1], cols[2]
    else:
        user_col, item_col, rating_col = cols[0], cols[1], target_col

    rating_min = df[rating_col].min()
    rating_max = df[rating_col].max()

    reader = Reader(rating_scale=(rating_min, rating_max))
    data = Dataset.load_from_df(df[[user_col, item_col, rating_col]], reader)

    model = SVD(
        n_factors=50,
        n_epochs=20,
        lr_all=0.005,
        reg_all=0.02,
        random_state=42
    )

    cv_results = cross_validate(model, data, measures=['RMSE', 'MAE'], cv=5, verbose=False)

    rmse_mean = cv_results['test_rmse'].mean()
    mae_mean = cv_results['test_mae'].mean()

    print(f"SVD Collaborative Filtering Results:")
    print(f"  CV RMSE: {rmse_mean:.4f} (+/- {cv_results['test_rmse'].std():.4f})")
    print(f"  CV MAE: {mae_mean:.4f} (+/- {cv_results['test_mae'].std():.4f})")
    print(f"  Latent factors: 50")
    print(f"  Rating scale: {rating_min} to {rating_max}")
    print(f"  Users: {df[user_col].nunique()}")
    print(f"  Items: {df[item_col].nunique()}")
    print(f"  Interactions: {len(df)}")

    results = {
        "algorithm": "SVD (Surprise)",
        "cv_rmse": round(rmse_mean, 4),
        "cv_mae": round(mae_mean, 4),
        "n_factors": 50,
        "n_users": int(df[user_col].nunique()),
        "n_items": int(df[item_col].nunique()),
        "n_interactions": len(df)
    }

print("\n=== RESULTS_JSON ===")
print(json.dumps(results, default=str))
```

### SVD Hyperparameter Tuning (Surprise)

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
import json

try:
    from surprise import Dataset, Reader, SVD
    from surprise.model_selection import cross_validate
    surprise_available = True
except ImportError:
    surprise_available = False
    print("ERROR: scikit-surprise not installed. Cannot tune SVD.")

if surprise_available:
    cols = df.columns.tolist()
    if len(cols) >= 3:
        user_col, item_col, rating_col = cols[0], cols[1], cols[2]
    else:
        user_col, item_col, rating_col = cols[0], cols[1], target_col

    reader = Reader(rating_scale=(df[rating_col].min(), df[rating_col].max()))
    data = Dataset.load_from_df(df[[user_col, item_col, rating_col]], reader)

    best_rmse = float('inf')
    best_params = {}

    param_sets = [
        {'n_factors': 20, 'n_epochs': 20, 'lr_all': 0.005, 'reg_all': 0.02},
        {'n_factors': 50, 'n_epochs': 20, 'lr_all': 0.005, 'reg_all': 0.02},
        {'n_factors': 100, 'n_epochs': 20, 'lr_all': 0.005, 'reg_all': 0.02},
        {'n_factors': 50, 'n_epochs': 30, 'lr_all': 0.005, 'reg_all': 0.05},
        {'n_factors': 50, 'n_epochs': 30, 'lr_all': 0.01, 'reg_all': 0.02},
    ]

    print(f"{'Factors':>8} | {'Epochs':>6} | {'LR':>6} | {'Reg':>5} | {'RMSE':>8}")
    print("-" * 42)

    for params in param_sets:
        model = SVD(random_state=42, **params)
        cv = cross_validate(model, data, measures=['RMSE'], cv=3, verbose=False)
        rmse = cv['test_rmse'].mean()

        print(f"{params['n_factors']:>8} | {params['n_epochs']:>6} | {params['lr_all']:>6} | {params['reg_all']:>5} | {rmse:>8.4f}")

        if rmse < best_rmse:
            best_rmse = rmse
            best_params = params

    print(f"\nBest params: {best_params}")
    print(f"Best RMSE: {best_rmse:.4f}")

    results = {
        "algorithm": "SVD (Tuned)",
        "best_params": {k: str(v) for k, v in best_params.items()},
        "best_rmse": round(best_rmse, 4)
    }
    print("\n=== RESULTS_JSON ===")
    print(json.dumps(results, default=str))
```

## Evaluation Metrics
- **RMSE**: Root Mean Squared Error on predicted vs actual ratings. Primary metric.
- **MAE**: Mean Absolute Error — more robust to outlier ratings.
- **Coverage**: Fraction of user-item pairs that the model can predict. Higher = better.
- **Sparsity**: Percentage of empty cells in user-item matrix. Very high sparsity (> 99%) = challenge.
- **Precision@K / Recall@K**: If evaluating top-K recommendation lists.

## Common Pitfalls
1. **Surprise not installed** — it is an optional dependency. Always wrap in try/except and provide NMF fallback.
2. **Wrong data format** — Surprise expects (user_id, item_id, rating) columns. Verify column mapping.
3. **Cold start problem** — new users/items with no interactions cannot be recommended. Need hybrid approach.
4. **Very sparse matrix** — > 99.5% missing entries mean insufficient signal. Need more interaction data.
5. **Rating scale mismatch** — `Reader(rating_scale=...)` must match actual data range. Wrong scale = biased predictions.
6. **Overfitting with high n_factors** — too many latent factors on sparse data. Start with 20–50.
7. **Confusing CF with content-based** — CF uses only interaction patterns, not item features. For content features, use a different approach.

## Dataset Size Guidelines

| Dataset Size | Interactions | Recommendation |
|---|---|---|
| Small | < 1.000 | Marginal. KNN-based CF may work better than SVD. |
| Medium | 1.000–100.000 | Good range. SVD with 20–50 factors. |
| Large | 100.000–10.000.000 | Ideal. SVD shines here. Tune n_factors and regularization. |
| Very Large | > 10.000.000 | SVD still works. Consider implicit ALS (not in surprise). |
