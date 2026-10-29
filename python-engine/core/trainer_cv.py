import os
import uuid
import time
import joblib
import numpy as np
import pandas as pd
from typing import Dict, Any, Optional, List, Tuple, cast

from sklearn.model_selection import train_test_split, KFold, StratifiedKFold, cross_val_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import LabelEncoder

from core.profiling import read_csv_robust
from core.algorithm_registry import get_model_class, create_model
from core.trainer_tuning import train_with_tuning
from core.trainer_diagnostics import (
    generate_quality_warnings,
    extract_feature_importances,
    get_clean_feature_names,
    compute_evaluation_metrics,
)
from core.trainer_export import generate_standalone_pipeline_code

DEFAULT_CANDIDATES = {
    "regression": ["Ridge", "Random Forest Regressor", "Gradient Boosting Regressor"],
    "classification": ["Logistic Regression", "Random Forest Classifier", "Gradient Boosting Classifier"]
}


def compare_and_train_models(
    csv_path: str,
    target_column: Optional[str] = None,
    problem_type: str = "classification",
    candidate_algorithms: Optional[List[str]] = None,
    test_size: float = 0.2,
    cv_folds: int = 5,
    tuning_mode: str = "balanced",
    hyperparams: Optional[Dict[str, Any]] = None,
    task_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Evaluate candidate models via CV on train set, fit best on full train set with tuning, evaluate on test set."""
    # ponytail: Lazy import avoids circular dependency with core.trainer facade. Upgrade path: extract preprocessing to dedicated module if reused elsewhere.
    from core.trainer import _build_preprocessor

    if not os.path.exists(csv_path):
        raise FileNotFoundError(f"CSV file not found: {csv_path}")

    df = read_csv_robust(csv_path)
    if not target_column or target_column not in df.columns:
        raise ValueError(f"Target column '{target_column}' not found in dataset. Available: {list(df.columns)}")

    df = df.dropna(subset=[target_column]).copy()
    if len(df) < 4:
        raise ValueError("Dataset must contain at least 4 valid samples for training.")

    norm_prob = (problem_type or "").lower()
    is_classification = norm_prob in ("classification", "binary_classification", "multiclass_classification")

    y_raw = df[target_column]
    drop_cols = [target_column] + [c for c in ["split_set"] if c in df.columns]
    drop_cols += [c for c in df.columns if c.lower() == "id" or c.lower().endswith("_id")]
    X = df.drop(columns=[c for c in drop_cols if c in df.columns])

    label_encoder: Optional[LabelEncoder] = None
    if is_classification:
        label_encoder = LabelEncoder()
        y: np.ndarray = np.asarray(label_encoder.fit_transform(y_raw.astype(str)))
    else:
        y_series = cast(pd.Series, pd.to_numeric(y_raw, errors="coerce"))
        valid_mask = y_series.notna()
        X, y = X.loc[valid_mask], np.asarray(y_series.dropna().to_numpy())
        if len(y) < 4:
            raise ValueError(f"Target column '{target_column}' contains insufficient numeric samples for training.")

    if X.shape[1] == 0:
        raise ValueError("No feature columns available for model training.")

    for col in X.columns:
        if not pd.api.types.is_numeric_dtype(X[col]):
            X[col] = X[col].apply(lambda v: str(v) if pd.notna(v) else np.nan)

    test_size = test_size if 0.0 < test_size < 1.0 else 0.2
    stratify = y if (is_classification and len(np.unique(y)) > 1 and int(np.min(np.unique(y, return_counts=True)[1])) >= 2) else None

    X_train, X_test, y_train, y_test = cast(
        Tuple[pd.DataFrame, pd.DataFrame, np.ndarray, np.ndarray],
        train_test_split(X, y, test_size=test_size, random_state=42, stratify=stratify),
    )
    numeric_cols = [c for c in X_train.columns if pd.api.types.is_numeric_dtype(X_train[c])]
    categorical_cols = [c for c in X_train.columns if c not in numeric_cols]

    effective_cv_folds = cv_folds if cv_folds >= 2 else 5
    if len(X_train) < effective_cv_folds:
        effective_cv_folds = max(2, len(X_train) // 2)

    if is_classification:
        _, class_counts = np.unique(y_train, return_counts=True)
        min_class_count = int(np.min(class_counts)) if len(class_counts) > 0 else 0
        cv = StratifiedKFold(n_splits=effective_cv_folds, shuffle=True, random_state=42) if (min_class_count >= effective_cv_folds and len(class_counts) > 1) else KFold(n_splits=effective_cv_folds, shuffle=True, random_state=42)
        scoring = "f1_weighted" if len(np.unique(y_train)) > 2 else "accuracy"
    else:
        cv = KFold(n_splits=effective_cv_folds, shuffle=True, random_state=42)
        scoring = "r2"

    candidates = candidate_algorithms if candidate_algorithms and len(candidate_algorithms) > 0 else (
        DEFAULT_CANDIDATES.get("classification" if is_classification else "regression", ["Random Forest"])
    )

    comparison_results: List[Dict[str, Any]] = []
    best_score, best_algo, best_pipeline = -float("inf"), None, None

    for algo_name in candidates:
        try:
            model_cls = get_model_class(problem_type, algo_name)
            model_instance = create_model(model_cls, hyperparams)
            preprocessor = _build_preprocessor(numeric_cols, categorical_cols, model_cls)
            pipeline = Pipeline(steps=[("preprocessor", preprocessor), ("model", model_instance)])

            start_t = time.time()
            scores = cross_val_score(pipeline, X_train, y_train, cv=cv, scoring=scoring, n_jobs=-1)
            duration_ms = int((time.time() - start_t) * 1000)

            mean_score, std_score = float(np.mean(scores)), float(np.std(scores))
            comparison_results.append({
                "algorithm": algo_name, "cv_metric": scoring, "cv_mean": round(mean_score, 4),
                "cv_std": round(std_score, 4), "fit_time_ms": duration_ms, "status": "success", "error_message": None,
            })
            if mean_score > best_score:
                best_score, best_algo, best_pipeline = mean_score, algo_name, pipeline
        except Exception as e:
            comparison_results.append({
                "algorithm": algo_name, "cv_metric": scoring, "cv_mean": 0.0, "cv_std": 0.0,
                "fit_time_ms": 0, "status": "failed", "error_message": str(e),
            })

    if best_pipeline is None or best_algo is None:
        raise ValueError(f"Seluruh kandidat algoritma gagal dievaluasi cross-validation: {[r.get('error_message') for r in comparison_results]}")

    start_time = time.time()
    best_pipeline, best_params, _ = train_with_tuning(
        pipeline=best_pipeline, algorithm_name=best_algo, X_train=X_train, y_train=y_train,
        tuning_mode=tuning_mode, cv_folds=effective_cv_folds, scoring=scoring,
    )
    preds = best_pipeline.predict(X_test)
    duration_ms = int((time.time() - start_time) * 1000)

    feature_names = get_clean_feature_names(best_pipeline.named_steps["preprocessor"]) or list(X.columns)
    imp_names, imp_values = extract_feature_importances(best_pipeline, feature_names, X_test, y_test)

    metrics, cm, roc_auc = compute_evaluation_metrics(
        pipeline=best_pipeline, X_test=X_test, y_test=y_test, preds=preds,
        is_classification=is_classification, cv_score=best_score, cv_metric=scoring,
    )
    quality_warnings = generate_quality_warnings(
        problem_type=problem_type, X=X, y=y, y_test=y_test, metrics=metrics,
        cv_score=best_score if best_score > -float("inf") else None,
    )
    export_script = generate_standalone_pipeline_code(
        pipeline=best_pipeline, target_column=target_column, problem_type=problem_type,
        numeric_cols=numeric_cols, categorical_cols=categorical_cols,
        test_size=test_size, label_encoder=label_encoder,
    )

    if not task_id:
        task_id = uuid.uuid4().hex[:10]
    model_id = f"model_{task_id}"
    models_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "models"))
    os.makedirs(models_dir, exist_ok=True)
    model_path = os.path.join(models_dir, f"{model_id}.joblib")

    raw_model = best_pipeline.named_steps.get("model", best_pipeline)
    artifact = {
        "pipeline": best_pipeline, "model": best_pipeline, "raw_model": raw_model,
        "label_encoder": label_encoder, "feature_names": feature_names, "importances": imp_values,
        "target_column": target_column, "problem_type": problem_type, "algorithm": best_algo,
        "metrics": metrics, "model_comparison": comparison_results, "best_hyperparameters": best_params,
        "tuning_mode": tuning_mode,
    }
    joblib.dump(artifact, model_path)

    return {
        "success": True, "status": "success",
        "stdout": f"Perbandingan {len(candidates)} model selesai. Model terbaik: {best_algo} (CV {scoring}: {round(best_score, 4)}, Tuning: {tuning_mode}).",
        "stderr": "", "execution_time_ms": duration_ms, "model_id": model_id, "model_path": model_path,
        "metrics": metrics, "feature_names": imp_names if imp_names else feature_names,
        "importances": imp_values, "target_column": target_column, "problem_type": problem_type,
        "algorithm": best_algo, "best_algorithm": best_algo, "model_comparison": comparison_results,
        "best_hyperparameters": best_params, "tuning_mode": tuning_mode,
        "cm": cm, "confusion_matrix": cm, "roc_auc": roc_auc, "warnings": quality_warnings, "export_script": export_script,
    }
