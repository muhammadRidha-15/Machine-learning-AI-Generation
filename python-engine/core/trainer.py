import os
import uuid
import time
import joblib
import numpy as np
import pandas as pd
from typing import Dict, Any, Optional, Type, List, Tuple, cast

from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.preprocessing import StandardScaler, OneHotEncoder, LabelEncoder
from sklearn.linear_model import LogisticRegression, LinearRegression, Ridge, Lasso, ElasticNet
from sklearn.svm import SVC, SVR
from sklearn.neighbors import KNeighborsClassifier, KNeighborsRegressor
from sklearn.neural_network import MLPClassifier, MLPRegressor

from core.profiling import read_csv_robust
from core.algorithm_registry import get_model_class, create_model
from core.trainer_export import generate_standalone_pipeline_code
from core.trainer_diagnostics import (
    generate_quality_warnings, extract_feature_importances, get_clean_feature_names,
    compute_evaluation_metrics, compute_unsupervised_metrics,
)
from core.trainer_tuning import train_with_tuning
from core.trainer_cv import compare_and_train_models, DEFAULT_CANDIDATES

UNSUPERVISED_PROBLEM_TYPES = {
    "clustering", "unsupervised", "anomaly_detection", "anomaly",
    "dimensionality_reduction", "pattern_discovery"
}

SCALE_SENSITIVE_MODELS = (
    LogisticRegression, LinearRegression, Ridge, Lasso, ElasticNet,
    SVC, SVR, KNeighborsClassifier, KNeighborsRegressor, MLPClassifier, MLPRegressor,
)


def is_scale_sensitive(model_cls: Type) -> bool:
    try:
        return issubclass(model_cls, SCALE_SENSITIVE_MODELS)
    except TypeError:
        return False


def is_unsupervised_task(problem_type: str, model_cls: Type) -> bool:
    norm_prob = (problem_type or "").lower()
    if norm_prob in UNSUPERVISED_PROBLEM_TYPES:
        return True
    mod_name = getattr(model_cls, "__module__", "")
    return any(m in mod_name for m in ("cluster", "anomaly", "decomposition"))


def _build_preprocessor(numeric_cols: List[str], categorical_cols: List[str], model_cls: Type) -> ColumnTransformer:
    transformers: List[Tuple[str, Any, List[str]]] = []
    if numeric_cols:
        num_steps: List[Tuple[str, Any]] = [("imputer", SimpleImputer(strategy="median"))]
        if is_scale_sensitive(model_cls):
            num_steps.append(("scaler", StandardScaler()))
        transformers.append(("num", Pipeline(steps=num_steps), numeric_cols))
    if categorical_cols:
        cat_steps: List[Tuple[str, Any]] = [
            ("imputer", SimpleImputer(strategy="constant", fill_value="Missing")),
            ("onehot", OneHotEncoder(handle_unknown="ignore", sparse_output=False)),
        ]
        transformers.append(("cat", Pipeline(steps=cat_steps), categorical_cols))
    if not transformers:
        raise ValueError("No feature columns available for model training.")
    return ColumnTransformer(transformers=transformers, remainder="drop")


def _save_artifact(artifact: Dict[str, Any], task_id: Optional[str]) -> Tuple[str, str]:
    model_id = f"model_{task_id or uuid.uuid4().hex[:10]}"
    models_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "models"))
    os.makedirs(models_dir, exist_ok=True)
    model_path = os.path.join(models_dir, f"{model_id}.joblib")
    joblib.dump(artifact, model_path)
    return model_id, model_path


def _train_unsupervised(
    df: pd.DataFrame, target_column: Optional[str], problem_type: str,
    algorithm: str, model_cls: Type, hyperparams: Optional[Dict[str, Any]], task_id: Optional[str],
) -> Dict[str, Any]:
    drop_cols = [c for c in df.columns if (target_column and c == target_column) or c == "split_set" or c.lower() == "id" or c.lower().endswith("_id")]
    X = df.drop(columns=drop_cols).copy()
    for col in X.columns:
        if not pd.api.types.is_numeric_dtype(X[col]):
            X[col] = X[col].fillna("Missing").astype(str)
    X = pd.get_dummies(X, drop_first=True)
    for col in X.columns:
        if pd.api.types.is_numeric_dtype(X[col]):
            med = X[col].median() if not X[col].dropna().empty else 0
            X[col] = X[col].fillna(med)
        else:
            X[col] = cast(pd.Series, pd.to_numeric(X[col], errors="coerce")).fillna(0)
    X = X.astype(float)
    if X.shape[1] == 0:
        raise ValueError("No feature columns available for model training.")

    scaler = StandardScaler()
    X_scaled = scaler.fit_transform(X)
    model = create_model(model_cls, hyperparams)
    start_time = time.time()
    preds = model.fit_predict(X_scaled) if hasattr(model, "fit_predict") else (
        model.fit(X_scaled) or (model.predict(X_scaled) if hasattr(model, "predict") else np.zeros(len(X_scaled)))
    )
    duration_ms = int((time.time() - start_time) * 1000)
    norm_prob = (problem_type or "").lower()
    metrics = compute_unsupervised_metrics(model, X_scaled, preds, norm_prob, algorithm)
    model_id, model_path = _save_artifact({
        "model": model, "scaler": scaler, "label_encoder": None, "feature_names": list(X.columns),
        "target_column": target_column, "problem_type": norm_prob or "unsupervised",
        "algorithm": algorithm, "metrics": metrics,
    }, task_id)

    return {
        "success": True, "status": "success", "stdout": f"Model {algorithm} ({problem_type}) berhasil dijalankan.",
        "stderr": "", "execution_time_ms": duration_ms, "model_id": model_id, "model_path": model_path,
        "metrics": metrics, "feature_names": list(X.columns), "target_column": target_column or "none",
        "problem_type": problem_type, "algorithm": algorithm, "cm": None, "confusion_matrix": None,
        "roc_auc": None, "warnings": [], "export_script": None,
    }


