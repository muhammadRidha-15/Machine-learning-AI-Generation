"""
core/profiling.py — Deep profiling module.

Single source of truth for DataFrame profiling, target detection, and problem type inference.
All callers (routers, kernel, session_manager) use this module instead of duplicating profiling logic.
"""

import json
import warnings
import pandas as pd
import numpy as np
from typing import Optional


_FULL_UNIQUE_MAX_ROWS = 50_000
_SAMPLED_PROFILE_MIN_ROWS = 1_000_000
_PROFILE_SAMPLE_SIZE = 50_000
_PROFILE_SAMPLE_SEED = 42

_RUNTIME_SUMMARY_MAX_BYTES = 64 * 1024
_RUNTIME_SUMMARY_MAX_COLUMNS = 80
_RUNTIME_SUMMARY_HEAD_ROWS = 5
_RUNTIME_SUMMARY_CELL_MAX_CHARS = 60


def read_csv_robust(csv_path: str) -> pd.DataFrame:
    """Read a CSV across supported encodings and common semicolon exports."""
    encodings = ["utf-8", "utf-8-sig", "latin-1", "cp1252"]
    dataframe: Optional[pd.DataFrame] = None
    last_error: Optional[Exception] = None

    for encoding in encodings:
        try:
            dataframe = pd.read_csv(csv_path, encoding=encoding)
            break
        except Exception as error:
            last_error = error

    if dataframe is None:
        raise last_error or ValueError(f"Gagal membaca file CSV: {csv_path}")

    if len(dataframe.columns) == 1 and ";" in str(dataframe.columns[0]):
        for encoding in encodings:
            try:
                return pd.read_csv(csv_path, encoding=encoding, sep=";")
            except Exception:
                continue

    return dataframe


def _safe_float(val, fallback: float = 0.0) -> float:
    """Convert value to float, replacing NaN, Inf, or unparseable values with fallback."""
    try:
        f = float(val)
        if np.isnan(f) or np.isinf(f):
            return fallback
        return f
    except (ValueError, TypeError, OverflowError):
        return fallback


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
    """Infer whether the target column looks like a classification label.

    Returns ``"classification"`` when the target has low cardinality, otherwise
    ``None``. Aplikasi hanya mendukung klasifikasi, jadi target kontinu tidak
    dipetakan ke jenis tugas lain.
    """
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
    return None


def build_profile(df: pd.DataFrame) -> dict:
    """
    Build a full dataset profile dict from a DataFrame.

    This is the single canonical profiling function — all endpoints
    and kernel metadata calls should delegate here.

    Cost rules for large datasets:
    - <= 50k rows: full row-wise statistics.
    - 50k..1M rows: full statistics, but uniqueness is skipped for text
      columns (object/category/string) because it costs O(rows) each.
    - > 1M rows: missing_ratio and unique_counts come from a fixed 50k
      sample; shape, columns, dtypes and sample stay from the full frame.
    """
    total = len(df)
    estimated = total > _SAMPLED_PROFILE_MIN_ROWS
    stats_df = (
        df.sample(n=_PROFILE_SAMPLE_SIZE, random_state=_PROFILE_SAMPLE_SEED)
        if estimated
        else df
    )
    stats_total = len(stats_df)

    missing_dict = stats_df.isnull().sum().to_dict()
    missing_values = {str(k): int(v) for k, v in missing_dict.items()}
    missing_ratio = {
        str(k): round(float(v) / stats_total, 4) if stats_total > 0 else 0.0
        for k, v in missing_dict.items()
    }

    if total <= _FULL_UNIQUE_MAX_ROWS or estimated:
        uniques = stats_df.nunique().to_dict()
    else:
        uniques = stats_df.select_dtypes(
            exclude=["object", "category", "string"]
        ).nunique().to_dict()
    unique_counts = {str(k): int(v) for k, v in uniques.items()}

    profile = {
        "shape": [int(df.shape[0]), int(df.shape[1])],
        "columns": [str(c) for c in df.columns],
        "dtypes": {str(k): str(v) for k, v in df.dtypes.to_dict().items()},
        "missing_values": missing_values,
        "missing_ratio": missing_ratio,
        "numeric_cols": [str(c) for c in df.select_dtypes(include="number").columns],
        "categorical_cols": [str(c) for c in df.select_dtypes(include="object").columns],
        "unique_counts": unique_counts,
        "sample": df.head(5).fillna("").astype(str).to_dict(orient="records"),
        "problem_type": detect_problem_type(df),
        "target_candidates": suggest_target_columns(df),
    }
    if estimated:
        profile["estimated"] = True
    return profile


