"""TICK-967: dummy majority baseline macro F1 (fit y_train, scored y_test)."""

import os
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
from sklearn.dummy import DummyClassifier
from sklearn.metrics import f1_score
from sklearn.model_selection import train_test_split

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from core import data_labeling as dl
from core import trainer_diagnostics as td

FIXTURE_STRESS = os.path.join(
    os.path.dirname(os.path.abspath(__file__)),
    "fixtures",
    "social_media_impact_on_life.csv",
)
ROOT = Path(__file__).resolve().parents[2]
GUIDE = ROOT / "ai-reference" / "preprocessing" / "evaluation-guide.md"


@pytest.fixture(autouse=True)
def _reset_labeling_state():
    dl.reset_state()
    yield
    dl.reset_state()


def test_dummy_baseline_fits_only_on_train_and_matches_sklearn(monkeypatch):
    seen = {}
    original = td.DummyClassifier

    class SpyDummy(original):
        def fit(self, X, y):
            seen["fit_y"] = np.asarray(y).copy()
            seen["fit_calls"] = seen.get("fit_calls", 0) + 1
            return super().fit(X, y)

    monkeypatch.setattr(td, "DummyClassifier", SpyDummy)
    y_train = np.array(["normal"] * 8 + ["high"] * 2)
    y_test = np.array(["normal"] * 9 + ["high"] * 1)

    result = td.compute_dummy_majority_baseline(y_train, y_test)

    assert seen["fit_calls"] == 1
    assert np.array_equal(seen["fit_y"], y_train)
    assert not np.array_equal(seen["fit_y"], y_test)
    expected = round(
        float(f1_score(y_test, np.array(["normal"] * 10), average="macro", zero_division=0)),
        4,
    )
    assert result["baseline_score"] == expected
    assert result["dummy_f1_macro"] == expected
    assert result["baseline_metric"] == "f1_macro"
    assert result["baseline_strategy"] == "dummy_most_frequent"


def test_dummy_baseline_matches_sklearn_for_multiclass_distribution():
    y_train = np.array(["a", "a", "a", "a", "b", "b", "c"])
    y_test = np.array(["a", "a", "b", "b", "c", "c"])

    result = td.compute_dummy_majority_baseline(y_train, y_test)
    dummy = DummyClassifier(strategy="most_frequent").fit(
        np.zeros((len(y_train), 1)), y_train
    )
    expected = round(
        float(
            f1_score(
                y_test,
                dummy.predict(np.zeros((len(y_test), 1))),
                average="macro",
                zero_division=0,
            )
        ),
        4,
    )

    assert result["baseline_score"] == expected


@pytest.mark.parametrize(
    ("operator", "expected_counts"),
    [
        (">=", {"normal": 4226, "high": 228}),
        (">", {"normal": 4273, "high": 181}),
    ],
)
def test_stress_threshold_constant_normal_model_cannot_beat_dummy_baseline(
    operator, expected_counts
):
    frame = pd.read_csv(FIXTURE_STRESS)
    labeled = dl.apply_threshold_labeling(
        frame,
        "Stress_Level",
        "Perceived_Stress_Score",
        27,
        operator,
        "high",
        "normal",
        source_kind="numeric",
    )
    assert labeled["Stress_Level"].value_counts().to_dict() == expected_counts
    assert len(labeled) == 4454

    y = labeled["Stress_Level"].astype(str).to_numpy()
    train_idx, test_idx = train_test_split(
        np.arange(len(y)), test_size=0.2, random_state=42, stratify=y
    )
    y_train, y_test = y[train_idx], y[test_idx]

    result = td.compute_dummy_majority_baseline(y_train, y_test)
    baseline = result["baseline_score"]

    constant_pred = np.array(["normal"] * len(y_test))
    constant_score = round(
        float(f1_score(y_test, constant_pred, average="macro", zero_division=0)),
        4,
    )
    assert constant_score <= baseline
    assert not constant_score > baseline

    better_pred = y_test.copy()
    flip = max(1, len(better_pred) // 5)
    better_pred[:flip] = np.where(y_test[:flip] == "normal", "high", "normal")
    better_score = round(
        float(f1_score(y_test, better_pred, average="macro", zero_division=0)),
        4,
    )
    assert better_score > baseline


def test_evaluation_guide_requires_dummy_fit_train_eval_test_contract():
    text = GUIDE.read_text(encoding="utf-8")

    assert "DummyClassifier(strategy='most_frequent')" in text
    assert "dummy.fit(" in text
    assert "y_train" in text
    assert "Baseline F1-Macro:" in text
    assert "bukan proporsi CSV" in text or "tidak boleh diambil dari proporsi CSV" in text
    assert "f1_weighted" in text
