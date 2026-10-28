"""FastAPI contract regression coverage for Jupyter-backed sessions."""

import os
import sys

import pandas as pd
import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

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
