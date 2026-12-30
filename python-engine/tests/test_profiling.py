"""
Tests for core/profiling.py — the deep profiling module.

Seams under test:
- build_profile(df) -> dict: canonical profiling from DataFrame
- profile_from_csv(path) -> dict | None: profiling from CSV path
- suggest_target_columns(df) -> list[str]: target column heuristics
- detect_problem_type(df) -> str | None: klasifikasi vs bukan
"""

import os
import json
import tempfile
import warnings
import pandas as pd
import numpy as np
import pytest

# Ensure python-engine is on the path
import sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from core.profiling import (
    build_profile,
    build_runtime_summary,
    profile_from_csv,
    suggest_target_columns,
    detect_problem_type,
    analyze_columns,
    to_string_records,
    _is_text_column,
    TEXT_AVG_WORDS_THRESHOLD,
    TEXT_UNIQUE_RATIO_THRESHOLD,
    TEXT_COLUMN_NAME_KEYWORDS,
)


# ── Fixtures ──────────────────────────────────────────────


@pytest.fixture
def simple_df():
    """Simple DataFrame with mixed types, some missing values."""
    return pd.DataFrame({
        "age": [25, 30, None, 45, 50],
        "name": ["alice", "bob", None, "dave", "eve"],
        "target": [0, 1, 0, 1, 0],
    })


@pytest.fixture
def continuous_target_df():
    """DataFrame with high-cardinality numeric target (kontinu, bukan klasifikasi)."""
    return pd.DataFrame({
        "feature_a": range(100),
        "feature_b": [x * 0.5 for x in range(100)],
        "price": [x * 10.7 + 3.2 for x in range(100)],
    })


@pytest.fixture
def no_target_df():
    """DataFrame with no obvious target column."""
    return pd.DataFrame({
        "col_a": [1, 2, 3],
        "col_b": [4, 5, 6],
    })


@pytest.fixture
def csv_path(simple_df):
    """Write simple_df to a temp CSV and return the path."""
    with tempfile.NamedTemporaryFile(suffix=".csv", delete=False, mode="w") as f:
        simple_df.to_csv(f, index=False)
        path = f.name
    yield path
    os.unlink(path)


# ── suggest_target_columns ────────────────────────────────


class TestSuggestTargetColumns:
    def test_finds_column_named_target(self, simple_df):
        result = suggest_target_columns(simple_df)
        assert "target" in result

    def test_keyword_match_case_insensitive(self):
        df = pd.DataFrame({"Feature": [1], "Label": [0]})
        result = suggest_target_columns(df)
        assert "Label" in result

    def test_falls_back_to_last_column(self, no_target_df):
        result = suggest_target_columns(no_target_df)
        assert result == ["col_b"]

    def test_returns_list(self, simple_df):
        result = suggest_target_columns(simple_df)
        assert isinstance(result, list)

    def test_multiple_keyword_matches(self):
        df = pd.DataFrame({"target": [1], "label": [0], "x": [5]})
        result = suggest_target_columns(df)
        assert "target" in result
        assert "label" in result


# ── detect_problem_type ───────────────────────────────────


class TestDetectProblemType:
    def test_classification_low_cardinality(self, simple_df):
        result = detect_problem_type(simple_df)
        assert result == "classification"

    def test_high_cardinality_target_is_not_classification(self, continuous_target_df):
        result = detect_problem_type(continuous_target_df)
        assert result is None

    def test_empty_dataframe_returns_none(self):
        df = pd.DataFrame({"target": pd.Series([], dtype=int)})
        result = detect_problem_type(df)
        assert result is None

    def test_no_target_candidate_returns_none(self):
        df = pd.DataFrame()
        result = detect_problem_type(df)
        assert result is None


# ── build_profile ─────────────────────────────────────────


