"""
core/profiling.py — Deep profiling module.

Single source of truth for DataFrame profiling, target detection, and problem type inference.
All callers (routers, kernel, session_manager) use this module instead of duplicating profiling logic.
"""

import pandas as pd
from typing import Optional


def suggest_target_columns(df: pd.DataFrame) -> list[str]:
    """Suggest likely target/label columns based on naming heuristics."""
    candidates = []
    target_keywords = ["target", "label", "class", "output", "y", "survived",
                       "price", "result", "outcome", "churn", "fraud"]
    cols_lower = {str(col).lower(): str(col) for col in df.columns}

    for keyword in target_keywords:
        for col_lower, col_orig in cols_lower.items():
            if keyword in col_lower and col_orig not in candidates:
                candidates.append(col_orig)

    if not candidates and len(df.columns) > 0:
        last_col = str(df.columns[-1])
        candidates.append(last_col)

    return candidates


def detect_problem_type(df: pd.DataFrame) -> Optional[str]:
    """Infer classification vs regression from target column cardinality."""
    target_candidates = suggest_target_columns(df)
    if not target_candidates:
        return None
    target_col = target_candidates[0]
    n_unique = len(df[target_col].unique())
    n_rows = len(df)
    if n_rows == 0:
        return None
    if n_unique <= 20 or (n_unique / n_rows) < 0.05:
        return "classification"
    return "regression"


def build_profile(df: pd.DataFrame) -> dict:
    """
    Build a full dataset profile dict from a DataFrame.

    This is the single canonical profiling function — all endpoints
    and kernel metadata calls should delegate here.
    """
    missing_dict = df.isnull().sum().to_dict()
    missing_values = {str(k): int(v) for k, v in missing_dict.items()}
    total = len(df)
    missing_ratio = {
        str(k): round(float(v) / total, 4) if total > 0 else 0.0
        for k, v in missing_dict.items()
    }
    uniques = df.nunique().to_dict()
    unique_counts = {str(k): int(v) for k, v in uniques.items()}

    return {
        "shape": [int(df.shape[0]), int(df.shape[1])],
        "columns": [str(c) for c in df.columns],
        "dtypes": {str(k): str(v) for k, v in df.dtypes.to_dict().items()},
        "missing_values": missing_values,
        "missing_ratio": missing_ratio,
        "numeric_cols": [str(c) for c in df.select_dtypes(include="number").columns],
        "categorical_cols": [str(c) for c in df.select_dtypes(include="object").columns],
        "unique_counts": unique_counts,
        "sample": df.head(100).fillna("").astype(str).to_dict(orient="records"),
        "problem_type": detect_problem_type(df),
        "target_candidates": suggest_target_columns(df),
    }


def profile_from_csv(csv_path: str) -> Optional[dict]:
    """
    Build profile from a CSV path. Returns None on error.
    Used by the executor fallback route (non-session execution).
    """
    try:
        from core.kernel import read_csv_robust
        df = read_csv_robust(csv_path)
        return build_profile(df)
    except Exception:
        return None