def _runtime_summary_exceeds_limits(summary: dict) -> bool:
    if len(summary["columns"]) > _RUNTIME_SUMMARY_MAX_COLUMNS:
        return True
    payload = json.dumps(summary, ensure_ascii=False, allow_nan=False, default=str)
    return len(payload.encode("utf-8")) > _RUNTIME_SUMMARY_MAX_BYTES


def build_runtime_summary(profile: dict) -> dict:
    """
    Project a profile dict into the bounded runtime summary contract.

    Pure function: no DataFrame access and no extra kernel round-trip.
    Degradation order when limits are exceeded is fixed — drop n_unique,
    shrink head (5 -> 2 -> 1 -> 0), then truncate columns — so the JSON is
    never cut mid-structure.
    """
    all_columns = [str(c) for c in (profile.get("columns") or [])]
    shape = list(profile.get("shape") or [0, len(all_columns)])
    dtypes = {str(k): str(v) for k, v in (profile.get("dtypes") or {}).items()}
    missing_ratio = {
        str(k): float(v)
        for k, v in (profile.get("missing_ratio") or {}).items()
    }
    n_unique = {
        str(k): int(v) for k, v in (profile.get("unique_counts") or {}).items()
    }
    head = [
        {
            str(k): str(v)[:_RUNTIME_SUMMARY_CELL_MAX_CHARS]
            for k, v in row.items()
        }
        for row in (profile.get("sample") or [])[:_RUNTIME_SUMMARY_HEAD_ROWS]
    ]
    estimated = bool(profile.get("estimated", False))

    def project(columns: list[str], rows: list[dict], uniques: dict) -> dict:
        return {
            "shape": [int(shape[0]), int(shape[1])],
            "columns": list(columns),
            "dtypes": {c: dtypes[c] for c in columns if c in dtypes},
            "missing_ratio": {
                c: missing_ratio[c] for c in columns if c in missing_ratio
            },
            "n_unique": {c: uniques[c] for c in columns if c in uniques},
            "head": [
                {c: row[c] for c in columns if c in row} for row in rows
            ],
            "estimated": estimated,
        }

    summary = project(all_columns, head, n_unique)
    if not _runtime_summary_exceeds_limits(summary):
        return summary

    summary = project(all_columns, head, {})
    for head_rows in (2, 1, 0):
        if not _runtime_summary_exceeds_limits(summary):
            return summary
        summary = project(all_columns, head[:head_rows], {})

    for column_count in range(
        min(len(all_columns), _RUNTIME_SUMMARY_MAX_COLUMNS), -1, -1
    ):
        candidate = project(all_columns[:column_count], [], {})
        if not _runtime_summary_exceeds_limits(candidate):
            return candidate
    return project([], [], {})


def profile_from_csv(csv_path: str) -> Optional[dict]:
    """
    Build profile from a CSV path. Returns None on error.
    Used by the executor fallback route (non-session execution).
    """
    try:
        df = read_csv_robust(csv_path)
        return build_profile(df)
    except Exception:
        return None