class TestBuildProfile:
    def test_returns_dict_with_all_keys(self, simple_df):
        profile = build_profile(simple_df)
        expected_keys = {
            "shape", "columns", "dtypes", "missing_values", "missing_ratio",
            "numeric_cols", "categorical_cols", "text_cols", "unique_counts",
            "sample", "problem_type", "target_candidates",
        }
        assert expected_keys == set(profile.keys())

    def test_shape_matches_dataframe(self, simple_df):
        profile = build_profile(simple_df)
        assert profile["shape"] == [5, 3]

    def test_columns_are_strings(self, simple_df):
        profile = build_profile(simple_df)
        assert all(isinstance(c, str) for c in profile["columns"])
        assert profile["columns"] == ["age", "name", "target"]

    def test_missing_values_counted_correctly(self, simple_df):
        profile = build_profile(simple_df)
        assert profile["missing_values"]["age"] == 1
        assert profile["missing_values"]["name"] == 1
        assert profile["missing_values"]["target"] == 0

    def test_missing_ratio_computed(self, simple_df):
        profile = build_profile(simple_df)
        assert profile["missing_ratio"]["age"] == 0.2  # 1/5
        assert profile["missing_ratio"]["target"] == 0.0

    def test_numeric_and_categorical_cols(self, simple_df):
        profile = build_profile(simple_df)
        assert "age" in profile["numeric_cols"]
        assert "target" in profile["numeric_cols"]
        assert "name" in profile["categorical_cols"]

    def test_sample_has_max_5_rows(self, continuous_target_df):
        profile = build_profile(continuous_target_df)
        assert len(profile["sample"]) == 5

    def test_sample_values_are_strings(self, simple_df):
        profile = build_profile(simple_df)
        for row in profile["sample"]:
            for v in row.values():
                assert isinstance(v, str)

    def test_problem_type_present(self, simple_df):
        profile = build_profile(simple_df)
        assert profile["problem_type"] == "classification"

    def test_target_candidates_present(self, simple_df):
        profile = build_profile(simple_df)
        assert "target" in profile["target_candidates"]

    def test_unique_counts_are_ints(self, simple_df):
        profile = build_profile(simple_df)
        for v in profile["unique_counts"].values():
            assert isinstance(v, int)

    def test_dtypes_are_strings(self, simple_df):
        profile = build_profile(simple_df)
        for v in profile["dtypes"].values():
            assert isinstance(v, str)

    def test_build_profile_handles_categorical_target(self):
        df = pd.DataFrame({
            "komentar": ["produk bagus sekali", "pengiriman lambat banget"] * 3,
            "sentimen": pd.Categorical(["positive", "negative", "positive", None, "netral", "negative"]),
        })
        profile = build_profile(df)

        assert profile["sample"][3]["sentimen"] == ""
        json.dumps(profile, allow_nan=False)


# ── build_profile: large-dataset cost rules ───────────────


class TestBuildProfileCostRules:
    def test_mid_size_dataset_skips_text_unique_counts(self):
        rows = 60_000
        df = pd.DataFrame({
            "num": np.arange(rows, dtype=np.int32),
            "text": [f"v{i}" for i in range(rows)],
        })
        profile = build_profile(df)
        assert "num" in profile["unique_counts"]
        assert "text" not in profile["unique_counts"]
        assert "estimated" not in profile

    def test_large_dataset_uses_sample_statistics(self):
        rows = 1_000_001
        rng = np.random.default_rng(0)
        feature = rng.random(rows, dtype=np.float32)
        feature[rng.random(rows) < 0.1] = np.nan
        df = pd.DataFrame({
            "feature": feature,
            "constant": np.zeros(rows, dtype=np.int8),
            "identity": np.arange(rows, dtype=np.int32),
        })

        profile = build_profile(df)
        sample = df.sample(n=50_000, random_state=42)

        assert profile["estimated"] is True
        assert profile["shape"] == [rows, 3]
        assert profile["missing_ratio"]["feature"] == round(
            float(sample["feature"].isnull().mean()), 4
        )
        # identity is unique in the full frame, so this can only come from the sample.
        assert profile["unique_counts"]["identity"] == int(sample["identity"].nunique())
        assert len(profile["sample"]) == 5


# ── build_runtime_summary ────────────────────────────────


