"""Deterministic local data-labeling helpers (TICK-965).

Injected into the Jupyter kernel as ``__mlflow_*`` helpers. No LLM/network
access. Every labeling call prints one JSON report line prefixed with
``REPORT_MARKER`` and creates one inline class-distribution bar chart.
"""

from __future__ import annotations

import json
import math
import re
from typing import Any

import numpy as np
import pandas as pd
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    f1_score,
    precision_recall_fscore_support,
)

REPORT_MARKER = "__MLFLOW_DATA_LABELING_REPORT__"
WEAK_EVAL_MARKER = "__MLFLOW_WEAK_LABEL_EVAL__"
VALID_OPERATORS = (">=", ">", "<=", "<")
PREDICTION_PREFIXES = ("prediction_", "prediction_proba_")
TEXT_FEATURE_PREFIXES = ("tfidf_", "count_")
SOURCE_KINDS = ("numeric", "category", "text")
_EXCLUDED_FEATURES: list[str] = []


def reset_state() -> None:
    _EXCLUDED_FEATURES.clear()


def excluded_features() -> list[str]:
    return list(_EXCLUDED_FEATURES)


def _record_excluded(column: str, source_kind: str) -> None:
    if source_kind == "text" or not column:
        return
    if column not in _EXCLUDED_FEATURES:
        _EXCLUDED_FEATURES.append(column)


def _validate_operator(operator: Any) -> str:
    if not isinstance(operator, str) or operator.strip() not in VALID_OPERATORS:
        raise ValueError(
            f"Operator `{operator}` tidak valid. Gunakan salah satu dari: >=, >, <=, <"
        )
    return operator.strip()


def _validate_threshold(threshold: Any) -> float:
    if isinstance(threshold, bool) or not isinstance(threshold, (int, float, np.integer, np.floating)):
        raise ValueError(f"Threshold `{threshold}` harus berupa angka valid")
    value = float(threshold)
    if not math.isfinite(value):
        raise ValueError(f"Threshold `{threshold}` harus berupa angka valid")
    return value


