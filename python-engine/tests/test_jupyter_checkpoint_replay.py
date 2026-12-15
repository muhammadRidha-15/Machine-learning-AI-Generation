"""Checkpoint rollback and deterministic replay coverage for TASK-159."""

import os
import sys
import threading
import time

import pandas as pd
import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from core.execution_policy import ExecutionPolicy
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

    def timeout_after_mutation(code, timeout=30, user_expressions=None, abort_check=None):
        if code == timed_out_code:
            original_run(code, timeout, user_expressions=user_expressions)
            raise TimeoutError("simulated execution deadline")
        return original_run(code, timeout, user_expressions=user_expressions, abort_check=abort_check)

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
    assert result["error_code"] == "EXECUTION_CANCELLED"
    assert "EXECUTION_CANCELLED" in result["stderr"]
    assert result["kernel_action"] == "interrupted"
    assert result["rollback"] == {"df_restored": True, "artifacts_restored": True}
    assert "partial_interrupt" not in manager.get_df_state(session_id)["columns"]
    assert adapter._read_json("'pipeline_descriptor' in globals()") is False
    assert manager.execute_step(session_id, "df['usable_after_interrupt'] = 1")["success"]

def test_cancel_before_execution_start_applies_once_and_does_not_leak(manager, sample_csv):
    session_id, _ = manager.create_session(sample_csv, "target")
    cancel = manager.interrupt_session(session_id)
    assert cancel["cancelled"] is False

    result = manager.execute_step(session_id, "df['should_not_run'] = 1")

    assert result["success"] is False
    assert result["error_code"] == "EXECUTION_CANCELLED"
    assert result["rollback"] == {"df_restored": True, "artifacts_restored": True}
    assert "should_not_run" not in manager.get_df_state(session_id)["columns"]
    assert manager.execute_step(session_id, "df['after_pending_cancel'] = 1")["success"]

def test_cancel_after_cell_reply_restores_checkpoint_and_clears_flag(
    manager, sample_csv, monkeypatch
):
    session_id, _ = manager.create_session(sample_csv, "target")
    assert manager.execute_step(session_id, "df['before_cancel'] = 1")["success"]
    adapter = manager.sessions[session_id]
    cancel_holder = {}
    original_validate = adapter._validate_dataframe
    monkeypatch.setattr(adapter, "interrupt", lambda: None)

    def validate_while_cancel_arrives():
        cancel_thread = threading.Thread(
            target=lambda: cancel_holder.setdefault("result", manager.interrupt_session(session_id))
        )
        cancel_thread.start()
        deadline = time.monotonic() + 2
        while not adapter._is_cancel_requested() and time.monotonic() < deadline:
            time.sleep(0.01)
        original_validate()
        cancel_thread.join(timeout=10)

    monkeypatch.setattr(adapter, "_validate_dataframe", validate_while_cancel_arrives)
    result = manager.execute_step(session_id, "df['late_cancel'] = 1")

    assert result["success"] is False
    assert result["error_code"] == "EXECUTION_CANCELLED"
    assert result["rollback"] == {"df_restored": True, "artifacts_restored": True}
    assert cancel_holder["result"]["error_code"] == "EXECUTION_CANCELLED"
    state = manager.get_df_state(session_id)
    assert "before_cancel" in state["columns"]
    assert "late_cancel" not in state["columns"]

    monkeypatch.setattr(adapter, "_validate_dataframe", original_validate)
    assert manager.execute_step(session_id, "df['after_late_cancel'] = 1")["success"]

def test_training_step_types_use_training_timeout(sample_csv, monkeypatch):
    policy = ExecutionPolicy(
        cell_timeout_seconds=7,
        training_timeout_seconds=300,
        interrupt_grace_seconds=5,
        max_live_kernels=3,
    )
    manager = SessionManager(execution_policy=policy, start_cleanup_thread=False)
    try:
        session_id, _ = manager.create_session(sample_csv, "target")
        adapter = manager.sessions[session_id]
        captured = []
        original_run = adapter._run_trusted

        def record_timeout(code, timeout=30, user_expressions=None, abort_check=None):
            captured.append(timeout)
            return original_run(code, timeout, user_expressions=user_expressions, abort_check=abort_check)

        monkeypatch.setattr(adapter, "_run_trusted", record_timeout)
        assert manager.execute_step(session_id, "df['cell_timeout'] = 1", step_type="scaling")["success"]
        assert 7 in captured
        captured.clear()
        assert manager.execute_step(
            session_id, "df['training_timeout'] = 1", step_type="model_comparison"
        )["success"]
        assert 300 in captured
        for step_type in ("training", "model_training", "hyperparameter_tuning"):
            assert adapter._timeout_seconds(step_type) == 300
        assert adapter._timeout_seconds("preprocessing") == 7
    finally:
        manager.shutdown()

def test_cancel_falls_back_to_restart_and_replay_when_kernel_ignores_interrupt(
    sample_csv, monkeypatch
):
    policy = ExecutionPolicy(
        cell_timeout_seconds=30,
        training_timeout_seconds=300,
        interrupt_grace_seconds=1,
        max_live_kernels=3,
    )
    manager = SessionManager(execution_policy=policy, start_cleanup_thread=False)
    try:
        session_id, _ = manager.create_session(sample_csv, "target")
        assert manager.execute_step(session_id, "df['before_cancel'] = 1")["success"]
        adapter = manager.sessions[session_id]
        monkeypatch.setattr(adapter, "interrupt", lambda: None)
        adapter._active_execution_started.clear()
        result_holder = {}
        worker = threading.Thread(
            target=lambda: result_holder.setdefault(
                "result",
                manager.execute_step(
                    session_id,
                    "df['partial_restart'] = 1\nwhile True:\n    pass",
                ),
            ),
        )
        worker.start()
        assert adapter._active_execution_started.wait(timeout=5)
        cancel = manager.interrupt_session(session_id)
        worker.join(timeout=20)
        assert not worker.is_alive()
        result = result_holder["result"]
        assert result["error_code"] == "EXECUTION_CANCELLED"
        assert cancel["error_code"] == "EXECUTION_CANCELLED"
        assert result["kernel_action"] == "restarted"
        assert result["rollback"] == {"df_restored": True, "artifacts_restored": True}
        state = manager.get_df_state(session_id)
        assert "before_cancel" in state["columns"]
        assert "partial_restart" not in state["columns"]
        assert manager.execute_step(session_id, "df['after_restart'] = 1")["success"]
    finally:
        manager.shutdown()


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
