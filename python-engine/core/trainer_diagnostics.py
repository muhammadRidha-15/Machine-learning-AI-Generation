from typing import Dict, Any, Optional, List, Tuple, cast
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.pipeline import Pipeline
from sklearn.inspection import permutation_importance
from sklearn.metrics import (
    accuracy_score, precision_score, recall_score, f1_score,
    confusion_matrix, roc_auc_score,
)

from core import task_types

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


MAX_TEXT_FEATURE_WARNING = 5000

def count_text_features(pipeline: Pipeline) -> int:
    """Total vocabulary size produced by fitted text vectorizers."""
    preprocessor = pipeline.named_steps.get("preprocessor")
    total = 0
    for _, transformer, _ in getattr(preprocessor, "transformers_", []) or []:
        total += len(getattr(transformer, "vocabulary_", {}) or {})
    return total


def generate_quality_warnings(
    X: pd.DataFrame,
    y: np.ndarray,
    y_test: np.ndarray,
    metrics: Dict[str, Any],
    cv_score: Optional[float] = None,
    text_cols: Optional[List[str]] = None,
    text_feature_count: Optional[int] = None,
    max_text_features: int = MAX_TEXT_FEATURE_WARNING,
) -> List[Dict[str, str]]:
    warnings = []

    if cv_score is not None:
        test_score = metrics.get("accuracy")
        if test_score is not None and (cv_score - test_score) > 0.15:
            warnings.append({
                "type": "overfitting",
                "severity": "warning",
                "title": "Potensi Overfitting Terdeteksi",
                "message": f"Skor validasi latih ({cv_score:.2f}) jauh lebih tinggi dibanding skor data uji ({test_score:.2f}). Model kemungkinan menghafal data latih.",
            })

    if len(y_test) > 0:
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
        small_labels = [label for label, count in zip(*np.unique(y_test, return_counts=True)) if count < 2]
        if small_labels:
            labels = ", ".join(str(label) for label in small_labels[:5])
            warnings.append({
                "type": "small_class",
                "severity": "warning",
                "title": "Kelas dengan Sampel Uji Terlalu Sedikit",
                "message": f"Kelas {labels} memiliki kurang dari 2 sampel uji. Precision/Recall/F1 per kelas tidak stabil; F1 weighted tetap dilaporkan apa adanya.",
            })

    for col in text_cols or []:
        if col not in X.columns:
            continue
        series = X[col].astype("string")
        empty = series.isna() | series.str.strip().eq("").fillna(True)
        ratio = float(empty.mean()) if len(series) else 0.0
        if ratio > 0:
            warnings.append({
                "type": "empty_text",
                "severity": "warning",
                "title": "Teks Kosong Terdeteksi",
                "message": f"Kolom teks '{col}' memiliki {ratio*100:.1f}% nilai kosong. Nilai kosong diisi string kosong sebelum vektorisasi agar TF-IDF tidak gagal.",
            })

    if text_feature_count is not None and text_feature_count > max_text_features:
        warnings.append({
            "type": "text_feature_limit",
            "severity": "warning",
            "title": "Jumlah Fitur Teks Melewati Batas",
            "message": f"Vektorisasi menghasilkan {text_feature_count} fitur teks (> {max_text_features}). Turunkan max_features atau kurangi jumlah kolom teks.",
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
    cv_score: Optional[float] = None,
    cv_metric: Optional[str] = None,
) -> Tuple[Dict[str, Any], Optional[List[List[int]]], Optional[float]]:
    acc = float(accuracy_score(y_test, preds))
    prec = float(precision_score(y_test, preds, average="weighted", zero_division=cast(Any, 0)))
    rec = float(recall_score(y_test, preds, average="weighted", zero_division=cast(Any, 0)))
    f1 = float(f1_score(y_test, preds, average="weighted", zero_division=cast(Any, 0)))
    cm = confusion_matrix(y_test, preds).tolist()
    metrics = {
        # `f1` dipertahankan untuk UI lama; quality gate membaca `f1_weighted`.
        "accuracy": round(acc, 4), "precision": round(prec, 4), "recall": round(rec, 4),
        "f1": round(f1, 4), "f1_weighted": round(f1, 4),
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