def _validate_label(value: Any, name: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{name} harus berupa string tidak kosong")
    return value.strip()


def _examples(frame: pd.DataFrame, column: str, mask: pd.Series, limit: int = 5) -> list[dict[str, Any]]:
    rows = []
    for index, value in frame.loc[mask, column].head(limit).items():
        rows.append({
            "index": int(index) if isinstance(index, (int, np.integer)) else str(index),
            "value": "" if pd.isna(value) else str(value),
        })
    return rows


def _plot_distribution(labels: pd.Series, target: str) -> None:
    import matplotlib.pyplot as plt

    backend = plt.get_backend().lower()
    if not ("inline" in backend or "ipympl" in backend or "widget" in backend):
        # Direct module use (tests/CLI) has no notebook display; skip rendering.
        return
    counts = labels.value_counts()
    counts.plot(kind="bar")
    plt.title(f"Distribusi Kelas {target}")
    plt.xlabel("Kelas")
    plt.ylabel("Jumlah")
    plt.tight_layout()
    plt.show()
    plt.close()


def _emit_report(report: dict[str, Any]) -> None:
    print(report["target"] + " value_counts:")
    print(report["class_counts"])
    print(REPORT_MARKER + " " + json.dumps(report, default=str, ensure_ascii=False))


def _finish_labeling(
    df: pd.DataFrame,
    target: str,
    labels: pd.Series,
    drop_mask: pd.Series,
    report: dict[str, Any],
    *,
    human_labels: Any = None,
    label_source: str,
    exclude_from_leakage: list[str] | None = None,
) -> pd.DataFrame:
    labels = labels.astype("object")
    keep_mask = ~drop_mask.fillna(False)
    result = df.loc[keep_mask].copy()
    labels = labels.loc[keep_mask]
    if labels.isna().any() or (labels.astype(str).str.strip() == "").any():
        raise ValueError(f"Label pada '{target}' tidak boleh kosong; periksa aturan labeling")
    result[target] = labels.astype(str).str.strip().values
    if len(result) == 0:
        raise ValueError("Semua baris terbuang; tidak ada data berlabel")
    class_counts = result[target].value_counts()
    if len(class_counts) < 2:
        raise ValueError(
            "Label hanya memiliki 1 kelas; sesuaikan threshold/kata kunci sebelum split_data."
        )
    report["rows_total"] = int(len(df))
    report["rows_labeled"] = int(len(result))
    report["dropped_total"] = int(len(df) - len(result))
    report["class_counts"] = {str(k): int(v) for k, v in class_counts.items()}
    report["excluded_features"] = excluded_features()

    human_eval = None
    human_column = None
    if human_labels is not None:
        if isinstance(human_labels, str) and human_labels in result.columns:
            human_column = human_labels
            human_series = result[human_labels]
        elif isinstance(human_labels, pd.Series):
            human_series = human_labels.reindex(result.index)
        else:
            human_series = pd.Series(list(human_labels), index=result.index)
        human_eval = evaluate_weak_labels(
            result[target], human_series, label_source=label_source
        )
    report["human_eval"] = human_eval

    exclude = list(exclude_from_leakage or [])
    if human_column:
        exclude.append(human_column)
        _record_excluded(human_column, "category")
        report["excluded_features"] = excluded_features()
    report["leakage_candidates"] = leakage_candidates(result, target, exclude=exclude)

    _plot_distribution(result[target], target)
    _emit_report(report)
    return result


def _drop_source_column(df: pd.DataFrame, source_column: str, target: str, drop_source: bool) -> pd.DataFrame:
    if drop_source and source_column in df.columns and source_column != target:
        return df.drop(columns=[source_column])
    return df


def apply_threshold_labeling(
    df: pd.DataFrame,
    target: str,
    source_column: str,
    threshold: Any,
    operator: Any,
    label_true: str,
    label_false: str,
    *,
    drop_source: bool = True,
    fallback_label: str | None = None,
    weak_label: bool = False,
    rule_id: str | None = None,
    human_labels: Any = None,
    source_kind: str = "numeric",
) -> pd.DataFrame:
    if source_column not in df.columns:
        raise ValueError(f"Kolom sumber `{source_column}` tidak ada di dataset")
    operator = _validate_operator(operator)
    threshold = _validate_threshold(threshold)
    label_true = _validate_label(label_true, "label_true")
    label_false = _validate_label(label_false, "label_false")
    if label_true.casefold() == label_false.casefold():
        raise ValueError("label_true dan label_false harus berbeda")
    if not pd.api.types.is_numeric_dtype(df[source_column]):
        raise ValueError(f"Kolom sumber `{source_column}` harus numerik untuk threshold")
    if source_kind not in SOURCE_KINDS:
        raise ValueError(f"source_kind `{source_kind}` tidak valid; gunakan numeric, category, atau text")

    values = pd.to_numeric(df[source_column], errors="coerce")
    nan_mask = values.isna()
    valid = ~nan_mask
    if operator == ">=":
        true_mask = valid & (values >= threshold)
    elif operator == ">":
        true_mask = valid & (values > threshold)
    elif operator == "<=":
        true_mask = valid & (values <= threshold)
    else:
        true_mask = valid & (values < threshold)

    labels = pd.Series(pd.NA, index=df.index, dtype="object")
    labels.loc[true_mask] = label_true
    labels.loc[valid & ~true_mask] = label_false
    dropped_source_nan = int(nan_mask.sum())
    fallback_count = 0
    if fallback_label is not None:
        fallback_label = _validate_label(fallback_label, "fallback_label")
        labels.loc[nan_mask] = fallback_label
        fallback_count = dropped_source_nan
        drop_mask = pd.Series(False, index=df.index)
    else:
        drop_mask = nan_mask

    result = _drop_source_column(df, source_column, target, drop_source)
    if source_column != target:
        _record_excluded(source_column, source_kind)
    report = {
        "target": target,
        "method": "binary_threshold",
        "label_source": "rule",
        "label_weak": bool(weak_label),
        "rule_id": rule_id or f"threshold:{source_column} {operator} {threshold}",
        "rule_summary": f"{source_column} {operator} {threshold} -> {label_true}, else {label_false}",
        "source_column": source_column,
        "source_kind": source_kind,
        "operator": operator,
        "threshold": threshold,
        "dropped_source_nan": dropped_source_nan,
        "dropped_empty_text": 0,
        "dropped_unmatched": 0,
        "empty_text_count": 0,
        "unmatched_count": 0,
        "empty_examples": [],
        "unmatched_examples": [],
        "fallback_label": fallback_label,
        "fallback_count": fallback_count,
    }
    return _finish_labeling(
        result, target, labels, drop_mask, report,
        human_labels=human_labels, label_source="rule",
    )


def apply_mapping_labeling(
    df: pd.DataFrame,
    target: str,
    source_column: str,
    mapping: dict[str, str],
    *,
    fallback_label: str | None = None,
    label_source: str = "rule",
    weak_label: bool = False,
    drop_source: bool = True,
    rule_id: str | None = None,
    source_kind: str = "category",
    human_labels: Any = None,
) -> pd.DataFrame:
    if source_column not in df.columns:
        raise ValueError(f"Kolom sumber `{source_column}` tidak ada di dataset")
    if not isinstance(mapping, dict) or not mapping:
        raise ValueError("mapping harus berupa dict yang tidak kosong")
    if source_kind not in SOURCE_KINDS:
        raise ValueError(f"source_kind `{source_kind}` tidak valid; gunakan numeric, category, atau text")
    lookup = {}
    for key, value in mapping.items():
        lookup[str(key).strip().lower()] = _validate_label(value, "nilai mapping")

    raw = df[source_column]
    text = raw.astype("string").str.strip()
    empty_mask = raw.isna() | text.isna() | text.eq("")
    mapped = text.str.lower().map(lookup)
    unmatched_mask = (~empty_mask) & mapped.isna()
    empty_count = int(empty_mask.sum())
    unmatched_count = int(unmatched_mask.sum())

    labels = mapped.astype("object")
    if fallback_label is not None:
        fallback_label = _validate_label(fallback_label, "fallback_label")
        fallback_count = empty_count + unmatched_count
        labels.loc[empty_mask | unmatched_mask] = fallback_label
        drop_mask = pd.Series(False, index=df.index)
    else:
        fallback_count = 0
        drop_mask = empty_mask | unmatched_mask

    result = _drop_source_column(df, source_column, target, drop_source)
    if source_column != target:
        _record_excluded(source_column, source_kind)
    report = {
        "target": target,
        "method": "mapping",
        "label_source": label_source,
        "label_weak": bool(weak_label),
        "rule_id": rule_id or f"mapping:{source_column}",
        "rule_summary": f"mapping {source_column} dengan {len(lookup)} aturan",
        "source_column": source_column,
        "source_kind": source_kind,
        "operator": None,
        "threshold": None,
        "dropped_source_nan": 0,
        "dropped_empty_text": 0 if fallback_label is not None else empty_count,
        "dropped_unmatched": 0 if fallback_label is not None else unmatched_count,
        "empty_text_count": empty_count,
        "unmatched_count": unmatched_count,
        "empty_examples": _examples(df, source_column, empty_mask),
        "unmatched_examples": _examples(df, source_column, unmatched_mask),
        "fallback_label": fallback_label,
        "fallback_count": fallback_count,
    }
    return _finish_labeling(
        result, target, labels, drop_mask, report,
        human_labels=human_labels, label_source=label_source,
    )


def apply_keyword_labeling(
    df: pd.DataFrame,
    target: str,
    source_column: str,
    rules: Any,
    *,
    fallback_label: str | None = None,
    label_source: str = "keyword",
    weak_label: bool = True,
    rule_id: str | None = None,
    human_labels: Any = None,
) -> pd.DataFrame:
    if source_column not in df.columns:
        raise ValueError(f"Kolom sumber `{source_column}` tidak ada di dataset")
    if isinstance(rules, dict):
        rules = list(rules.items())
    if not rules:
        raise ValueError("rules harus berisi minimal satu pasangan label dan regex")
    compiled = []
    for item in rules:
        if not isinstance(item, (list, tuple)) or len(item) != 2:
            raise ValueError("Setiap aturan harus berupa pasangan (label, regex)")
        label = _validate_label(item[0], "label aturan")
        pattern = _validate_label(item[1], "regex aturan")
        try:
            compiled.append((label, re.compile(pattern, flags=re.IGNORECASE)))
        except re.error as error:
            raise ValueError(f"Regex `{pattern}` tidak valid: {error}") from error

    raw = df[source_column]
    text = raw.astype("string").fillna("").str.strip()
    empty_mask = raw.isna() | text.eq("")
    labels = pd.Series(pd.NA, index=df.index, dtype="object")
    assigned = pd.Series(False, index=df.index)
    for label, pattern in compiled:
        matched = (~assigned) & text.map(lambda value, regex=pattern: bool(regex.search(str(value))))
        labels.loc[matched] = label
        assigned = assigned | matched
    unmatched_mask = (~empty_mask) & (~assigned)
    empty_count = int(empty_mask.sum())
    unmatched_count = int(unmatched_mask.sum())

    if fallback_label is not None:
        fallback_label = _validate_label(fallback_label, "fallback_label")
        fallback_count = empty_count + unmatched_count
        labels.loc[empty_mask | unmatched_mask] = fallback_label
        drop_mask = pd.Series(False, index=df.index)
    else:
        fallback_count = 0
        drop_mask = empty_mask | unmatched_mask

    report = {
        "target": target,
        "method": "keyword_rules",
        "label_source": label_source,
        "label_weak": bool(weak_label),
        "rule_id": rule_id or f"keyword:{source_column}",
        "rule_summary": "; ".join(f"{label}=/{pattern.pattern}/" for label, pattern in compiled),
        "source_column": source_column,
        "source_kind": "text",
        "operator": None,
        "threshold": None,
        "dropped_source_nan": 0,
        "dropped_empty_text": 0 if fallback_label is not None else empty_count,
        "dropped_unmatched": 0 if fallback_label is not None else unmatched_count,
        "empty_text_count": empty_count,
        "unmatched_count": unmatched_count,
        "empty_examples": _examples(df, source_column, empty_mask),
        "unmatched_examples": _examples(df, source_column, unmatched_mask),
        "fallback_label": fallback_label,
        "fallback_count": fallback_count,
    }
    return _finish_labeling(
        df, target, labels, drop_mask, report,
        human_labels=human_labels, label_source=label_source,
    )


def _lexicon_score(text: str, positive: set[str], negative: set[str], negations: set[str]) -> int:
    score = 0
    negate = False
    for word in re.findall(r"[^\W_]+", text.lower()):
        if word in negations:
            negate = True
            continue
        polarity = 1 if word in positive else -1 if word in negative else 0
        score += -polarity if negate else polarity
        negate = False
    return score


def apply_lexicon_labeling(
    df: pd.DataFrame,
    target: str,
    source_column: str,
    positive: Any,
    negative: Any,
    *,
    negations: Any = None,
    positive_label: str = "positif",
    negative_label: str = "negatif",
    neutral_label: str | None = None,
    fallback_label: str | None = None,
    label_source: str = "lexicon",
    weak_label: bool = True,
    rule_id: str | None = None,
    human_labels: Any = None,
) -> pd.DataFrame:
    if source_column not in df.columns:
        raise ValueError(f"Kolom sumber `{source_column}` tidak ada di dataset")
    positive_words = {str(word).strip().lower() for word in positive if str(word).strip()}
    negative_words = {str(word).strip().lower() for word in negative if str(word).strip()}
    if not positive_words or not negative_words:
        raise ValueError("Kamus positif dan negatif harus tidak kosong")
    negation_words = {
        str(word).strip().lower() for word in (negations or [])
    } if negations else {"tidak", "bukan", "kurang", "jangan", "belum"}
    positive_label = _validate_label(positive_label, "positive_label")
    negative_label = _validate_label(negative_label, "negative_label")
    if neutral_label is not None:
        neutral_label = _validate_label(neutral_label, "neutral_label")

    raw = df[source_column]
    text = raw.astype("string").fillna("").str.strip()
    empty_mask = raw.isna() | text.eq("")
    labels = pd.Series(pd.NA, index=df.index, dtype="object")
    for index, value in text.items():
        if not value:
            continue
        score = _lexicon_score(str(value), positive_words, negative_words, negation_words)
        if score > 0:
            labels.loc[index] = positive_label
        elif score < 0:
            labels.loc[index] = negative_label
        elif neutral_label is not None:
            labels.loc[index] = neutral_label
    unmatched_mask = (~empty_mask) & labels.isna()
    empty_count = int(empty_mask.sum())
    unmatched_count = int(unmatched_mask.sum())

    if fallback_label is not None:
        fallback_label = _validate_label(fallback_label, "fallback_label")
        fallback_count = empty_count + unmatched_count
        labels.loc[empty_mask | unmatched_mask] = fallback_label
        drop_mask = pd.Series(False, index=df.index)
    else:
        fallback_count = 0
        drop_mask = empty_mask | unmatched_mask

    report = {
        "target": target,
        "method": "lexicon_sentiment",
        "label_source": label_source,
        "label_weak": bool(weak_label),
        "rule_id": rule_id or f"lexicon:{source_column}",
        "rule_summary": (
            f"lexicon {len(positive_words)} positif / {len(negative_words)} negatif, "
            f"negasi={len(negation_words)}, neutral_label={neutral_label}"
        ),
        "source_column": source_column,
        "source_kind": "text",
        "operator": None,
        "threshold": None,
        "dropped_source_nan": 0,
        "dropped_empty_text": 0 if fallback_label is not None else empty_count,
        "dropped_unmatched": 0 if fallback_label is not None else unmatched_count,
        "empty_text_count": empty_count,
        "unmatched_count": unmatched_count,
        "empty_examples": _examples(df, source_column, empty_mask),
        "unmatched_examples": _examples(df, source_column, unmatched_mask),
        "fallback_label": fallback_label,
        "fallback_count": fallback_count,
    }
    return _finish_labeling(
        df, target, labels, drop_mask, report,
        human_labels=human_labels, label_source=label_source,
    )


def apply_existing_labels(
    df: pd.DataFrame,
    target: str,
    *,
    human_labels: Any = None,
) -> pd.DataFrame:
    if target not in df.columns:
        raise ValueError(f"Kolom target `{target}` tidak ada di dataset")
    labels = df[target].astype("object")
    empty_mask = labels.isna() | (labels.astype(str).str.strip() == "")
    dropped = int(empty_mask.sum())
    keep_mask = ~empty_mask
    result = df.loc[keep_mask].copy()
    if len(result) == 0:
        raise ValueError("Semua baris terbuang; tidak ada data berlabel")
    result[target] = labels.loc[keep_mask].astype(str).str.strip().values
    class_counts = result[target].value_counts()
    if len(class_counts) < 2:
        raise ValueError("Label hanya memiliki 1 kelas; data berlabel butuh minimal 2 kelas.")
    report = {
        "target": target,
        "method": "existing",
        "mode": "keep_existing",
        "label_source": "existing",
        "label_weak": False,
        "rule_id": f"existing:{target}",
        "rule_summary": "label yang sudah ada dipertahankan tanpa relabel",
        "source_column": None,
        "source_kind": None,
        "operator": None,
        "threshold": None,
        "rows_total": int(len(df)),
        "rows_labeled": int(len(result)),
        "dropped_source_nan": 0,
        "dropped_empty_text": 0,
        "dropped_unmatched": 0,
        "dropped_target_empty": dropped,
        "dropped_total": dropped,
        "empty_text_count": 0,
        "unmatched_count": 0,
        "empty_examples": [],
        "unmatched_examples": [],
        "fallback_label": None,
        "fallback_count": 0,
        "class_counts": {str(k): int(v) for k, v in class_counts.items()},
        "excluded_features": excluded_features(),
    }
    exclude = []
    if isinstance(human_labels, str) and human_labels in result.columns:
        exclude.append(human_labels)
        _record_excluded(human_labels, "category")
        report["excluded_features"] = excluded_features()
    report["human_eval"] = None
    report["leakage_candidates"] = leakage_candidates(result, target, exclude=exclude)
    _plot_distribution(result[target], target)
    _emit_report(report)
    return result


def evaluate_weak_labels(
    weak_labels: pd.Series,
    human_labels: pd.Series,
    *,
    label_source: str | None = None,
    mismatch_limit: int = 5,
) -> dict[str, Any]:
    weak = pd.Series(weak_labels).reset_index(drop=True).astype("string").str.strip()
    human = pd.Series(human_labels).reset_index(drop=True).astype("string").str.strip()
    valid = weak.notna() & human.notna() & weak.ne("") & human.ne("")
    weak = weak[valid].astype(str)
    human = human[valid].astype(str)
    if len(weak) == 0:
        raise ValueError("Tidak ada sampel berlabel manusia yang bisa dibandingkan")
    classes = sorted(set(weak.unique()) | set(human.unique()))
    accuracy = float(accuracy_score(human, weak))
    macro_f1 = float(f1_score(human, weak, labels=classes, average="macro", zero_division=0))
    precision, recall, f1, support = precision_recall_fscore_support(
        human, weak, labels=classes, zero_division=0
    )
    matrix = confusion_matrix(human, weak, labels=classes)
    mismatches = []
    mismatch_mask = weak.ne(human)
    for index in weak.index[mismatch_mask][:mismatch_limit]:
        mismatches.append({
            "index": int(index) if isinstance(index, (int, np.integer)) else str(index),
            "weak_label": weak.loc[index],
            "human_label": human.loc[index],
        })
    report = {
        "label_weak": True,
        "label_source": label_source,
        "samples": int(len(weak)),
        "accuracy": round(accuracy, 4),
        "macro_f1": round(macro_f1, 4),
        "per_class": {
            str(label): {
                "precision": round(float(precision[i]), 4),
                "recall": round(float(recall[i]), 4),
                "f1": round(float(f1[i]), 4),
                "support": int(support[i]),
            }
            for i, label in enumerate(classes)
        },
        "confusion_matrix": {
            "labels": [str(label) for label in classes],
            "matrix": matrix.tolist(),
        },
        "mismatch_count": int(mismatch_mask.sum()),
        "mismatches": mismatches,
    }
    print(WEAK_EVAL_MARKER + " " + json.dumps(report, default=str, ensure_ascii=False))
    return report


def _is_excluded_feature(column: str, exclude: set[str], target: str | None) -> bool:
    if column == target or column in exclude or column in _EXCLUDED_FEATURES:
        return True
    if column == "split_set":
        return True
    return column.startswith(PREDICTION_PREFIXES + TEXT_FEATURE_PREFIXES)


def leakage_candidates(
    df: pd.DataFrame,
    target: str,
    *,
    exclude: list[str] | None = None,
    numeric_threshold: float = 0.45,
    categorical_threshold: float = 0.3,
) -> list[dict[str, Any]]:
    if target not in df.columns or df.empty:
        return []
    rows = df
    if "split_set" in df.columns and (df["split_set"] == "train").any():
        rows = df.loc[df["split_set"] == "train"]
    rows = rows.loc[rows[target].notna()]
    if len(rows) < 3 or rows[target].nunique() < 2:
        return []
    y_raw = rows[target]
    if pd.api.types.is_numeric_dtype(y_raw) and y_raw.nunique() > 10:
        y_values = y_raw.astype(float)
    else:
        codes, _ = pd.factorize(y_raw, sort=True)
        y_values = pd.Series(codes.astype(float), index=y_raw.index)
    if float(y_values.std(ddof=0)) == 0:
        return []
    overall_mean = float(y_values.mean())
    excluded = set(exclude or [])
    candidates = []
    for column in rows.columns:
        if _is_excluded_feature(column, excluded, target):
            continue
        series = rows[column]
        if pd.api.types.is_numeric_dtype(series) and not pd.api.types.is_bool_dtype(series):
            values = pd.to_numeric(series, errors="coerce")
            valid = values.notna() & y_values.notna()
            if int(valid.sum()) < 3 or float(values[valid].std(ddof=0)) == 0:
                continue
            corr = float(np.corrcoef(values[valid].astype(float), y_values[valid].astype(float))[0, 1])
            if math.isfinite(corr) and abs(corr) > numeric_threshold:
                candidates.append({
                    "column": column,
                    "kind": "numeric",
                    "score": round(abs(corr), 4),
                    "threshold": numeric_threshold,
                })
        elif (
            pd.api.types.is_bool_dtype(series)
            or pd.api.types.is_object_dtype(series)
            or isinstance(series.dtype, pd.CategoricalDtype)
            or pd.api.types.is_string_dtype(series)
        ):
            unique_count = int(series.nunique(dropna=True))
            if unique_count < 2 or unique_count > 50:
                continue
            if len(rows) > 0 and unique_count / len(rows) > 0.2:
                continue
            rates = y_values.groupby(series).mean()
            if rates.empty:
                continue
            diff = float((rates - overall_mean).abs().max())
            if math.isfinite(diff) and diff > categorical_threshold:
                candidates.append({
                    "column": column,
                    "kind": "categorical",
                    "score": round(diff, 4),
                    "threshold": categorical_threshold,
                })
    candidates.sort(key=lambda item: item["score"], reverse=True)
    return candidates


def enforce_feature_exclusions(df: pd.DataFrame, target: str | None = None) -> pd.DataFrame:
    drop = [
        column for column in df.columns
        if column != target
        and (column.startswith(PREDICTION_PREFIXES) or column in _EXCLUDED_FEATURES)
    ]
    if not drop:
        return df
    return df.drop(columns=drop)
