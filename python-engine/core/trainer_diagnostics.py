from typing import Dict, Any, Optional, List, Tuple, cast
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.pipeline import Pipeline
from sklearn.inspection import permutation_importance
from sklearn.metrics import (
    accuracy_score, precision_score, recall_score, f1_score,
    confusion_matrix, roc_auc_score, r2_score, mean_absolute_error,
    mean_squared_error, silhouette_score, davies_bouldin_score
)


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
        importances = coefs if coefs.ndim == 1 else (coefs[0] if coefs.shape[0] == 1 else np.mean(np.abs(coefs), axis=0))

    if importances is None or len(importances) != len(feature_names):
        try:
            perm_res: Any = permutation_importance(pipeline, X_test, y_test, n_repeats=5, random_state=42, n_jobs=-1)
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


def generate_quality_warnings(
    problem_type: str,
    X: pd.DataFrame,
    y: np.ndarray,
    y_test: np.ndarray,
    metrics: Dict[str, Any],
    cv_score: Optional[float] = None,
) -> List[Dict[str, str]]:
    warnings = []
    norm_prob = (problem_type or "").lower()
    is_classif = "classif" in norm_prob

    if cv_score is not None:
        test_score = metrics.get("accuracy" if is_classif else "r2")
        if test_score is not None and (cv_score - test_score) > 0.15:
            warnings.append({
                "type": "overfitting",
                "severity": "warning",
                "title": "Potensi Overfitting Terdeteksi",
                "message": f"Skor validasi latih ({cv_score:.2f}) jauh lebih tinggi dibanding skor data uji ({test_score:.2f}). Model kemungkinan menghafal data latih.",
            })

    if not is_classif and len(y_test) > 0:
        y_range = float(np.max(y_test) - np.min(y_test))
        mae, r2 = metrics.get("mae"), metrics.get("r2")
        if r2 is not None and r2 < 0.30:
            warnings.append({
                "type": "low_r2",
                "severity": "warning",
                "title": "Kemampuan Prediksi Terbatas (R² Rendah)",
                "message": f"Model hanya menjelaskan {r2*100:.1f}% variasi target (R² = {r2:.2f}). Pertimbangkan rekayasa fitur (feature engineering) atau model non-linier.",
            })
        if mae is not None and y_range > 0 and (mae / y_range) > 0.25:
            warnings.append({
                "type": "high_error",
                "severity": "info",
                "title": "Tingkat Kesalahan Rata-rata Cukup Besar",
                "message": f"Rata-rata kesalahan prediksi (MAE: {mae:.2f}) mencapai {(mae/y_range)*100:.1f}% dari rentang data target ({y_range:.2f}).",
            })

    if is_classif and len(y_test) > 0:
        _, counts = np.unique(y_test, return_counts=True)
        if len(counts) > 1:
            min_ratio = float(np.min(counts) / np.sum(counts))
            if min_ratio < 0.15:
                warnings.append({
                    "type": "class_imbalance",
                    "severity": "warning",
                    "title": "Distribusi Kelas Tidak Seimbang",
                    "message": f"Proporsi kelas minoritas hanya {min_ratio*100:.1f}%. Perhatikan metrik F1-Score dan Recall, karena Akurasi dapat memberikan kesimpulan yang bias.",
                })

    try:
        numeric_cols = [c for c in X.columns if pd.api.types.is_numeric_dtype(X[c])]
        for col in numeric_cols:
            valid = X[col].dropna()
            if len(valid) < 2 or valid.std() == 0:
                continue
            corr = np.corrcoef(valid, y[:len(valid)])[0, 1]
            if not np.isnan(corr) and np.abs(corr) > 0.98:
                warnings.append({
                    "type": "leakage_risk",
                    "severity": "warning",
                    "title": "Risiko Data Leakage pada Fitur",
                    "message": f"Fitur '{col}' memiliki korelasi sangat tinggi ({corr:.4f}) dengan target. Pastikan kolom ini bukan merupakan turunan langsung dari target.",
                })
    except Exception:
        pass

    return warnings


def compute_evaluation_metrics(
    pipeline: Pipeline,
    X_test: pd.DataFrame,
    y_test: np.ndarray,
    preds: np.ndarray,
    is_classification: bool,
    cv_score: Optional[float] = None,
    cv_metric: Optional[str] = None,
) -> Tuple[Dict[str, Any], Optional[List[List[int]]], Optional[float]]:
    if is_classification:
        acc = float(accuracy_score(y_test, preds))
        prec = float(precision_score(y_test, preds, average="weighted", zero_division=cast(Any, 0)))
        rec = float(recall_score(y_test, preds, average="weighted", zero_division=cast(Any, 0)))
        f1 = float(f1_score(y_test, preds, average="weighted", zero_division=cast(Any, 0)))
        cm = confusion_matrix(y_test, preds).tolist()
        metrics = {
            "accuracy": round(acc, 4), "precision": round(prec, 4), "recall": round(rec, 4), "f1": round(f1, 4),
            "cv_best_score": round(cv_score, 4) if cv_score is not None else None,
            "cv_metric": cv_metric if cv_score is not None else None,
        }
        roc_auc = None
        if len(np.unique(y_test)) == 2:
            try:
                if hasattr(pipeline, "predict_proba"):
                    roc_auc = round(float(roc_auc_score(y_test, pipeline.predict_proba(X_test)[:, 1])), 4)
                elif hasattr(pipeline, "decision_function"):
                    roc_auc = round(float(roc_auc_score(y_test, pipeline.decision_function(X_test))), 4)
            except Exception:
                roc_auc = None
        return metrics, cm, roc_auc
    else:
        r2 = float(r2_score(y_test, preds))
        mae = float(mean_absolute_error(y_test, preds))
        mse = float(mean_squared_error(y_test, preds))
        metrics = {
            "r2": round(r2, 4), "mae": round(mae, 4), "mse": round(mse, 4), "rmse": round(float(np.sqrt(mse)), 4),
            "cv_best_score": round(cv_score, 4) if cv_score is not None else None,
            "cv_metric": cv_metric if cv_score is not None else None,
        }
        return metrics, None, None


def compute_unsupervised_metrics(model: Any, X_scaled: np.ndarray, preds: np.ndarray, norm_prob: str, algorithm: str) -> Dict[str, Any]:
    metrics: Dict[str, Any] = {"samples": int(len(X_scaled)), "n_features": int(X_scaled.shape[1])}
    if norm_prob in ("anomaly_detection", "anomaly") or "isolation" in algorithm.lower():
        n_anomalies = int(np.sum(preds == -1))
        metrics["n_anomalies"] = n_anomalies
        metrics["anomaly_ratio"] = round(n_anomalies / len(preds), 4)
        if hasattr(model, "score_samples"):
            try:
                metrics["anomaly_score_mean"] = round(float(np.mean(model.score_samples(X_scaled))), 4)
            except Exception:
                pass
    else:
        unique_labels = np.unique(preds)
        valid_labels = unique_labels[unique_labels != -1] if -1 in unique_labels else unique_labels
        n_clusters = len(valid_labels)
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
    return metrics
