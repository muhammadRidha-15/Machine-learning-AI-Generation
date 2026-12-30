from typing import Dict, Any, Optional, List, Tuple, cast
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.pipeline import Pipeline
from sklearn.inspection import permutation_importance
from sklearn.dummy import DummyClassifier
from sklearn.metrics import (
    accuracy_score, precision_score, recall_score, f1_score,
    average_precision_score, confusion_matrix, roc_auc_score,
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
            total = float(np.sum(counts))
            min_ratio = float(np.min(counts) / total)
            majority_ratio = float(np.max(counts) / total)
            if min_ratio < 0.15 or majority_ratio >= 0.9:
                warnings.append({
                    "type": "class_imbalance",
                    "severity": "warning",
                    "title": "Distribusi Kelas Tidak Seimbang",
                    "message": f"Proporsi kelas mayoritas {majority_ratio*100:.1f}% (minoritas {min_ratio*100:.1f}%). Gunakan F1-Macro dan metrik per kelas, karena Akurasi dapat memberikan kesimpulan yang bias.",
                })
        small_labels = [label for label, count in zip(*np.unique(y_test, return_counts=True)) if count < 2]
        if small_labels:
            labels = ", ".join(str(label) for label in small_labels[:5])
            warnings.append({
                "type": "small_class",
                "severity": "warning",
                "title": "Kelas dengan Sampel Uji Terlalu Sedikit",
                "message": f"Kelas {labels} memiliki kurang dari 2 sampel uji. Precision/Recall/F1 per kelas tidak stabil; F1-Macro dan F1 weighted tetap dilaporkan apa adanya.",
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


def compute_dummy_majority_baseline(
    y_train: np.ndarray,
    y_test: np.ndarray,
) -> Dict[str, Any]:
    """Macro F1 `DummyClassifier(strategy="most_frequent")` fit on train, scored on test."""
    y_train_arr = np.asarray(y_train)
    y_test_arr = np.asarray(y_test)
    dummy = DummyClassifier(strategy="most_frequent")
    # DummyClassifier ignores X for most_frequent; placeholder shape matches y_train.
    dummy.fit(np.zeros((len(y_train_arr), 1)), y_train_arr)
    predictions = dummy.predict(np.zeros((len(y_test_arr), 1)))
    score = round(
        float(f1_score(y_test_arr, predictions, average="macro", zero_division=cast(Any, 0))),
        4,
    )
    return {
        "baseline_score": score,
        "dummy_f1_macro": score,
        "baseline_metric": "f1_macro",
        "baseline_strategy": "dummy_most_frequent",
    }


def compute_evaluation_metrics(
    pipeline: Pipeline,
    X_test: pd.DataFrame,
    y_test: np.ndarray,
    preds: np.ndarray,
    cv_score: Optional[float] = None,
    cv_metric: Optional[str] = None,
) -> Tuple[Dict[str, Any], Optional[List[List[int]]], Optional[float]]:
    y_true = np.asarray(y_test)
    y_pred = np.asarray(preds)
    labels = np.unique(np.concatenate([y_true, y_pred]))
    acc = float(accuracy_score(y_true, y_pred))
    prec_macro = float(precision_score(y_true, y_pred, labels=labels, average="macro", zero_division=cast(Any, 0)))
    rec_macro = float(recall_score(y_true, y_pred, labels=labels, average="macro", zero_division=cast(Any, 0)))
    f1_macro = float(f1_score(y_true, y_pred, labels=labels, average="macro", zero_division=cast(Any, 0)))
    prec = float(precision_score(y_true, y_pred, average="weighted", zero_division=cast(Any, 0)))
    rec = float(recall_score(y_true, y_pred, average="weighted", zero_division=cast(Any, 0)))
    f1 = float(f1_score(y_true, y_pred, average="weighted", zero_division=cast(Any, 0)))

    precision_per_class = {
        str(label): round(float(value), 4)
        for label, value in zip(
            labels,
            precision_score(y_true, y_pred, labels=labels, average=None, zero_division=cast(Any, 0)),
        )
    }
    recall_per_class = {
        str(label): round(float(value), 4)
        for label, value in zip(
            labels,
            recall_score(y_true, y_pred, labels=labels, average=None, zero_division=cast(Any, 0)),
        )
    }
    f1_per_class = {
        str(label): round(float(value), 4)
        for label, value in zip(
            labels,
            f1_score(y_true, y_pred, labels=labels, average=None, zero_division=cast(Any, 0)),
        )
    }

    cm = confusion_matrix(y_true, y_pred).tolist()

    pr_auc: Any = None
    roc_auc = None
    proba = None
    try:
        if hasattr(pipeline, "predict_proba"):
            proba = pipeline.predict_proba(X_test)
    except Exception:
        proba = None

    if proba is not None:
        model_classes = list(getattr(pipeline, "classes_", labels))
        if len(model_classes) == 2:
            try:
                pos = model_classes[1]
                pr_auc = round(float(average_precision_score((y_true == pos).astype(int), proba[:, 1])), 4)
                roc_auc = round(float(roc_auc_score((y_true == pos).astype(int), proba[:, 1])), 4)
            except Exception:
                pr_auc = None
        elif len(model_classes) > 2:
            try:
                per_class_scores: Dict[str, float] = {}
                raw_scores: List[float] = []
                supports: List[float] = []
                for idx, cls in enumerate(model_classes):
                    indicator = (y_true == cls).astype(int)
                    score = float(average_precision_score(indicator, proba[:, idx]))
                    per_class_scores[str(cls)] = round(score, 4)
                    raw_scores.append(score)
                    supports.append(float(np.sum(indicator)))
                per_class_scores["macro"] = round(float(np.mean(raw_scores)), 4)
                per_class_scores["weighted"] = round(float(np.average(raw_scores, weights=supports)), 4)
                pr_auc = per_class_scores
            except Exception:
                pr_auc = None

    if roc_auc is None and len(np.unique(y_true)) == 2:
        try:
            if hasattr(pipeline, "decision_function"):
                roc_auc = round(float(roc_auc_score(y_true, pipeline.decision_function(X_test))), 4)
        except Exception:
            roc_auc = None

    metrics = {
        # Kunci utama (`TICK-966`): macro F1 + metrik per kelas + PR-AUC.
        "f1_macro": round(f1_macro, 4),
        "precision_macro": round(prec_macro, 4),
        "recall_macro": round(rec_macro, 4),
        "precision_per_class": precision_per_class,
        "recall_per_class": recall_per_class,
        "f1_per_class": f1_per_class,
        "pr_auc": pr_auc,
        # Kunci lama dipertahankan secara aditif untuk UI/kompatibilitas.
        "accuracy": round(acc, 4), "precision": round(prec, 4), "recall": round(rec, 4),
        "f1": round(f1, 4), "f1_weighted": round(f1, 4),
        "confusion_matrix": cm,
        "cv_best_score": round(cv_score, 4) if cv_score is not None else None,
        "cv_metric": cv_metric if cv_score is not None else None,
    }
    return metrics, cm, roc_auc
