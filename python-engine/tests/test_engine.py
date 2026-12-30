"""
Tests for core/engine.py — the deep ExecutionEngine module.

Seams under test:
- create_session(csv_path) -> Tuple[session_id, profile]
- execute_session_step(session_id, code) -> dict
- execute_sandbox_step(script, csv_path, timeout) -> dict
- get_session_metadata(session_id) -> dict | None
- export_session_dataset(session_id, dest_path) -> str
- end_session(session_id) -> bool
"""

import os
import sys
import tempfile
import pandas as pd
import pytest

# Ensure python-engine root is in sys.path
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from core.engine import ExecutionEngine
from core.session_manager import SessionManager


@pytest.fixture
def sample_csv(tmp_path):
    """Create temporary CSV file for testing."""
    csv_file = tmp_path / "test_data.csv"
    df = pd.DataFrame({
        "age": [20, 25, 30, 35, 40],
        "score": [80.5, 90.0, 75.5, 88.0, 92.5],
        "target": ["yes", "no", "yes", "no", "yes"],
    })
    df.to_csv(csv_file, index=False)
    return str(csv_file)


@pytest.fixture
def engine():
    """Create fresh ExecutionEngine with isolated SessionManager."""
    manager = SessionManager(idle_timeout_minutes=5)
    return ExecutionEngine(manager=manager)


def test_engine_create_session(engine, sample_csv):
    session_id, profile = engine.create_session(sample_csv)
    assert isinstance(session_id, str)
    assert len(session_id) > 0
    assert profile is not None
    assert profile["shape"] == [5, 3]
    assert "age" in profile["columns"]


def test_engine_execute_session_step_success(engine, sample_csv):
    session_id, _ = engine.create_session(sample_csv)
    code = "df['age_doubled'] = df['age'] * 2\nprint('Computed age_doubled')"

    result = engine.execute_session_step(session_id, code)
    assert result["success"] is True
    assert "Computed age_doubled" in result["stdout"]
    assert result["new_profile"] is not None
    assert "age_doubled" in result["new_profile"]["columns"]
    assert result["new_profile"]["shape"] == [5, 4]
    assert result["runtime_summary"] is not None
    assert result["runtime_summary"]["shape"] == [5, 4]
    assert result["runtime_summary"]["estimated"] is False
    assert "age_doubled" in result["runtime_summary"]["head"][0]


def test_engine_runtime_summary_is_null_on_failed_execution(engine, sample_csv):
    session_id, _ = engine.create_session(sample_csv)

    result = engine.execute_session_step(session_id, "import os\nos.system('echo hacked')")
    assert result["success"] is False
    assert result["runtime_summary"] is None


def test_engine_normalizes_jupyter_recovery_without_adapter_details():
    result = ExecutionEngine._normalize_session_result({
        "success": False,
        "stdout": "",
        "stderr": "Execution timed out",
        "execution_time_ms": 1000,
        "error_code": "EXECUTION_TIMEOUT",
        "kernel_action": "restarted",
        "rollback": {"df": True},
    })

    assert result["recovery_action"] == "retry"
    assert result["rollback"] == {"df": True}
    assert "kernel_action" not in result


def test_engine_execute_session_step_unsafe(engine, sample_csv):
    session_id, _ = engine.create_session(sample_csv)
    unsafe_code = "import os\nos.system('echo hacked')"

    result = engine.execute_session_step(session_id, unsafe_code)
    assert result["success"] is False
    assert "Unsafe script" in result["stderr"]
    assert result["new_profile"] is None


def test_engine_get_session_metadata(engine, sample_csv):
    session_id, _ = engine.create_session(sample_csv)
    meta = engine.get_session_metadata(session_id)
    assert meta is not None
    assert meta["shape"] == [5, 3]

    # Non-existent session
    assert engine.get_session_metadata("non-existent-id") is None


def test_engine_export_session_dataset(engine, sample_csv, tmp_path):
    session_id, _ = engine.create_session(sample_csv)
    export_file = tmp_path / "exported.csv"

    exported_path = engine.export_session_dataset(session_id, str(export_file))
    assert os.path.exists(exported_path)
    exported_df = pd.read_csv(exported_path)
    assert exported_df.shape == (5, 3)


def test_engine_end_session(engine, sample_csv):
    session_id, _ = engine.create_session(sample_csv)
    assert engine.get_session_metadata(session_id) is not None

    ended = engine.end_session(session_id)
    assert ended is True
    assert engine.get_session_metadata(session_id) is None


