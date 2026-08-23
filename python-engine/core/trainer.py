import os
import uuid
import time
import joblib
import numpy as np
import pandas as pd
from typing import Dict, Any, Optional

from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler, LabelEncoder
from sklearn.metrics import (
    accuracy_score, precision_score, recall_score, f1_score,
    confusion_matrix, roc_auc_score, r2_score, mean_absolute_error,
    mean_squared_error
)

from core.kernel import read_csv_robust
from core.algorithm_registry import get_model_class, create_model


def train_model(
    csv_path: str,
    target_column: str,
    problem_type: str,
    algorithm: str,
    test_size: float = 0.2,
    hyperparams: Optional[Dict[str, Any]] = None,
    task_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Train machine learning model on dataset and return metrics & model metadata."""
    if not os.path.exists(csv_path):
        raise FileNotFoundError(f"CSV file not found: {csv_path}")

    df = read_csv_robust(csv_path)

    if target_column not in df.columns:
        raise ValueError(f"Target column '{target_column}' not found in dataset. Available: {list(df.columns)}")

    df = df.dropna(subset=[target_column]).copy()
    if len(df) < 4:
        raise ValueError("Dataset must contain at least 4 valid samples for training.")

    y_raw = df[target_column]
    cols_to_drop = [target_column]
    if "split_set" in df.columns:
        cols_to_drop.append("split_set")
    for c in df.columns:
        if c.lower() == "id" or c.lower().endswith("_id"):
            cols_to_drop.append(c)
    X_raw = df.drop(columns=[c for c in cols_to_drop if c in df.columns])

    is_classification = problem_type.lower() == "classification"

    label_encoder: Optional[LabelEncoder] = None
    if is_classification:
        label_encoder = LabelEncoder()
        y = label_encoder.fit_transform(y_raw.astype(str))
    else:
        y = pd.to_numeric(y_raw, errors="coerce").values
        valid_mask = ~np.isnan(y)
        X_raw = X_raw.iloc[valid_mask]
        y = y[valid_mask]
        if len(y) < 4:
            raise ValueError(f"Target column '{target_column}' contains insufficient numeric samples for regression.")

    X = X_raw.copy()

    for col in X.columns:
        if not pd.api.types.is_numeric_dtype(X[col]):
            X[col] = X[col].fillna("Missing").astype(str)

    X = pd.get_dummies(X, drop_first=True)

    for col in X.columns:
        if pd.api.types.is_numeric_dtype(X[col]):
            median_val = X[col].median() if not X[col].dropna().empty else 0
            X[col] = X[col].fillna(median_val)
        else:
            X[col] = pd.to_numeric(X[col], errors="coerce").fillna(0)

    X = X.astype(float)
    if X.shape[1] == 0:
        raise ValueError("No feature columns available for model training.")

    if not (0.0 < test_size < 1.0):
        test_size = 0.2

    stratify = None
    if is_classification:
        unique, counts = np.unique(y, return_counts=True)
        if len(unique) > 1 and np.min(counts) >= 2:
            stratify = y

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=test_size, random_state=42, stratify=stratify
    )

    scaler = StandardScaler()
    X_train_scaled = scaler.fit_transform(X_train)
    X_test_scaled = scaler.transform(X_test)

    model_cls = get_model_class(problem_type, algorithm)
    model = create_model(model_cls, hyperparams)

    start_time = time.time()
    model.fit(X_train_scaled, y_train)
    preds = model.predict(X_test_scaled)
    duration_ms = int((time.time() - start_time) * 1000)

    if is_classification:
        acc = float(accuracy_score(y_test, preds))
        prec = float(precision_score(y_test, preds, average="weighted", zero_division=0))
        rec = float(recall_score(y_test, preds, average="weighted", zero_division=0))
        f1 = float(f1_score(y_test, preds, average="weighted", zero_division=0))
        cm = confusion_matrix(y_test, preds).tolist()

        metrics = {
            "accuracy": round(acc, 4),
            "precision": round(prec, 4),
            "recall": round(rec, 4),
            "f1": round(f1, 4),
        }

        roc_auc = None
        if len(np.unique(y_test)) == 2:
            try:
                if hasattr(model, "predict_proba"):
                    probas = model.predict_proba(X_test_scaled)[:, 1]
                    roc_auc = round(float(roc_auc_score(y_test, probas)), 4)
                elif hasattr(model, "decision_function"):
                    scores = model.decision_function(X_test_scaled)
                    roc_auc = round(float(roc_auc_score(y_test, scores)), 4)
            except Exception:
                roc_auc = None
    else:
        r2 = float(r2_score(y_test, preds))
        mae = float(mean_absolute_error(y_test, preds))
        mse = float(mean_squared_error(y_test, preds))
        rmse = float(np.sqrt(mse))

        metrics = {
            "r2": round(r2, 4),
            "mae": round(mae, 4),
            "mse": round(mse, 4),
            "rmse": round(rmse, 4),
        }
        cm = None
        roc_auc = None

    if not task_id:
        task_id = uuid.uuid4().hex[:10]

    model_id = f"model_{task_id}"
    models_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "models"))
    os.makedirs(models_dir, exist_ok=True)
    model_path = os.path.join(models_dir, f"{model_id}.joblib")

    artifact = {
        "model": model,
        "scaler": scaler,
        "label_encoder": label_encoder,
        "feature_names": list(X.columns),
        "target_column": target_column,
        "problem_type": problem_type,
        "algorithm": algorithm,
        "metrics": metrics,
    }
    joblib.dump(artifact, model_path)

    return {
        "success": True,
        "status": "success",
        "stdout": f"Model {algorithm} ({problem_type}) berhasil dilatih pada target '{target_column}'.",
        "stderr": "",
        "execution_time_ms": duration_ms,
        "model_id": model_id,
        "metrics": metrics,
        "feature_names": list(X.columns),
        "target_column": target_column,
        "problem_type": problem_type,
        "algorithm": algorithm,
        "confusion_matrix": cm,
        "roc_auc": roc_auc,
        "model_path": model_path,
        "duration_ms": duration_ms,
    }