class TestBuildRuntimeSummary:
    def test_small_profile_summary_is_not_estimated(self, simple_df):
        profile = build_profile(simple_df)
        summary = build_runtime_summary(profile)

        assert "estimated" not in profile
        assert summary["estimated"] is False
        assert summary["shape"] == [5, 3]
        assert summary["columns"] == ["age", "name", "target"]

    def test_summary_propagates_estimated_flag(self):
        profile = {
            "shape": [2_000_000, 1],
            "columns": ["a"],
            "dtypes": {"a": "int64"},
            "missing_ratio": {"a": 0.0},
            "unique_counts": {"a": 1},
            "sample": [{"a": "1"}],
            "estimated": True,
        }
        summary = build_runtime_summary(profile)
        assert summary["estimated"] is True

    def test_summary_bounds_columns_and_bytes(self):
        columns = [f"column_{i:03d}" for i in range(200)]
        profile = {
            "shape": [100, 200],
            "columns": columns,
            "dtypes": {c: "int64" for c in columns},
            "missing_ratio": {c: 0.0 for c in columns},
            "unique_counts": {c: 10 for c in columns},
            "sample": [{c: "1" for c in columns} for _ in range(5)],
        }
        summary = build_runtime_summary(profile)

        assert len(summary["columns"]) <= 80
        assert len(json.dumps(summary).encode("utf-8")) <= 64 * 1024
        assert set(summary["dtypes"]) <= set(summary["columns"])
        assert set(summary["missing_ratio"]) <= set(summary["columns"])

    def test_summary_truncates_long_values_to_60_chars(self):
        long_value = "x" * 100
        profile = {
            "shape": [1, 1],
            "columns": ["text"],
            "dtypes": {"text": "object"},
            "missing_ratio": {"text": 0.0},
            "unique_counts": {"text": 1},
            "sample": [{"text": long_value}],
        }
        summary = build_runtime_summary(profile)

        assert summary["head"][0]["text"] == long_value[:60]
        assert len(summary["head"][0]["text"]) == 60

    def test_summary_head_capped_and_not_whole_frame(self):
        df = pd.DataFrame({"value": range(100)})
        summary = build_runtime_summary(build_profile(df))

        assert len(summary["head"]) == 5


# ── profile_from_csv ──────────────────────────────────────


class TestProfileFromCsv:
    def test_returns_profile_for_valid_csv(self, csv_path):
        result = profile_from_csv(csv_path)
        assert result is not None
        assert result["shape"] == [5, 3]

    def test_returns_none_for_nonexistent_file(self):
        result = profile_from_csv("/nonexistent/path/to/file.csv")
        assert result is None

    def test_returns_none_for_invalid_file(self):
        with tempfile.NamedTemporaryFile(suffix=".csv", delete=False, mode="w") as f:
            f.write("not,valid\x00csv\x00data")
            path = f.name
        try:
            result = profile_from_csv(path)
            # Should either return a profile or None, never raise
            assert result is None or isinstance(result, dict)
        finally:
            os.unlink(path)


# ── analyze_columns ───────────────────────────────────────