def analyze_columns(df: pd.DataFrame, target_column: Optional[str] = None) -> list[dict]:
    """
    Statistical analysis engine for Column Advisor.
    
    Returns list of column analysis dicts with:
    - Type detection (id/datetime/numeric/categorical)
    - Statistical measures (mean, median, std, skewness, outliers)
    - Recommendations (imputer, scaler, encoder, outlier handling) with factual reasons
    
    Guards against zero-division, zero-variance, inf/NaN, empty datasets.
    """
    results = []
    total_rows = len(df)
    
    for col in df.columns:
        col_str = str(col)
        
        # Skip target column itself from analysis
        if target_column and col_str == target_column:
            continue
        
        col_data = df[col]
        null_count = int(col_data.isnull().sum())  # type: ignore
        missing_ratio = _safe_float(null_count / total_rows, 0.0) if total_rows > 0 else 0.0
        
        # Detect identifier columns
        col_lower = col_str.lower()
        is_identifier = ("id" in col_lower or "uuid" in col_lower)
        non_null_data = col_data.dropna()
        # Only auto-detect as ID if name contains id/uuid OR (numeric AND 100% unique)
        if not is_identifier and total_rows > 10 and len(non_null_data) > 0:
            if col_str != target_column and non_null_data.nunique() == len(non_null_data):
                # Only flag as ID if it's numeric type
                if pd.api.types.is_numeric_dtype(col_data):
                    is_identifier = True
        
        # Detect datetime
        is_datetime = pd.api.types.is_datetime64_any_dtype(col_data)
        if not is_datetime and col_data.dtype == object and len(non_null_data) > 0:
            try:
                with warnings.catch_warnings():
                    warnings.simplefilter("ignore", UserWarning)
                    pd.to_datetime(non_null_data.head(10), errors='raise')
                is_datetime = True
            except Exception:
                pass
        
        # Assign dtype
        if is_identifier:
            dtype = "id"
        elif is_datetime:
            dtype = "datetime"
        elif pd.api.types.is_numeric_dtype(col_data):
            dtype = "numeric"
        else:
            dtype = "categorical"
        
        analysis = {
            "column": col_str,
            "dtype": dtype,
            "null_count": null_count,
            "missing_ratio": round(missing_ratio, 4),
        }
        
        # Numeric analysis
        if dtype == "numeric":
            numeric_data = col_data.dropna()
            n = len(numeric_data)
            
            # Basic stats with fallback - convert to Python scalars immediately
            if n > 0:
                try:
                    analysis["mean"] = round(_safe_float(numeric_data.mean()), 4)
                    analysis["median"] = round(_safe_float(numeric_data.median()), 4)
                    analysis["std"] = round(_safe_float(numeric_data.std()), 4)
                    analysis["min"] = round(_safe_float(numeric_data.min()), 4)
                    analysis["max"] = round(_safe_float(numeric_data.max()), 4)
                    analysis["range"] = round(_safe_float(analysis["max"] - analysis["min"]), 4)
                except (ValueError, TypeError, OverflowError):
                    analysis["mean"] = 0.0
                    analysis["median"] = 0.0
                    analysis["std"] = 0.0
                    analysis["min"] = 0.0
                    analysis["max"] = 0.0
                    analysis["range"] = 0.0
            else:
                analysis["mean"] = 0.0
                analysis["median"] = 0.0
                analysis["std"] = 0.0
                analysis["min"] = 0.0
                analysis["max"] = 0.0
                analysis["range"] = 0.0
            
            # Skewness with guards
            skewness = 0.0
            if n >= 3:
                try:
                    skewness = _safe_float(numeric_data.skew(), 0.0)
                except Exception:
                    skewness = 0.0
            analysis["skewness"] = round(skewness, 4)
            
            # Outlier detection with IQR guard
            outlier_ratio = 0.0
            if n > 0:
                try:
                    Q1 = _safe_float(numeric_data.quantile(0.25), 0.0)
                    Q3 = _safe_float(numeric_data.quantile(0.75), 0.0)
                    IQR = Q3 - Q1
                    
                    if IQR > 0:
                        lower_bound = Q1 - 1.5 * IQR
                        upper_bound = Q3 + 1.5 * IQR
                        outliers = ((numeric_data < lower_bound) | (numeric_data > upper_bound)).sum()
                        outlier_ratio = _safe_float(outliers / n, 0.0)
                except Exception:
                    outlier_ratio = 0.0
            
            analysis["outlier_ratio"] = round(outlier_ratio, 4)
            
            # Distribution classification
            distribution = "normal"
            if abs(skewness) >= 1.0 or outlier_ratio >= 0.05:
                distribution = "skewed"
            analysis["distribution"] = distribution
            
            # Imputer recommendation
            recommended_imputer = None
            imputer_reason = None
            if missing_ratio == 0:
                recommended_imputer = None
                imputer_reason = "No missing values"
            elif missing_ratio <= 0.40:
                if distribution == "normal":
                    recommended_imputer = "mean"
                    imputer_reason = f"Normal distribution (skew={skewness:.2f}), missing={missing_ratio*100:.1f}%"
                else:
                    recommended_imputer = "median"
                    imputer_reason = f"Skewed distribution (skew={skewness:.2f}), robust to outliers"
            else:
                recommended_imputer = "drop_column_or_indicator"
                imputer_reason = f"High missing ratio ({missing_ratio*100:.1f}%), imputation unreliable"
            
            analysis["recommended_imputer"] = recommended_imputer
            analysis["imputer_reason"] = imputer_reason
            
            # Scaler recommendation
            min_val = analysis["min"]
            max_val = analysis["max"]
            
            if min_val >= 0 and max_val <= 1:
                recommended_scaler = "NoScalingNeeded"
                scaler_reason = "Values already in [0,1] range"
            elif distribution == "normal" and outlier_ratio < 0.05:
                recommended_scaler = "StandardScaler"
                scaler_reason = "Normal distribution, low outliers"
            else:
                recommended_scaler = "RobustScaler"
                scaler_reason = f"Skewed or has outliers ({outlier_ratio*100:.1f}%)"
            
            analysis["recommended_scaler"] = recommended_scaler
            analysis["scaler_reason"] = scaler_reason
            
            # Outlier removal recommendation
            needs_outlier_removal = outlier_ratio >= 0.05
            outlier_reason = f"{outlier_ratio*100:.1f}% outliers detected" if needs_outlier_removal else "Low outlier ratio"
            
            analysis["needs_outlier_removal"] = needs_outlier_removal
            analysis["outlier_reason"] = outlier_reason
        
        # Categorical analysis
        elif dtype == "categorical":
            cardinality = int(col_data.nunique(dropna=True))  # type: ignore
            analysis["cardinality"] = cardinality
            
            # Top values
            value_counts = col_data.value_counts().head(5)
            top_values = [{"value": str(k), "count": int(v)} for k, v in value_counts.items()]
            analysis["top_values"] = top_values
            
            has_high_cardinality = cardinality > 10
            analysis["has_high_cardinality"] = has_high_cardinality
            
            # Imputer recommendation
            if missing_ratio == 0:
                recommended_imputer = None
                imputer_reason = "No missing values"
            elif missing_ratio <= 0.40:
                recommended_imputer = "most_frequent"
                imputer_reason = f"Missing={missing_ratio*100:.1f}%, mode imputation suitable"
            else:
                recommended_imputer = "constant_Missing"
                imputer_reason = f"High missing ratio ({missing_ratio*100:.1f}%), explicit 'Missing' category"
            
            analysis["recommended_imputer"] = recommended_imputer
            analysis["imputer_reason"] = imputer_reason
            
            # Encoder recommendation
            if cardinality <= 10:
                recommended_encoder = "OneHotEncoder"
                encoder_reason = f"Low cardinality ({cardinality} categories), one-hot safe"
            else:
                if target_column:
                    recommended_encoder = "TargetEncoder"
                    encoder_reason = f"High cardinality ({cardinality}), target-based encoding prevents dimension explosion"
                else:
                    recommended_encoder = "FrequencyEncoder"
                    encoder_reason = f"High cardinality ({cardinality}), no target available, frequency encoding"
            
            analysis["recommended_encoder"] = recommended_encoder
            analysis["encoder_reason"] = encoder_reason
        
        results.append(analysis)
    
    return results
