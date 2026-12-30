"""FastAPI contract regression coverage for Jupyter-backed sessions."""

import os
import sys
import threading

import pandas as pd
import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from core.engine import execution_engine
from core.jupyter_runtime import check_jupyter_runtime
from main import app
from models.session_schemas import ExecuteStepResponse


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
def client():
    with TestClient(app) as test_client:
        yield test_client


def test_session_routes_keep_schema_isolation_rollback_reset_and_cleanup(client, sample_csv):
    first = client.post("/session/create", json={"csv_path": sample_csv, "target_column": "target"})
    second = client.post("/session/create", json={"csv_path": sample_csv, "target_column": "target"})
    assert first.status_code == 200
    assert second.status_code == 200

    first_id = first.json()["session_id"]
    second_id = second.json()["session_id"]
    try:
        executed = client.post(
            f"/session/{first_id}/execute",
            json={"code": "df['first_only'] = df['feature'] * 2\nprint('first session')"},
        )
        assert executed.status_code == 200
        execution = ExecuteStepResponse.model_validate(executed.json())
        assert execution.success is True
        assert execution.execution_output is not None
        assert "first session" in execution.stdout

        first_state = client.get(f"/session/{first_id}/state")
        second_state = client.get(f"/session/{second_id}/state")
        assert "first_only" in first_state.json()["columns"]
        assert "first_only" not in second_state.json()["columns"]

        validation = client.post(
            f"/session/{first_id}/execute",
            json={"code": "import os\nos.system('echo forbidden')"},
        )
        assert validation.status_code == 200
        assert validation.json()["error_code"] == "VALIDATION_FAILED"

        failed = client.post(
            f"/session/{first_id}/execute",
            json={"code": "df['must_rollback'] = 1\nraise RuntimeError('intentional failure')"},
        )
        assert failed.status_code == 200
        assert failed.json()["success"] is False
        assert failed.json()["error_code"] == "EXECUTION_FAILED"
        assert failed.json()["rollback"] == {"df_restored": True, "artifacts_restored": True}

        reset = client.post(f"/session/{first_id}/reset")
        assert reset.status_code == 200
        assert reset.json()["profile"]["columns"] == ["feature", "target"]

        ended = client.delete(f"/session/{first_id}")
        assert ended.status_code == 200
        assert ended.json()["success"] is True
        assert client.get(f"/session/{first_id}/health").status_code == 404
    finally:
        client.delete(f"/session/{first_id}")
        client.delete(f"/session/{second_id}")


def test_interrupt_endpoint_cancels_running_kernel_and_restores_checkpoint(client, sample_csv):
    created = client.post("/session/create", json={"csv_path": sample_csv, "target_column": "target"})
    assert created.status_code == 200
    session_id = created.json()["session_id"]
    holder = {}
    try:
        def run_slow_cell():
            holder["result"] = execution_engine.execute_session_step(
                session_id,
                "df['partial_cancel'] = 1\nwhile True:\n    pass",
                None,
                "model_comparison",
            )

        adapter = execution_engine.session_manager.sessions[session_id]
        adapter._active_execution_started.clear()
        worker = threading.Thread(target=run_slow_cell)
        worker.start()
        assert adapter._active_execution_started.wait(timeout=10)
        interrupted = client.post(f"/session/{session_id}/interrupt")
        worker.join(timeout=20)
        assert interrupted.status_code == 200
        assert interrupted.json()["error_code"] == "EXECUTION_CANCELLED"
        assert not worker.is_alive()
        payload = holder["result"]
        assert payload["success"] is False
        assert payload["error_code"] == "EXECUTION_CANCELLED"
        assert payload["rollback"] == {"df_restored": True, "artifacts_restored": True}
        assert "partial_cancel" not in client.get(f"/session/{session_id}/state").json()["columns"]

        recovered = client.post(
            f"/session/{session_id}/execute",
            json={"code": "df['after_cancel'] = 1", "step_type": "scaling"},
        )
        assert recovered.status_code == 200
        assert recovered.json()["success"] is True
        assert recovered.json()["new_profile"]["dtypes"]["after_cancel"] == "int64"
    finally:
        client.delete(f"/session/{session_id}")

def test_large_dataframe_profile_uses_internal_transport_and_keeps_output_bounded(client, sample_csv):
    transport_probe = pd.DataFrame({
        "scaled_value": pd.Series(range(24000), dtype="float64"),
        "category": [None if i == 1 else f"category-{i:05d}-" + "x" * 96 for i in range(24000)],
        "target": [i % 2 for i in range(24000)],
        "split_set": ["train" if i % 5 else "test" for i in range(24000)],
    })
    old_transport_payload = transport_probe.to_json(orient="split")
    assert old_transport_payload is not None
    assert len(old_transport_payload.encode("utf-8")) > 2_000_000

    created = client.post("/session/create", json={"csv_path": sample_csv})
    assert created.status_code == 200
    session_id = created.json()["session_id"]
    try:
        scaled = client.post(
            f"/session/{session_id}/execute",
            json={
                "code": (
                    "df = pd.DataFrame({"
                    "'scaled_value': np.linspace(-3.5, 3.5, 24000), "
                    "'category': [None if i == 1 else f'category-{i:05d}-' + 'x' * 96 for i in range(24000)], "
                    "'target': [i % 2 for i in range(24000)], "
                    "'split_set': ['train' if i % 5 else 'test' for i in range(24000)]"
                    "})\n"
                    "print('u' * 1050000)"
                )
            },
        )

        assert scaled.status_code == 200
        result = scaled.json()
        assert result["success"] is True
        assert result["execution_output"]["diagnostics"]["truncated"] is True
        assert len(result["stdout"].encode("utf-8")) <= 1_000_000

        next_step = client.post(
            f"/session/{session_id}/execute",
            json={"code": "df['next_step'] = df['scaled_value'] * 2\nprint('next-step-ok')"},
        )
        assert next_step.status_code == 200
        assert next_step.json()["success"] is True
        assert "next-step-ok" in next_step.json()["stdout"]

        profile = next_step.json()["new_profile"]
        assert profile["shape"] == [24000, 5]
        assert profile["dtypes"]["scaled_value"] == "float64"
        assert profile["unique_counts"]["category"] == 23999
        assert profile["missing_values"]["category"] == 1
        assert profile["target_candidates"] == ["target", "category"]
        assert profile["sample"][0]["split_set"] == "test"
    finally:
        client.delete(f"/session/{session_id}")


def test_profile_failure_is_diagnostic_and_restores_dataframe(client, sample_csv):
    created = client.post("/session/create", json={"csv_path": sample_csv})
    assert created.status_code == 200
    session_id = created.json()["session_id"]
    try:
        failed = client.post(
            f"/session/{session_id}/execute",
            json={"code": "df['feature'] = [[1], [2], [3]]"},
        )
        assert failed.status_code == 200
        failure = failed.json()
        assert failure["success"] is False
        assert failure["error_code"] == "EXECUTION_FAILED"
        assert "PROFILE_FAILED" in failure["stderr"]
        assert "TypeError" in failure["stderr"]
        assert failure["rollback"]["df_restored"] is True

        recovered = client.post(
            f"/session/{session_id}/execute",
            json={"code": "df['after_rollback'] = df['feature'] * 2"},
        )
        assert recovered.status_code == 200
        assert recovered.json()["success"] is True
        assert recovered.json()["new_profile"]["dtypes"]["feature"] == "int64"
    finally:
        client.delete(f"/session/{session_id}")
