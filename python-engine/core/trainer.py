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
from sklearn.linear_model import LogisticRegression
from sklearn.svm import SVC
from sklearn.neighbors import KNeighborsClassifier
from sklearn.neural_network import MLPClassifier

from core.profiling import read_csv_robust
from core.algorithm_registry import get_model_class, create_model
from core.trainer_export import generate_standalone_pipeline_code
from core.trainer_diagnostics import (
    generate_quality_warnings, extract_feature_importances, get_clean_feature_names,
    compute_evaluation_metrics,
)
from core.trainer_cv import compare_and_train_models, DEFAULT_CANDIDATES
from core import task_types

SCALE_SENSITIVE_MODELS = (
    LogisticRegression, SVC, KNeighborsClassifier, MLPClassifier,
)


def is_scale_sensitive(model_cls: Type) -> bool:
    try:
        return issubclass(model_cls, SCALE_SENSITIVE_MODELS)
    except TypeError:
        return False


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


def train_model(
    csv_path: str,
    target_column: Optional[str] = None,
    problem_type: str = "classification",
    algorithm: str = "Random Forest",
    test_size: float = 0.2,
    cv_folds: int = 5,
    hyperparams: Optional[Dict[str, Any]] = None,
    task_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Train machine learning model on dataset and return metrics & model metadata."""
    if not os.path.exists(csv_path):
        raise FileNotFoundError(f"CSV file not found: {csv_path}")

    df = read_csv_robust(csv_path)
    if len(df) < 4:
        raise ValueError("Dataset must contain at least 4 valid samples for training.")

    task_types.ensure_classification(problem_type)
    model_cls = get_model_class(problem_type, algorithm)

    if not target_column or target_column not in df.columns:
        raise ValueError(f"Target column '{target_column}' not found in dataset. Available: {list(df.columns)}")

    df = df.dropna(subset=[target_column]).copy()
    if len(df) < 4:
        raise ValueError("Dataset must contain at least 4 valid samples for training.")

    y_raw = df[target_column]
    drop_cols = [c for c in df.columns if c == target_column or c == "split_set" or c.lower() == "id" or c.lower().endswith("_id")]
    X = df.drop(columns=drop_cols)

    label_encoder = LabelEncoder()
    y: np.ndarray = np.asarray(label_encoder.fit_transform(y_raw.astype(str)))

    if X.shape[1] == 0:
        raise ValueError("No feature columns available for model training.")

    for col in X.columns:
        if not pd.api.types.is_numeric_dtype(X[col]):
            X[col] = X[col].apply(lambda v: str(v) if pd.notna(v) else np.nan)

    test_size = test_size if 0.0 < test_size < 1.0 else 0.2
    stratify = y if (len(np.unique(y)) > 1 and int(np.min(np.unique(y, return_counts=True)[1])) >= 2) else None

    X_train, X_test, y_train, y_test = cast(
        Tuple[pd.DataFrame, pd.DataFrame, np.ndarray, np.ndarray],
        train_test_split(X, y, test_size=test_size, random_state=42, stratify=stratify),
    )
    numeric_cols = [c for c in X_train.columns if pd.api.types.is_numeric_dtype(X_train[c])]
    categorical_cols = [c for c in X_train.columns if c not in numeric_cols]

    preprocessor = _build_preprocessor(numeric_cols, categorical_cols, model_cls)
    model = create_model(model_cls, hyperparams)
    pipeline = Pipeline(steps=[("preprocessor", preprocessor), ("model", model)])

    start_time = time.time()
    pipeline.fit(X_train, y_train)
    preds = pipeline.predict(X_test)
    duration_ms = int((time.time() - start_time) * 1000)

    feature_names = get_clean_feature_names(pipeline.named_steps["preprocessor"]) or list(X.columns)
    imp_names, imp_values = extract_feature_importances(pipeline, feature_names, X_test, y_test)
    metrics, cm, roc_auc = compute_evaluation_metrics(
        pipeline=pipeline, X_test=X_test, y_test=y_test, preds=preds,
    )
    warnings = generate_quality_warnings(
        X=X, y=y, y_test=y_test, metrics=metrics,
    )
    export_script = generate_standalone_pipeline_code(
        pipeline=pipeline, target_column=target_column,
        numeric_cols=numeric_cols, categorical_cols=categorical_cols,
        test_size=test_size, label_encoder=label_encoder,
    )
    raw_model = pipeline.named_steps.get("model", model)
    model_id, model_path = _save_artifact({
        "pipeline": pipeline, "model": pipeline, "raw_model": raw_model, "label_encoder": label_encoder,
        "feature_names": feature_names, "importances": imp_values, "target_column": target_column,
        "problem_type": problem_type, "algorithm": algorithm, "metrics": metrics,
    }, task_id)

    return {
        "success": True, "status": "success",
        "stdout": f"Model {algorithm} ({problem_type}) berhasil dilatih pada target '{target_column}'.",
        "stderr": "", "execution_time_ms": duration_ms, "model_id": model_id, "model_path": model_path,
        "metrics": metrics, "feature_names": imp_names if imp_names else feature_names,
        "importances": imp_values, "target_column": target_column, "problem_type": problem_type,
        "algorithm": algorithm,
        "cm": cm, "confusion_matrix": cm, "roc_auc": roc_auc, "warnings": warnings, "export_script": export_script,
    }


__all__ = [
    "SCALE_SENSITIVE_MODELS", "DEFAULT_CANDIDATES",
    "is_scale_sensitive", "_build_preprocessor",
    "train_model", "compare_and_train_models",
    "generate_quality_warnings", "extract_feature_importances", "get_clean_feature_names",
    "generate_standalone_pipeline_code",
]