class TestAnalyzeColumns:
    def test_normal_distribution_numeric(self):
        """Normal distribution → StandardScaler, mean imputer."""
        df = pd.DataFrame({
            "feature": [10, 12, 11, 13, 10, 12, 11, 10, 12, 11],
            "target": [1, 0, 1, 0, 1, 0, 1, 0, 1, 0],
        })
        results = analyze_columns(df, target_column="target")
        assert len(results) == 1
        col = results[0]
        assert col["column"] == "feature"
        assert col["dtype"] == "numeric"
        assert col["distribution"] == "normal"
        assert col["recommended_scaler"] == "StandardScaler"
        assert abs(col["skewness"]) < 1.0
        assert col["outlier_ratio"] < 0.05

    def test_skewed_distribution_with_outliers(self):
        """Skewed distribution with outliers → RobustScaler, median imputer."""
        df = pd.DataFrame({
            "income": [30, 35, 32, 31, 33, 34, 31, 32, 200, 250],  # Two outliers
            "target": [0] * 10,
        })
        results = analyze_columns(df, target_column="target")
        col = results[0]
        assert col["dtype"] == "numeric"
        assert col["distribution"] == "skewed"
        assert col["recommended_scaler"] == "RobustScaler"
        assert col["needs_outlier_removal"] is True
        assert col["outlier_ratio"] >= 0.05

    def test_zero_variance_no_outliers(self):
        """Constant column (IQR=0) → no false outliers."""
        df = pd.DataFrame({
            "constant": [5, 5, 5, 5, 5, 5, 5, 5, 5, 5],
            "target": [0, 1, 0, 1, 0, 1, 0, 1, 0, 1],
        })
        results = analyze_columns(df, target_column="target")
        col = results[0]
        assert col["dtype"] == "numeric"
        assert col["outlier_ratio"] == 0.0
        assert col["needs_outlier_removal"] is False
        assert col["distribution"] == "normal"  # abs(skew) < 1.0

    def test_high_missing_ratio_recommends_drop(self):
        """Missing > 40% → drop_column_or_indicator."""
        df = pd.DataFrame({
            "sparse": [1, None, None, None, None, 2, None, None, None, None],
            "target": [0] * 10,
        })
        results = analyze_columns(df, target_column="target")
        col = results[0]
        assert col["dtype"] == "numeric"
        assert col["missing_ratio"] >= 0.40
        assert col["recommended_imputer"] == "drop_column_or_indicator"

    def test_low_cardinality_categorical(self):
        """Cardinality ≤ 10 → OneHotEncoder."""
        df = pd.DataFrame({
            "category": ["A", "B", "C", "A", "B", "C", "A", "B"],
            "target": [0, 1, 0, 1, 0, 1, 0, 1],
        })
        results = analyze_columns(df, target_column="target")
        col = results[0]
        assert col["dtype"] == "categorical"
        assert col["cardinality"] == 3
        assert col["has_high_cardinality"] is False
        assert col["recommended_encoder"] == "OneHotEncoder"

    def test_high_cardinality_categorical_with_target(self):
        """Cardinality > 10 with target → TargetEncoder."""
        df = pd.DataFrame({
            "city": [f"city_{i}" for i in range(50)],
            "target": [i % 2 for i in range(50)],
        })
        results = analyze_columns(df, target_column="target")
        col = results[0]
        assert col["dtype"] == "categorical"
        assert col["cardinality"] > 10
        assert col["has_high_cardinality"] is True
        assert col["recommended_encoder"] == "TargetEncoder"

    def test_high_cardinality_categorical_no_target(self):
        """Cardinality > 10 without target → FrequencyEncoder."""
        df = pd.DataFrame({
            "city": [f"city_{i}" for i in range(50)],
        })
        results = analyze_columns(df, target_column=None)
        col = results[0]
        assert col["dtype"] == "categorical"
        assert col["cardinality"] > 10
        assert col["recommended_encoder"] == "FrequencyEncoder"

    def test_identifier_column_detected(self):
        """Column with 'id' in name or 100% unique → dtype 'id'."""
        df = pd.DataFrame({
            "user_id": range(20),
            "target": [0] * 20,
        })
        results = analyze_columns(df, target_column="target")
        col = results[0]
        assert col["column"] == "user_id"
        assert col["dtype"] == "id"

    def test_no_missing_values_no_imputer(self):
        """Column with no nulls → recommended_imputer = None."""
        df = pd.DataFrame({
            "clean": [1, 2, 3, 4, 5],
            "target": [0, 1, 0, 1, 0],
        })
        results = analyze_columns(df, target_column="target")
        col = results[0]
        assert col["missing_ratio"] == 0.0
        assert col["recommended_imputer"] is None
        assert col["imputer_reason"] == "No missing values"

    def test_already_scaled_no_scaling_needed(self):
        """Values in [0,1] → NoScalingNeeded."""
        df = pd.DataFrame({
            "normalized": [0.1, 0.3, 0.5, 0.7, 0.9],
            "target": [0, 1, 0, 1, 0],
        })
        results = analyze_columns(df, target_column="target")
        col = results[0]
        assert col["dtype"] == "numeric"
        assert col["recommended_scaler"] == "NoScalingNeeded"

    def test_empty_dataframe(self):
        """Empty DataFrame → returns empty list."""
        df = pd.DataFrame({"target": pd.Series([], dtype=int)})
        results = analyze_columns(df, target_column="target")
        assert results == []

    def test_target_column_excluded(self):
        """Target column itself is not analyzed."""
        df = pd.DataFrame({
            "feature": [1, 2, 3],
            "target": [0, 1, 0],
        })
        results = analyze_columns(df, target_column="target")
        assert len(results) == 1
        assert results[0]["column"] == "feature"

    def test_single_row_numeric_no_nan(self):
        """Single row numeric column produces std=0.0 not NaN, strictly JSON compliant."""
        import json
        df = pd.DataFrame({
            "single": [42.0],
            "target": [1],
        })
        results = analyze_columns(df, target_column="target")
        assert len(results) == 1
        col = results[0]
        assert col["std"] == 0.0
        assert not np.isnan(col["std"])
        # Must serialize without error under strict JSON (RFC 8259)
        serialized = json.dumps(results, allow_nan=False)
        assert "NaN" not in serialized

    def test_nan_and_inf_numeric_sanitized(self):
        """All-NaN and Inf columns produce valid numeric floats, no NaN or Inf in JSON."""
        import json
        df = pd.DataFrame({
            "all_nan": [np.nan, np.nan],
            "infs": [np.inf, -np.inf],
            "target": [0, 1],
        })
        results = analyze_columns(df, target_column="target")
        assert len(results) == 2
        serialized = json.dumps(results, allow_nan=False)
        assert "NaN" not in serialized
        assert "Infinity" not in serialized


