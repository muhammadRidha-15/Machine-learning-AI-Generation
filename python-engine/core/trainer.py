import os
import uuid
import time
import joblib
import numpy as np
import pandas as pd
from typing import Dict, Any, Optional, Type, List, Tuple

from sklearn.model_selection import train_test_split, KFold, StratifiedKFold, cross_val_score, RandomizedSearchCV
from sklearn.inspection import permutation_importance
from sklearn.pipeline import Pipeline
from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.preprocessing import StandardScaler, OneHotEncoder, LabelEncoder
from sklearn.linear_model import LogisticRegression, LinearRegression, Ridge, Lasso, ElasticNet
from sklearn.svm import SVC, SVR
from sklearn.neighbors import KNeighborsClassifier, KNeighborsRegressor
from sklearn.neural_network import MLPClassifier, MLPRegressor
from sklearn.metrics import (
    accuracy_score, precision_score, recall_score, f1_score,
    confusion_matrix, roc_auc_score, r2_score, mean_absolute_error,
    mean_squared_error, silhouette_score, davies_bouldin_score
)

from core.kernel import read_csv_robust
from core.algorithm_registry import get_model_class, create_model, get_search_space

UNSUPERVISED_PROBLEM_TYPES = {
    "clustering", "unsupervised", "anomaly_detection", "anomaly",
    "dimensionality_reduction", "pattern_discovery"
}

SCALE_SENSITIVE_MODELS = (
    LogisticRegression, LinearRegression, Ridge, Lasso, ElasticNet,
    SVC, SVR,
    KNeighborsClassifier, KNeighborsRegressor,
    MLPClassifier, MLPRegressor
)

DEFAULT_CANDIDATES = {
    "regression": ["Ridge", "Random Forest Regressor", "Gradient Boosting Regressor"],
    "classification": ["Logistic Regression", "Random Forest Classifier", "Gradient Boosting Classifier"]
}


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
    if any(m in mod_name for m in ("cluster", "anomaly", "decomposition")):
        return True
    return False


def _build_preprocessor(numeric_cols: List[str], categorical_cols: List[str], model_cls: Type) -> ColumnTransformer:
    transformers = []
    if numeric_cols:
        num_steps = [("imputer", SimpleImputer(strategy="median"))]
        if is_scale_sensitive(model_cls):
            num_steps.append(("scaler", StandardScaler()))
        transformers.append(("num", Pipeline(steps=num_steps), numeric_cols))

    if categorical_cols:
        cat_steps = [
            ("imputer", SimpleImputer(strategy="constant", fill_value="Missing")),
            ("onehot", OneHotEncoder(handle_unknown="ignore", sparse_output=False)),
        ]
        transformers.append(("cat", Pipeline(steps=cat_steps), categorical_cols))

    if not transformers:
        raise ValueError("No feature columns available for model training.")

    return ColumnTransformer(transformers=transformers, remainder="drop")


def get_clean_feature_names(preprocessor: ColumnTransformer) -> List[str]:
    try:
        raw_names = preprocessor.get_feature_names_out()
        return [name.split("__", 1)[1] if "__" in name else name for name in raw_names]
    except Exception:
        return []


