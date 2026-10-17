from typing import Dict, Any, Tuple
import numpy as np
import pandas as pd
from sklearn.model_selection import KFold, StratifiedKFold, RandomizedSearchCV
from sklearn.pipeline import Pipeline
from core.algorithm_registry import get_search_space


def train_with_tuning(
    pipeline: Pipeline,
    algorithm_name: str,
    X_train: pd.DataFrame,
    y_train: np.ndarray,
    tuning_mode: str = "balanced",
    cv_folds: int = 5,
    scoring: str = "accuracy",
) -> Tuple[Pipeline, Dict[str, Any], float]:
    """Tune pipeline hyperparameters on X_train using RandomizedSearchCV or fit directly if quick mode."""
    norm_mode = (tuning_mode or "balanced").lower()
    search_space = get_search_space(algorithm_name)

    if norm_mode == "quick" or not search_space:
        pipeline.fit(X_train, y_train)
        return pipeline, {}, 0.0

    n_iter = 10 if norm_mode == "balanced" else 30
    total_combinations = 1
    for vals in search_space.values():
        total_combinations *= max(1, len(vals))
    n_iter = max(1, min(n_iter, total_combinations))

    effective_cv = cv_folds if cv_folds >= 2 else 5
    if len(X_train) < effective_cv:
        effective_cv = max(2, len(X_train) // 2)

    unique_labels, counts = np.unique(y_train, return_counts=True)
    if len(unique_labels) > 1 and (np.issubdtype(y_train.dtype, np.integer) or str(y_train.dtype) in ("int32", "int64", "object")):
        min_count = int(np.min(counts)) if len(counts) > 0 else 0
        cv_splitter = StratifiedKFold(n_splits=effective_cv, shuffle=True, random_state=42) if (min_count >= effective_cv and len(unique_labels) > 1) else KFold(n_splits=effective_cv, shuffle=True, random_state=42)
    else:
        cv_splitter = KFold(n_splits=effective_cv, shuffle=True, random_state=42)

    try:
        search = RandomizedSearchCV(
            estimator=pipeline,
            param_distributions=search_space,
            n_iter=n_iter,
            cv=cv_splitter,
            scoring=scoring,
            random_state=42,
            n_jobs=-1,
            refit=True,
        )
        search.fit(X_train, y_train)
        best_params = {k.replace("model__", ""): v for k, v in search.best_params_.items()}
        return search.best_estimator_, best_params, float(search.best_score_)
    except Exception:
        pipeline.fit(X_train, y_train)
        return pipeline, {}, 0.0