# ── TICK-944: text column detection ───────────────────────


def _long_reviews(n: int) -> list[str]:
    return [f"Produk ini bagus sekali dan nomor {i}" for i in range(n)]


class TestTextColumnDetection:
    def test_long_review_detected_as_text(self):
        df = pd.DataFrame({
            "review": _long_reviews(20),
            "target": [i % 2 for i in range(20)],
        })
        profile = build_profile(df)

        assert profile["text_cols"] == ["review"]
        assert "review" not in profile["categorical_cols"]
        assert profile["dtypes"]["review"] == "text"

        results = analyze_columns(df, target_column="target")
        col = results[0]
        assert col["column"] == "review"
        assert col["dtype"] == "text"
        assert col["avg_chars"] > 0
        assert col["avg_words"] >= TEXT_AVG_WORDS_THRESHOLD
        assert col["unique_ratio"] == 1.0
        assert col["empty_ratio"] == 0.0
        assert "top_values" not in col
        assert "recommended_encoder" not in col
        json.dumps(results, allow_nan=False)

    def test_short_categories_and_short_target_stay_categorical(self):
        df = pd.DataFrame({
            "sentiment": ["positive", "negative", "neutral", "positive", "negative"],
            "city": ["A", "B", "C", "A", "B"],
        })
        profile = build_profile(df)

        assert profile["text_cols"] == []
        assert set(profile["categorical_cols"]) == {"sentiment", "city"}

        results = {c["column"]: c for c in analyze_columns(df)}
        assert results["sentiment"]["dtype"] == "categorical"
        assert results["city"]["dtype"] == "categorical"

    def test_non_string_and_identifier_columns_are_not_text(self):
        df = pd.DataFrame({
            "age": [20, 30, 40, 50],
            "flag": [True, False, True, False],
            "review_date": ["2024-01-01", "2024-01-02", "2024-01-03", "2024-01-04"],
            "review_id": ["r1", "r2", "r3", "r4"],
        })
        profile = build_profile(df)

        assert profile["text_cols"] == []
        results = {c["column"]: c for c in analyze_columns(df)}
        assert results["age"]["dtype"] == "numeric"
        assert results["review_date"]["dtype"] == "datetime"
        assert results["review_id"]["dtype"] == "id"

    def test_whole_word_name_matching_not_substring(self):
        df = pd.DataFrame({
            "review": ["ok", "bad", "great", "fine"],
            "user_review": ["ok", "bad", "great", "fine"],
            "reviewText": ["ok", "bad", "great", "fine"],
            "product_name": ["apple", "banana", "cherry", "durian"],
            "context": ["a", "b", "c", "d"],
            "postage": ["a", "b", "c", "d"],
            "contention": ["a", "b", "c", "d"],
        })
        profile = build_profile(df)

        assert set(profile["text_cols"]) == {"review", "user_review", "reviewText"}
        for name in ("product_name", "context", "postage", "contention"):
            assert name in profile["categorical_cols"]

    def test_thresholds_match_named_constants(self):
        assert TEXT_AVG_WORDS_THRESHOLD == 3.0
        assert TEXT_UNIQUE_RATIO_THRESHOLD == 0.3
        assert "review" in TEXT_COLUMN_NAME_KEYWORDS
        assert "ulasan" in TEXT_COLUMN_NAME_KEYWORDS

    def test_exactly_at_thresholds_is_text(self):
        # 10 rows, every value has 3 words, only 3 distinct values -> 0.3 ratio.
        values = ["a a a", "b b b", "c c c"]
        df = pd.DataFrame({"notes": values + values + values + [values[0]]})

        results = {c["column"]: c for c in analyze_columns(df)}
        col = results["notes"]
        assert col["avg_words"] == TEXT_AVG_WORDS_THRESHOLD
        assert col["unique_ratio"] == TEXT_UNIQUE_RATIO_THRESHOLD
        assert col["dtype"] == "text"

    def test_below_avg_words_threshold_with_full_uniqueness_is_categorical(self):
        series = pd.Series([f"a{i} b{i}" for i in range(10)])
        is_text, metrics = _is_text_column("notes", series)

        assert metrics["avg_words"] < TEXT_AVG_WORDS_THRESHOLD
        assert metrics["unique_ratio"] == 1.0
        assert is_text is False
        assert analyze_columns(pd.DataFrame({"notes": series}))[0]["dtype"] == "categorical"

    def test_below_unique_ratio_threshold_is_categorical(self):
        values = ["a a a", "b b b"]
        series = pd.Series([values[i % 2] for i in range(10)])
        is_text, metrics = _is_text_column("notes", series)

        assert metrics["avg_words"] >= TEXT_AVG_WORDS_THRESHOLD
        assert metrics["unique_ratio"] < TEXT_UNIQUE_RATIO_THRESHOLD
        assert is_text is False
        assert analyze_columns(pd.DataFrame({"notes": series}))[0]["dtype"] == "categorical"

    def test_empty_and_whitespace_values_reported_in_empty_ratio(self):
        df = pd.DataFrame({
            "komentar": ["", "   ", None, "sangat bagus sekali"],
        })
        results = analyze_columns(df)
        col = results[0]

        assert col["dtype"] == "text"
        assert col["empty_ratio"] == 0.75
        assert col["avg_words"] == 3.0
        json.dumps(results, allow_nan=False)

    def test_all_null_text_column_is_strict_json_safe(self):
        df = pd.DataFrame({"komentar": [None, None, None]})
        results = analyze_columns(df)
        col = results[0]

        assert col["dtype"] == "text"
        assert col["empty_ratio"] == 1.0
        assert col["avg_chars"] == 0.0
        assert col["avg_words"] == 0.0
        assert col["unique_ratio"] == 0.0
        assert col["recommended_imputer"] == "constant_empty"
        json.dumps(results, allow_nan=False)

    def test_build_profile_and_analyze_columns_agree(self):
        df = pd.DataFrame({
            "review": _long_reviews(10),
            "city": ["A", "B"] * 5,
            "age": list(range(10)),
        })
        profile = build_profile(df)
        advisor = {c["column"]: c["dtype"] for c in analyze_columns(df)}

        assert set(profile["text_cols"]) == {
            name for name, dtype in advisor.items() if dtype == "text"
        }


# ── to_string_records ─────────────────────────────────────


class TestToStringRecords:
    def test_to_string_records_handles_categorical_missing(self):
        frame = pd.DataFrame({
            "sentimen": pd.Categorical(["positive", None, "negative"]),
        })

        records = to_string_records(frame)

        assert records == [
            {"sentimen": "positive"},
            {"sentimen": ""},
            {"sentimen": "negative"},
        ]

    def test_to_string_records_does_not_warn_on_mixed_missing(self):
        frame = pd.DataFrame({
            "age": [25, None],
            "name": ["alice", None],
        })

        with warnings.catch_warnings(record=True) as caught:
            warnings.simplefilter("always")
            records = to_string_records(frame)

        assert records == [
            {"age": "25.0", "name": "alice"},
            {"age": "", "name": ""},
        ]
        assert not caught

    def test_to_string_records_empty_frame_returns_empty_list(self):
        with warnings.catch_warnings(record=True) as caught:
            warnings.simplefilter("always")
            records = to_string_records(pd.DataFrame())

        assert records == []
        assert not caught
