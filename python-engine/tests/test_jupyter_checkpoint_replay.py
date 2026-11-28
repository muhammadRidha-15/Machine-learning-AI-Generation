"""Checkpoint rollback and deterministic replay coverage for TASK-159."""

import os
import sys
import threading

import pandas as pd
import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from core.jupyter_runtime import check_jupyter_runtime
from core.replay_manifest import ExecutionManifest, replayable_steps
from core.session_manager import SessionManager


pytestmark = pytest.mark.skipif(
    not check_jupyter_runtime().ready,
    reason="Jupyter runtime dependencies are unavailable",
)


@pytest.fixture
def sample_csv(tmp_path):
    path = tmp_path / "dataset.csv"
    pd.DataFrame({"feature": [1, 2, 3], "target": [0, 1, 0]}).to_csv(path, index=False)
    return str(path)


@pytest.fixture
def manager():
    instance = SessionManager(start_cleanup_thread=False)
    try:
        yield instance
    finally:
        instance.shutdown()


def test_exception_after_dataframe_and_artifact_mutation_restores_checkpoint(manager, sample_csv):
    session_id, _ = manager.create_session(sample_csv, "target")
    assert manager.execute_step(
        session_id,
        "feature_cols = ['feature']\npipeline_descriptor = {'version': 1}",
    )["success"]

    result = manager.execute_step(
        session_id,
        "df['partial'] = 1\nfeature_cols = ['partial']\nmetric_descriptor = {'partial': True}\nraise RuntimeError('stop')",
    )

    assert result["success"] is False
    assert result["rollback"] == {"df_restored": True, "artifacts_restored": True}
    assert "partial" not in manager.get_df_state(session_id)["columns"]
    adapter = manager.sessions[session_id]
    assert adapter._read_json("feature_cols") == ["feature"]
    assert adapter._read_json("'metric_descriptor' in globals()") is False


def test_timeout_restores_dataframe_checkpoint(manager, sample_csv, monkeypatch):
    session_id, _ = manager.create_session(sample_csv, "target")
    adapter = manager.sessions[session_id]
    original_run = adapter._run_trusted
    timed_out_code = "df['partial_timeout'] = 1"

    def timeout_after_mutation(code, timeout=30, user_expressions=None):
        if code == timed_out_code:
            original_run(code, timeout, user_expressions=user_expressions)
            raise TimeoutError("simulated execution deadline")
        return original_run(code, timeout, user_expressions=user_expressions)

    monkeypatch.setattr(adapter, "_run_trusted", timeout_after_mutation)
    result = manager.execute_step(session_id, timed_out_code)

    assert result["success"] is False
    assert result["stderr"].startswith("EXECUTION_TIMEOUT:")
    assert result["rollback"] == {"df_restored": True, "artifacts_restored": True}
    assert "partial_timeout" not in manager.get_df_state(session_id)["columns"]


def test_interrupt_restores_dataframe_and_registered_artifacts(manager, sample_csv):
    session_id, _ = manager.create_session(sample_csv, "target")
    result_holder = {}
    adapter = manager.sessions[session_id]
    interrupted_code = (
        "df['partial_interrupt'] = 1\n"
        "pipeline_descriptor = {'partial': True}\n"
        "while True:\n"
        "    pass"
    )
    worker = threading.Thread(
        target=lambda: result_holder.setdefault("result", manager.execute_step(session_id, interrupted_code)),
    )
    worker.start()
    assert adapter._active_execution_started.wait(timeout=5)
    manager.interrupt_session(session_id)
    worker.join(timeout=10)

    assert not worker.is_alive()
    result = result_holder["result"]
    assert result["success"] is False
    assert "KeyboardInterrupt" in result["stderr"]
    assert result["rollback"] == {"df_restored": True, "artifacts_restored": True}
    assert "partial_interrupt" not in manager.get_df_state(session_id)["columns"]
    assert adapter._read_json("'pipeline_descriptor' in globals()") is False
    assert manager.execute_step(session_id, "df['usable_after_interrupt'] = 1")["success"]


def test_replay_uses_only_successful_steps_in_recorded_order(manager, sample_csv):
    session_id, _ = manager.create_session(sample_csv, "target")
    assert manager.execute_step(session_id, "df['replay_order'] = 'first'")["success"]
    assert manager.execute_step(session_id, "df['replay_order'] = df['replay_order'] + '-second'")["success"]

    manifest = manager.get_replay_manifest(session_id)
    manifest["steps"].extend(
        [
            {"status": "failed", "code": "raise RuntimeError('must not run')"},
            {"status": "skipped", "code": "raise RuntimeError('must not run')"},
        ]
    )
    report = manager.replay_session(session_id, manifest)

    assert report["success"] is True
    assert [step["position"] for step in report["completed_steps"]] == [1, 2]
    assert manager.sessions[session_id]._read_json("df['replay_order'].iloc[0]") == "first-second"


def test_encoding_rerun_uses_pre_encoding_dataframe(manager, sample_csv):
    original, _ = manager.create_session(sample_csv, "target")
    add_category = "df['Gender'] = ['F', 'M', 'F']"
    encode = "df['Gender_F'] = df['Gender'].eq('F').astype(int)\ndf = df.drop(columns=['Gender'])"
    assert manager.execute_step(original, add_category)["success"]
    assert manager.execute_step(original, encode)["success"]
    expected = manager.get_df_preview(original)
    assert manager.execute_step(original, encode)["success"] is False
    assert manager.execute_step(original, "df['prediction_target'] = 0")["success"]

    manifest = manager.get_replay_manifest(original)
    manifest["steps"] = manifest["steps"][:1]
    manifest["artifacts"] = []
    temporary, _ = manager.create_session(sample_csv, "target")
    assert manager.replay_session(temporary, manifest)["success"]
    assert manager.execute_step(temporary, encode)["success"]
    assert manager.get_df_preview(temporary) == expected
    assert "prediction_target" in manager.get_df_state(original)["columns"]


def test_replay_rejects_tampered_or_now_invalid_successful_script(sample_csv):
    manifest = ExecutionManifest(sample_csv, "target")
    manifest.record_success("df['safe'] = 1", 1, [])
    payload = manifest.as_dict()
    payload["steps"][0]["code"] = "import os"

    with pytest.raises(RuntimeError, match="integrity verification"):
        replayable_steps(payload, sample_csv)