def train_model(
    csv_path: str,
    target_column: Optional[str] = None,
    problem_type: str = "classification",
    algorithm: str = "Random Forest",
    test_size: float = 0.2,
    cv_folds: int = 5,
    tuning_mode: str = "balanced",
    hyperparams: Optional[Dict[str, Any]] = None,
    task_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Train machine learning model on dataset and return metrics & model metadata."""
    if not os.path.exists(csv_path):
        raise FileNotFoundError(f"CSV file not found: {csv_path}")

    df = read_csv_robust(csv_path)
    if len(df) < 4:
        raise ValueError("Dataset must contain at least 4 valid samples for training.")

    norm_prob = (problem_type or "").lower()
    model_cls = get_model_class(problem_type, algorithm)
    if is_unsupervised_task(problem_type, model_cls):
        return _train_unsupervised(df, target_column, problem_type, algorithm, model_cls, hyperparams, task_id)

    if not target_column or target_column not in df.columns:
        raise ValueError(f"Target column '{target_column}' not found in dataset. Available: {list(df.columns)}")

    df = df.dropna(subset=[target_column]).copy()
    if len(df) < 4:
        raise ValueError("Dataset must contain at least 4 valid samples for training.")

    y_raw = df[target_column]
    drop_cols = [c for c in df.columns if c == target_column or c == "split_set" or c.lower() == "id" or c.lower().endswith("_id")]
    X = df.drop(columns=drop_cols)

    is_classif = norm_prob in ("classification", "binary_classification", "multiclass_classification")
    label_encoder = None
    if is_classif:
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
    stratify = y if (is_classif and len(np.unique(y)) > 1 and int(np.min(np.unique(y, return_counts=True)[1])) >= 2) else None

    X_train, X_test, y_train, y_test = cast(
        Tuple[pd.DataFrame, pd.DataFrame, np.ndarray, np.ndarray],
        train_test_split(X, y, test_size=test_size, random_state=42, stratify=stratify),
    )
    numeric_cols = [c for c in X_train.columns if pd.api.types.is_numeric_dtype(X_train[c])]
    categorical_cols = [c for c in X_train.columns if c not in numeric_cols]

    preprocessor = _build_preprocessor(numeric_cols, categorical_cols, model_cls)
    model = create_model(model_cls, hyperparams)
    pipeline = Pipeline(steps=[("preprocessor", preprocessor), ("model", model)])

    scoring = "f1_weighted" if (is_classif and len(np.unique(y_train)) > 2) else ("accuracy" if is_classif else "r2")
    start_time = time.time()
    pipeline, best_params, cv_score = train_with_tuning(
        pipeline=pipeline, algorithm_name=algorithm, X_train=X_train, y_train=y_train,
        tuning_mode=tuning_mode, cv_folds=cv_folds, scoring=scoring,
    )
    preds = pipeline.predict(X_test)
    duration_ms = int((time.time() - start_time) * 1000)

    feature_names = get_clean_feature_names(pipeline.named_steps["preprocessor"]) or list(X.columns)
    imp_names, imp_values = extract_feature_importances(pipeline, feature_names, X_test, y_test)
    metrics, cm, roc_auc = compute_evaluation_metrics(
        pipeline=pipeline, X_test=X_test, y_test=y_test, preds=preds, is_classification=is_classif,
        cv_score=cv_score if cv_score > 0.0 else None, cv_metric=scoring if cv_score > 0.0 else None,
    )
    warnings = generate_quality_warnings(
        problem_type=problem_type, X=X, y=y, y_test=y_test, metrics=metrics,
        cv_score=cv_score if cv_score > 0.0 else None,
    )
    export_script = generate_standalone_pipeline_code(
        pipeline=pipeline, target_column=target_column, problem_type=problem_type,
        numeric_cols=numeric_cols, categorical_cols=categorical_cols,
        test_size=test_size, label_encoder=label_encoder,
    )
    raw_model = pipeline.named_steps.get("model", model)
    model_id, model_path = _save_artifact({
        "pipeline": pipeline, "model": pipeline, "raw_model": raw_model, "label_encoder": label_encoder,
        "feature_names": feature_names, "importances": imp_values, "target_column": target_column,
        "problem_type": problem_type, "algorithm": algorithm, "metrics": metrics,
        "best_hyperparameters": best_params, "tuning_mode": tuning_mode,
    }, task_id)

    return {
        "success": True, "status": "success",
        "stdout": f"Model {algorithm} ({problem_type}) berhasil dilatih pada target '{target_column}' (Tuning: {tuning_mode}).",
        "stderr": "", "execution_time_ms": duration_ms, "model_id": model_id, "model_path": model_path,
        "metrics": metrics, "feature_names": imp_names if imp_names else feature_names,
        "importances": imp_values, "target_column": target_column, "problem_type": problem_type,
        "algorithm": algorithm, "best_hyperparameters": best_params, "tuning_mode": tuning_mode,
        "cm": cm, "confusion_matrix": cm, "roc_auc": roc_auc, "warnings": warnings, "export_script": export_script,
    }


__all__ = [
    "UNSUPERVISED_PROBLEM_TYPES", "SCALE_SENSITIVE_MODELS", "DEFAULT_CANDIDATES",
    "is_scale_sensitive", "is_unsupervised_task", "_build_preprocessor",
    "train_model", "compare_and_train_models", "train_with_tuning",
    "generate_quality_warnings", "extract_feature_importances", "get_clean_feature_names",
    "generate_standalone_pipeline_code",
]