def extract_feature_importances(
    pipeline: Pipeline,
    feature_names: List[str],
    X_test: pd.DataFrame,
    y_test: np.ndarray,
) -> Tuple[List[str], List[float]]:
    raw_model = pipeline.named_steps.get("model")
    if raw_model is None or len(feature_names) == 0:
        return [], []

    importances = None

    if hasattr(raw_model, "feature_importances_"):
        importances = raw_model.feature_importances_

    elif hasattr(raw_model, "coef_"):
        coefs = np.asarray(raw_model.coef_)
        if coefs.ndim == 1:
            importances = coefs
        elif coefs.ndim == 2:
            importances = coefs[0] if coefs.shape[0] == 1 else np.mean(np.abs(coefs), axis=0)

    if importances is None or len(importances) != len(feature_names):
        try:
            perm_res = permutation_importance(
                pipeline, X_test, y_test, n_repeats=5, random_state=42, n_jobs=-1
            )
            perm_importances = perm_res.importances_mean
            if len(perm_importances) == len(feature_names):
                importances = perm_importances
            elif len(perm_importances) == X_test.shape[1]:
                return list(X_test.columns), [float(v) for v in perm_importances]
        except Exception:
            importances = None

    if importances is not None and len(feature_names) == len(importances):
        return feature_names, [float(v) for v in importances]
    return [], []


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
        if min_count >= effective_cv and len(unique_labels) > 1:
            cv_splitter = StratifiedKFold(n_splits=effective_cv, shuffle=True, random_state=42)
        else:
            cv_splitter = KFold(n_splits=effective_cv, shuffle=True, random_state=42)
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

        best_params = {
            k.replace("model__", ""): v for k, v in search.best_params_.items()
        }
        return search.best_estimator_, best_params, float(search.best_score_)
    except Exception:
        pipeline.fit(X_train, y_train)
        return pipeline, {}, 0.0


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
    unsupervised = is_unsupervised_task(problem_type, model_cls)

    if unsupervised:
        cols_to_drop = []
        if target_column and target_column in df.columns:
            cols_to_drop.append(target_column)
        if "split_set" in df.columns:
            cols_to_drop.append("split_set")
        for c in df.columns:
            if c.lower() == "id" or c.lower().endswith("_id"):
                cols_to_drop.append(c)

        X_raw = df.drop(columns=[c for c in cols_to_drop if c in df.columns])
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

        scaler = StandardScaler()
        X_scaled = scaler.fit_transform(X)

        model = create_model(model_cls, hyperparams)

        start_time = time.time()
        if hasattr(model, "fit_predict"):
            preds = model.fit_predict(X_scaled)
        else:
            model.fit(X_scaled)
            preds = model.predict(X_scaled) if hasattr(model, "predict") else np.zeros(len(X_scaled))
        duration_ms = int((time.time() - start_time) * 1000)

        unique_labels = np.unique(preds)
        valid_labels = unique_labels[unique_labels != -1] if -1 in unique_labels else unique_labels
        n_clusters = len(valid_labels)

        metrics: Dict[str, Any] = {
            "samples": int(len(X)),
            "n_features": int(X.shape[1]),
        }

        # Anomaly Detection specific metrics
        if norm_prob in ("anomaly_detection", "anomaly") or "isolation" in algorithm.lower():
            n_anomalies = int(np.sum(preds == -1))
            metrics["n_anomalies"] = n_anomalies
            metrics["anomaly_ratio"] = round(n_anomalies / len(preds), 4)
            if hasattr(model, "score_samples"):
                try:
                    scores = model.score_samples(X_scaled)
                    metrics["anomaly_score_mean"] = round(float(np.mean(scores)), 4)
                except Exception:
                    pass
        else:
            # Clustering specific metrics
            metrics["n_clusters"] = int(n_clusters)
            if hasattr(model, "inertia_"):
                metrics["inertia"] = round(float(model.inertia_), 4)

            if n_clusters > 1 and len(X_scaled) > n_clusters:
                try:
                    metrics["silhouette_score"] = round(float(silhouette_score(X_scaled, preds)), 4)
                except Exception:
                    metrics["silhouette_score"] = None

                try:
                    metrics["davies_bouldin"] = round(float(davies_bouldin_score(X_scaled, preds)), 4)
                except Exception:
                    metrics["davies_bouldin"] = None

        if not task_id:
            task_id = uuid.uuid4().hex[:10]

        model_id = f"model_{task_id}"
        models_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "models"))
        os.makedirs(models_dir, exist_ok=True)
        model_path = os.path.join(models_dir, f"{model_id}.joblib")

        artifact = {
            "model": model,
            "scaler": scaler,
            "label_encoder": None,
            "feature_names": list(X.columns),
            "target_column": target_column,
            "problem_type": norm_prob or "unsupervised",
            "algorithm": algorithm,
            "metrics": metrics,
        }
        joblib.dump(artifact, model_path)

        return {
            "success": True,
            "status": "success",
            "stdout": f"Model {algorithm} ({problem_type}) berhasil dijalankan.",
            "stderr": "",
            "execution_time_ms": duration_ms,
            "model_id": model_id,
            "model_path": model_path,
            "metrics": metrics,
            "feature_names": list(X.columns),
            "target_column": target_column or "none",
            "problem_type": problem_type,
            "algorithm": algorithm,
            "cm": None,
            "confusion_matrix": None,
            "roc_auc": None,
        }

    # Supervised Classification / Regression / Time Series
    if not target_column or target_column not in df.columns:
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
    X = df.drop(columns=[c for c in cols_to_drop if c in df.columns])

    is_classification = norm_prob in ("classification", "binary_classification", "multiclass_classification")

    label_encoder: Optional[LabelEncoder] = None
    if is_classification:
        label_encoder = LabelEncoder()
        y = label_encoder.fit_transform(y_raw.astype(str))
    else:
        y = pd.to_numeric(y_raw, errors="coerce").values
        valid_mask = ~np.isnan(y)
        X = X.iloc[valid_mask]
        y = y[valid_mask]
        if len(y) < 4:
            raise ValueError(f"Target column '{target_column}' contains insufficient numeric samples for training.")

    if X.shape[1] == 0:
        raise ValueError("No feature columns available for model training.")

    for col in X.columns:
        if not pd.api.types.is_numeric_dtype(X[col]):
            X[col] = X[col].apply(lambda v: str(v) if pd.notna(v) else np.nan)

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

    numeric_cols = [c for c in X_train.columns if pd.api.types.is_numeric_dtype(X_train[c])]
    categorical_cols = [c for c in X_train.columns if c not in numeric_cols]

    preprocessor = _build_preprocessor(numeric_cols, categorical_cols, model_cls)
    model = create_model(model_cls, hyperparams)
    pipeline = Pipeline(steps=[("preprocessor", preprocessor), ("model", model)])

    scoring = "f1_weighted" if (is_classification and len(np.unique(y_train)) > 2) else ("accuracy" if is_classification else "r2")

    start_time = time.time()
    pipeline, best_params, cv_score = train_with_tuning(
        pipeline=pipeline,
        algorithm_name=algorithm,
        X_train=X_train,
        y_train=y_train,
        tuning_mode=tuning_mode,
        cv_folds=cv_folds,
        scoring=scoring,
    )
    preds = pipeline.predict(X_test)
    duration_ms = int((time.time() - start_time) * 1000)

    feature_names = get_clean_feature_names(pipeline.named_steps["preprocessor"]) or list(X.columns)
    imp_names, imp_values = extract_feature_importances(pipeline, feature_names, X_test, y_test)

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
            "cv_best_score": round(cv_score, 4) if cv_score > 0.0 else None,
            "cv_metric": scoring if cv_score > 0.0 else None,
        }

        roc_auc = None
        if len(np.unique(y_test)) == 2:
            try:
                if hasattr(pipeline, "predict_proba"):
                    probas = pipeline.predict_proba(X_test)[:, 1]
                    roc_auc = round(float(roc_auc_score(y_test, probas)), 4)
                elif hasattr(pipeline, "decision_function"):
                    scores = pipeline.decision_function(X_test)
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
            "cv_best_score": round(cv_score, 4) if cv_score > 0.0 else None,
            "cv_metric": scoring if cv_score > 0.0 else None,
        }
        cm = None
        roc_auc = None

    if not task_id:
        task_id = uuid.uuid4().hex[:10]

    model_id = f"model_{task_id}"
    models_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "models"))
    os.makedirs(models_dir, exist_ok=True)
    model_path = os.path.join(models_dir, f"{model_id}.joblib")

    raw_model = pipeline.named_steps.get("model", model)
    artifact = {
        "pipeline": pipeline,
        "model": pipeline,
        "raw_model": raw_model,
        "label_encoder": label_encoder,
        "feature_names": feature_names,
        "importances": imp_values,
        "target_column": target_column,
        "problem_type": problem_type,
        "algorithm": algorithm,
        "metrics": metrics,
        "best_hyperparameters": best_params,
        "tuning_mode": tuning_mode,
    }
    joblib.dump(artifact, model_path)

    return {
        "success": True,
        "status": "success",
        "stdout": f"Model {algorithm} ({problem_type}) berhasil dilatih pada target '{target_column}' (Tuning: {tuning_mode}).",
        "stderr": "",
        "execution_time_ms": duration_ms,
        "model_id": model_id,
        "model_path": model_path,
        "metrics": metrics,
        "feature_names": imp_names if imp_names else feature_names,
        "importances": imp_values,
        "target_column": target_column,
        "problem_type": problem_type,
        "algorithm": algorithm,
        "best_hyperparameters": best_params,
        "tuning_mode": tuning_mode,
        "cm": cm,
        "confusion_matrix": cm,
        "roc_auc": roc_auc,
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
    """Evaluate candidate models via CV on train set, fit the best on full train set with tuning, and evaluate on test set."""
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
    cols_to_drop = [target_column]
    if "split_set" in df.columns:
        cols_to_drop.append("split_set")
    for c in df.columns:
        if c.lower() == "id" or c.lower().endswith("_id"):
            cols_to_drop.append(c)
    X = df.drop(columns=[c for c in cols_to_drop if c in df.columns])

    label_encoder: Optional[LabelEncoder] = None
    if is_classification:
        label_encoder = LabelEncoder()
        y = label_encoder.fit_transform(y_raw.astype(str))
    else:
        y = pd.to_numeric(y_raw, errors="coerce").values
        valid_mask = ~np.isnan(y)
        X = X.iloc[valid_mask]
        y = y[valid_mask]
        if len(y) < 4:
            raise ValueError(f"Target column '{target_column}' contains insufficient numeric samples for training.")

    if X.shape[1] == 0:
        raise ValueError("No feature columns available for model training.")

    for col in X.columns:
        if not pd.api.types.is_numeric_dtype(X[col]):
            X[col] = X[col].apply(lambda v: str(v) if pd.notna(v) else np.nan)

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

    numeric_cols = [c for c in X_train.columns if pd.api.types.is_numeric_dtype(X_train[c])]
    categorical_cols = [c for c in X_train.columns if c not in numeric_cols]

    # Configure Cross-Validation Splitter
    effective_cv_folds = cv_folds if cv_folds >= 2 else 5
    if len(X_train) < effective_cv_folds:
        effective_cv_folds = max(2, len(X_train) // 2)

    if is_classification:
        _, class_counts = np.unique(y_train, return_counts=True)
        min_class_count = int(np.min(class_counts)) if len(class_counts) > 0 else 0
        if min_class_count >= effective_cv_folds and len(class_counts) > 1:
            cv = StratifiedKFold(n_splits=effective_cv_folds, shuffle=True, random_state=42)
        else:
            cv = KFold(n_splits=effective_cv_folds, shuffle=True, random_state=42)
        scoring = "f1_weighted" if len(np.unique(y_train)) > 2 else "accuracy"
    else:
        cv = KFold(n_splits=effective_cv_folds, shuffle=True, random_state=42)
        scoring = "r2"

    candidates = candidate_algorithms if candidate_algorithms and len(candidate_algorithms) > 0 else (
        DEFAULT_CANDIDATES.get("classification" if is_classification else "regression", ["Random Forest"])
    )

    comparison_results: List[Dict[str, Any]] = []
    best_score = -float("inf")
    best_algo = None
    best_pipeline = None

    for algo_name in candidates:
        try:
            model_cls = get_model_class(problem_type, algo_name)
            model_instance = create_model(model_cls, hyperparams)
            preprocessor = _build_preprocessor(numeric_cols, categorical_cols, model_cls)
            pipeline = Pipeline(steps=[("preprocessor", preprocessor), ("model", model_instance)])

            start_t = time.time()
            scores = cross_val_score(pipeline, X_train, y_train, cv=cv, scoring=scoring, n_jobs=-1)
            duration_ms = int((time.time() - start_t) * 1000)

            mean_score = float(np.mean(scores))
            std_score = float(np.std(scores))

            comparison_results.append({
                "algorithm": algo_name,
                "cv_metric": scoring,
                "cv_mean": round(mean_score, 4),
                "cv_std": round(std_score, 4),
                "fit_time_ms": duration_ms,
                "status": "success",
                "error_message": None,
            })

            if mean_score > best_score:
                best_score = mean_score
                best_algo = algo_name
                best_pipeline = pipeline

        except Exception as e:
            comparison_results.append({
                "algorithm": algo_name,
                "cv_metric": scoring,
                "cv_mean": 0.0,
                "cv_std": 0.0,
                "fit_time_ms": 0,
                "status": "failed",
                "error_message": str(e),
            })

    if best_pipeline is None or best_algo is None:
        raise ValueError(f"Seluruh kandidat algoritma gagal dievaluasi cross-validation: {[r.get('error_message') for r in comparison_results]}")

    # Fit best model on entire X_train with tuning
    start_time = time.time()
    best_pipeline, best_params, tuned_cv_score = train_with_tuning(
        pipeline=best_pipeline,
        algorithm_name=best_algo,
        X_train=X_train,
        y_train=y_train,
        tuning_mode=tuning_mode,
        cv_folds=effective_cv_folds,
        scoring=scoring,
    )
    preds = best_pipeline.predict(X_test)
    duration_ms = int((time.time() - start_time) * 1000)

    feature_names = get_clean_feature_names(best_pipeline.named_steps["preprocessor"]) or list(X.columns)
    imp_names, imp_values = extract_feature_importances(best_pipeline, feature_names, X_test, y_test)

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
            "cv_best_score": round(best_score, 4),
            "cv_metric": scoring,
        }

        roc_auc = None
        if len(np.unique(y_test)) == 2:
            try:
                if hasattr(best_pipeline, "predict_proba"):
                    probas = best_pipeline.predict_proba(X_test)[:, 1]
                    roc_auc = round(float(roc_auc_score(y_test, probas)), 4)
                elif hasattr(best_pipeline, "decision_function"):
                    scores = best_pipeline.decision_function(X_test)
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
            "cv_best_score": round(best_score, 4),
            "cv_metric": scoring,
        }
        cm = None
        roc_auc = None

    if not task_id:
        task_id = uuid.uuid4().hex[:10]

    model_id = f"model_{task_id}"
    models_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "models"))
    os.makedirs(models_dir, exist_ok=True)
    model_path = os.path.join(models_dir, f"{model_id}.joblib")

    raw_model = best_pipeline.named_steps.get("model", best_pipeline)
    artifact = {
        "pipeline": best_pipeline,
        "model": best_pipeline,
        "raw_model": raw_model,
        "label_encoder": label_encoder,
        "feature_names": feature_names,
        "importances": imp_values,
        "target_column": target_column,
        "problem_type": problem_type,
        "algorithm": best_algo,
        "metrics": metrics,
        "model_comparison": comparison_results,
        "best_hyperparameters": best_params,
        "tuning_mode": tuning_mode,
    }
    joblib.dump(artifact, model_path)

    return {
        "success": True,
        "status": "success",
        "stdout": f"Perbandingan {len(candidates)} model selesai. Model terbaik: {best_algo} (CV {scoring}: {round(best_score, 4)}, Tuning: {tuning_mode}).",
        "stderr": "",
        "execution_time_ms": duration_ms,
        "model_id": model_id,
        "model_path": model_path,
        "metrics": metrics,
        "feature_names": imp_names if imp_names else feature_names,
        "importances": imp_values,
        "target_column": target_column,
        "problem_type": problem_type,
        "algorithm": best_algo,
        "best_algorithm": best_algo,
        "model_comparison": comparison_results,
        "best_hyperparameters": best_params,
        "tuning_mode": tuning_mode,
        "cm": cm,
        "confusion_matrix": cm,
        "roc_auc": roc_auc,
    }
