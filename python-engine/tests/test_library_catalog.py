import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from utils.library_catalog import (
    CATALOG,
    allowed_import_names,
    optional_entries,
    required_entries,
)
from utils.validator import ALLOWED_IMPORTS, validate_script


def test_validator_allowlist_is_derived_from_catalog():
    assert ALLOWED_IMPORTS == allowed_import_names()
    assert {"re", "imblearn", "xgboost", "stopwordsiso", "Sastrawi", "vaderSentiment"}.issubset(ALLOWED_IMPORTS)


def test_catalog_imports_pass_validation_and_forbidden_still_fail():
    for entry in CATALOG:
        result = validate_script(f"import {entry.import_name}\n")
        assert result.is_safe, f"{entry.import_name}: {result.reason}"

    for forbidden in ("os", "sys", "subprocess", "requests", "pickle"):
        assert not validate_script(f"import {forbidden}\n").is_safe


def test_catalog_tiers_and_pip_names_are_consistent():
    tiers = {entry.tier for entry in CATALOG}
    assert tiers == {"core", "stdlib", "default", "optional"}

    required = required_entries()
    optional = optional_entries()
    assert all(entry.pip_name for entry in required + optional)
    assert all(entry.tier in ("core", "default") for entry in required)
    assert all(entry.tier == "optional" for entry in optional)

    pip_names = [entry.pip_name.lower() for entry in CATALOG if entry.pip_name]
    assert len(pip_names) == len(set(pip_names))


def test_known_import_to_pip_mapping():
    by_import = {entry.import_name: entry for entry in CATALOG}
    assert by_import["sklearn"].pip_name == "scikit-learn"
    assert by_import["imblearn"].pip_name == "imbalanced-learn"
    assert by_import["Sastrawi"].pip_name == "PySastrawi"
    assert by_import["math"].pip_name == ""
    assert "text_cleaning" in by_import["stopwordsiso"].steps
    assert by_import["vaderSentiment"].pip_name == "vaderSentiment"
    assert by_import["vaderSentiment"].tier == "default"
    assert by_import["vaderSentiment"].steps == ("data_labeling",)
    assert "data_labeling" in by_import["re"].steps
