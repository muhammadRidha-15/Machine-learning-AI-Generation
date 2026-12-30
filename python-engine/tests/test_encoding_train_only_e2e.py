"""TICK-964 end-to-end coverage for train-only categorical encoding.

Runs real scripts through the Jupyter-backed sidecar session endpoints used by
`cmd_run_step` -> `execute_step_script` -> `/session/{id}/execute`, and checks
that changing test-row labels does not change encoded features.
"""

import os
import sys
from pathlib import Path

import pandas as pd
import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from core.jupyter_runtime import check_jupyter_runtime
from main import app

pytestmark = pytest.mark.skipif(
    not check_jupyter_runtime().ready,
    reason="Jupyter runtime dependencies are unavailable",
)

ROOT = Path(__file__).resolve().parents[2]
GUIDES = [
    ROOT / "ai-reference" / "prompts" / "pipeline" / "run-step.system.md",
    ROOT / "ai-reference" / "preprocessing" / "categorical-encoding-guide.md",
    ROOT / "ai-reference" / "preprocessing" / "safe-execution-guide.md",
]
FORBIDDEN_FULL_DF_PATTERNS = [
    "df.groupby(col)[target_column].mean()",
    "df.groupby(col)[target_col].mean()",
    "df.groupby(col)[target].mean()",
    "df[col].value_counts(normalize=True)",
]

TRAIN_ONLY_SCRIPT = "\n".join([
    "import pandas as pd",
    "is_train = df['split_set'] == 'train'",
    "target_col = 'target'",
    "city_freq = df.loc[is_train, 'city'].value_counts(normalize=True)",
    "df['city_freq'] = df['city'].map(city_freq).fillna(0)",
    "airline_mean = df.loc[is_train].groupby('airline')[target_col].mean()",
    "df['airline_target'] = df['airline'].map(airline_mean).fillna(df.loc[is_train, target_col].mean())",
    "df = df.drop(columns=['city', 'airline'])",
])

LEAKY_SCRIPT = "\n".join([
    "import pandas as pd",
    "target_col = 'target'",
    "city_freq = df['city'].value_counts(normalize=True)",
    "df['city_freq'] = df['city'].map(city_freq).fillna(0)",
])


def _frame(test_targets):
    return pd.DataFrame({
        "city": ["Jakarta", "Bandung", "Jakarta", "Surabaya", "Bandung", "Jakarta", "Surabaya", "Bandung", "Jakarta", "Surabaya"],
        "airline": ["A", "B", "A", "C", "B", "C", "A", "B", "C", "A"],
        "target": [1, 0, 1, 0, 1, 0] + list(test_targets),
        "split_set": ["train"] * 6 + ["test"] * 4,
    })


def _write_csv(tmp_path, name, frame):
    path = tmp_path / name
    frame.to_csv(path, index=False, encoding="utf-8")
    return str(path)


def test_guides_remove_full_df_target_and_frequency_encoding_examples():
    for guide in GUIDES:
        text = guide.read_text(encoding="utf-8")
        for pattern in FORBIDDEN_FULL_DF_PATTERNS:
            assert pattern not in text, f"{guide} still contains {pattern}"
        assert "split_set" in text, guide
        assert "train" in text.lower(), guide


def test_validate_route_rejects_leaky_encoding_and_accepts_train_only():
    with TestClient(app) as client:
        rejected = client.post("/validate", json={"template": "", "code": LEAKY_SCRIPT, "step_type": "encoding"}).json()
        assert rejected["valid"] is False
        assert any(reason["code"] == "step_guard" for reason in rejected["reasons"])
        accepted = client.post("/validate", json={"template": "", "code": TRAIN_ONLY_SCRIPT, "step_type": "encoding"}).json()
        assert accepted["valid"] is True, accepted


def test_kernel_encoding_features_unchanged_when_test_labels_change(tmp_path):
    from core.engine import ExecutionEngine
    from core.session_manager import SessionManager

    first_csv = _write_csv(tmp_path, "first.csv", _frame([0, 1, 0, 1]))
    second_csv = _write_csv(tmp_path, "second.csv", _frame([1, 0, 1, 0]))

    def run_and_export(csv_path, export_path):
        manager = SessionManager(idle_timeout_minutes=5)
        engine = ExecutionEngine(manager=manager)
        try:
            session_id, _ = engine.create_session(csv_path, "target")
            result = engine.execute_session_step(session_id, TRAIN_ONLY_SCRIPT, "target", "encoding")
            assert result["success"] is True, result.get("stderr")
            engine.export_session_dataset(session_id, str(export_path))
        finally:
            manager.shutdown()
        return pd.read_csv(export_path)

    first = run_and_export(first_csv, tmp_path / "first_out.csv")
    second = run_and_export(second_csv, tmp_path / "second_out.csv")
    features = ["city_freq", "airline_target"]
    pd.testing.assert_frame_equal(first[features], second[features])
    train_mask = first["split_set"] == "train"
    test_mask = first["split_set"] == "test"
    pd.testing.assert_frame_equal(first.loc[train_mask, features], second.loc[train_mask, features])
    pd.testing.assert_frame_equal(first.loc[test_mask, features], second.loc[test_mask, features])
    assert not first[features].isna().any().any()