def test_engine_execute_sandbox_step_success(engine, sample_csv):
    script = "df['score_scaled'] = df['score'] / 100.0\nprint('Sandbox executed')"
    result = engine.execute_sandbox_step(script=script, csv_path=sample_csv)

    assert result["success"] is True
    assert "Sandbox executed" in result["stdout"]
    assert result["output_csv_path"] is not None
    assert result["new_profile"] is not None
    assert "score_scaled" in result["new_profile"]["columns"]
    assert result["runtime_summary"] is not None
    assert result["runtime_summary"]["shape"] == result["new_profile"]["shape"]
    assert "score_scaled" in result["runtime_summary"]["columns"]


def test_engine_execute_sandbox_step_unsafe(engine, sample_csv):
    unsafe_script = "import subprocess\nsubprocess.run(['dir'])"
    result = engine.execute_sandbox_step(script=unsafe_script, csv_path=sample_csv)

    assert result["success"] is False
    assert "Unsafe script" in result["stderr"]
    assert result["output_csv_path"] is None


def test_engine_get_session_preview(engine, sample_csv):
    session_id, _ = engine.create_session(sample_csv)
    preview = engine.get_session_preview(session_id, limit=2, offset=0)
    assert preview is not None
    assert preview["total_rows"] == 5
    assert preview["total_columns"] == 3
    assert preview["limit"] == 2
    assert len(preview["data"]) == 2

    # Non-existent session
    assert engine.get_session_preview("non-existent-id") is None


def test_kernel_preview_handles_categorical_missing(engine, sample_csv):
    session_id, _ = engine.create_session(sample_csv)
    step = engine.execute_session_step(
        session_id,
        'df["sentimen"] = pd.Categorical(["positive", None, "negative", "positive", None])',
    )
    assert step["success"] is True

    preview = engine.get_session_preview(session_id, limit=5, offset=0)

    assert preview is not None
    assert preview["data"][0]["sentimen"] == "positive"
    assert preview["data"][1]["sentimen"] == ""


def test_session_router_preview_endpoint(sample_csv):
    from fastapi.testclient import TestClient
    from main import app

    client = TestClient(app)
    # Create session via endpoint
    resp = client.post("/session/create", json={"csv_path": sample_csv})
    assert resp.status_code == 200
    session_id = resp.json()["session_id"]

    # Get preview via endpoint
    prev_resp = client.get(f"/session/{session_id}/preview?limit=3&offset=1")
    assert prev_resp.status_code == 200
    data = prev_resp.json()
    assert data["total_rows"] == 5
    assert data["offset"] == 1
    assert [row["age"] for row in data["data"]] == ["25", "30", "35"]

    # Non-existent session preview
    err_resp = client.get("/session/non-existent-session-id/preview")
    assert err_resp.status_code == 404


def test_session_router_executes_jupyter_and_exposes_safe_recovery_contract(sample_csv):
    from fastapi.testclient import TestClient
    from main import app

    with TestClient(app) as client:
        created = client.post("/session/create", json={"csv_path": sample_csv})
        assert created.status_code == 200
        session_id = created.json()["session_id"]

        health = client.get(f"/session/{session_id}/health")
        assert health.status_code == 200
        assert "status" in health.json()

        executed = client.post(
            f"/session/{session_id}/execute",
            json={"code": "print('stateful-jupyter-contract')"},
        )
        payload = executed.json()
        assert executed.status_code == 200
        assert payload["success"] is True
        assert "stateful-jupyter-contract" in payload["stdout"]
        assert payload["execution_output"]["diagnostics"]
        assert "kernel_action" not in payload

        reset = client.post(f"/session/{session_id}/reset")
        assert reset.status_code == 200
        assert reset.json()["success"] is True
        assert reset.json()["message"] == "Kernel session reset to initial state"
        assert reset.json()["profile"]["shape"] == [5, 3]

        reused = client.post(
            f"/session/{session_id}/execute",
            json={"code": "print('session-reused-after-reset')"},
        )
        assert reused.status_code == 200
        assert reused.json()["success"] is True
        assert "session-reused-after-reset" in reused.json()["stdout"]

        ended = client.delete(f"/session/{session_id}")
        assert ended.status_code == 200
        assert ended.json()["success"] is True


def test_engine_custom_step_merges_and_concatenates_script_dataframes(engine, sample_csv):
    session_id, _ = engine.create_session(sample_csv)

    result = engine.execute_session_step(
        session_id,
        "import pandas as pd\n"
        "lookup = pd.DataFrame({'age': [25, 30], 'group': ['A', 'B']})\n"
        "df = pd.merge(df, lookup, on='age', how='inner')\n"
        "df = pd.concat([df, df], ignore_index=True)",
    )

    assert result["success"] is True
    assert result["new_profile"]["shape"] == [4, 4]
    assert "group" in result["new_profile"]["columns"]

    unsafe = engine.execute_session_step(session_id, "df = globals()['df']")
    assert unsafe["success"] is False
    assert "Unsafe script" in unsafe["stderr"]
