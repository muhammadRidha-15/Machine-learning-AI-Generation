"""
Tests for core/profiling.py — the deep profiling module.

Seams under test:
- build_profile(df) -> dict: canonical profiling from DataFrame
- profile_from_csv(path) -> dict | None: profiling from CSV path
- suggest_target_columns(df) -> list[str]: target column heuristics
- detect_problem_type(df) -> str | None: classification vs regression
"""

import os
import tempfile
import pandas as pd
import pytest

# Ensure python-engine is on the path
import sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from core.profiling import build_profile, profile_from_csv, suggest_target_columns, detect_problem_type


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
def regression_df():
    """DataFrame with high-cardinality numeric target (regression)."""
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

    def test_regression_high_cardinality(self, regression_df):
        result = detect_problem_type(regression_df)
        assert result == "regression"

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
            "numeric_cols", "categorical_cols", "unique_counts", "sample",
            "problem_type", "target_candidates",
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

    def test_sample_has_max_5_rows(self, regression_df):
        profile = build_profile(regression_df)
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
