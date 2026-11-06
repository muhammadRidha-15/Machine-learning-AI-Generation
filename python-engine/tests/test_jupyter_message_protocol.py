"""StepCard-compatible Jupyter execution output coverage (TASK-157)."""

import base64
import os
import sys

import pandas as pd
import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from core.jupyter_runtime import check_jupyter_runtime
from core.jupyter_message_collector import JupyterMessageCollector
from core.session_manager import SessionManager


pytestmark = pytest.mark.skipif(
    not check_jupyter_runtime().ready,
    reason="Jupyter runtime dependencies are unavailable",
)


def test_user_expression_reply_stays_outside_bounded_display_output():
    request_id = "metadata-request"
    internal_json = '{"shape": [24000, 4]}'

    class FakeClient:
        def get_iopub_msg(self, timeout):
            return {
                "parent_header": {"msg_id": request_id},
                "msg_type": "status",
                "content": {"execution_state": "idle"},
            }

        def get_shell_msg(self, timeout):
            return {
                "parent_header": {"msg_id": request_id},
                "content": {
                    "status": "ok",
                    "user_expressions": {
                        "__mlflow_internal_value": {
                            "status": "ok",
                            "data": {"text/plain": repr(internal_json)},
                        }
                    },
                },
            }

    output, reply = JupyterMessageCollector(FakeClient()).collect(request_id, timeout=1)

    assert output["stdout"] == ""
    assert output["stderr"] == ""
    assert "__mlflow_internal_value" not in str(output)
    assert reply["user_expressions"]["__mlflow_internal_value"]["data"]["text/plain"] == repr(internal_json)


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


def test_sequential_requests_only_return_their_own_stdout(manager, sample_csv):
    session_id, _ = manager.create_session(sample_csv)

    first = manager.execute_step(session_id, "print('first-request-only')")
    second = manager.execute_step(session_id, "print('second-request-only')")

    assert "first-request-only" in first["stdout"]
    assert "second-request-only" not in first["stdout"]
    assert "second-request-only" in second["stdout"]
    assert "first-request-only" not in second["stdout"]
    assert second["execution_output"]["diagnostics"]["states"] == ["busy", "idle"]
    assert isinstance(second["execution_output"]["diagnostics"]["execution_count"], int)


def test_stream_warning_and_exception_have_distinct_structured_output(manager, sample_csv):
    session_id, _ = manager.create_session(sample_csv)

    warning = manager.execute_step(session_id, "import warnings\nwarnings.warn('watch-this-warning')")
    failure = manager.execute_step(session_id, "raise ValueError('expected protocol failure')")

    assert warning["success"] is True
    assert "watch-this-warning" in warning["stderr"]
    assert warning["execution_output"]["error"] is None
    assert failure["success"] is False
    assert failure["execution_output"]["error"]["exception_name"] == "ValueError"
    assert "expected protocol failure" in failure["execution_output"]["error"]["traceback"]
    assert "Traceback" in failure["stderr"]


def test_dataframe_result_becomes_preview_and_matplotlib_becomes_plot(manager, sample_csv):
    session_id, _ = manager.create_session(sample_csv)

    dataframe = manager.execute_step(session_id, "df")
    plot = manager.execute_step(
        session_id,
        "import matplotlib.pyplot as plt\nplt.plot([1, 2], [3, 4])\nplt.show()",
    )

    assert dataframe["success"] is True
    assert "feature" in dataframe["execution_output"]["preview"]
    assert plot["success"] is True
    assert plot["plots"]
    assert plot["plots"][0].startswith("data:image/png;base64,")
    assert any(item["mime_type"] == "image/png" for item in plot["execution_output"]["displays"])


def test_invalid_or_oversized_display_is_discarded_without_failing_the_step():
    from core.jupyter_message_collector import JupyterMessageNormalizer

    normalizer = JupyterMessageNormalizer(max_total_bytes=32, max_display_bytes=16)
    normalizer.consume({
        "msg_type": "display_data",
        "content": {"data": {"image/png": "not-base64"}},
    })
    normalizer.consume({
        "msg_type": "display_data",
        "content": {"data": {"image/png": base64.b64encode(b"x" * 32).decode("ascii")}},
    })
    normalizer.consume({
        "msg_type": "display_data",
        "content": {"data": {"text/plain": "x" * 64}},
    })

    output = normalizer.to_dict()
    assert output["displays"] == [{"mime_type": "text/plain", "data": "x" * 16, "is_base64": False}]
    assert output["diagnostics"]["discarded_display_count"] == 2
    assert output["diagnostics"]["truncated"] is True


def test_traceback_paths_are_sanitized_before_leaving_the_sidecar():
    from core.jupyter_message_collector import JupyterMessageNormalizer

    normalizer = JupyterMessageNormalizer()
    normalizer.consume({
        "msg_type": "error",
        "content": {
            "ename": "ValueError",
            "evalue": "bad value",
            "traceback": ['File "C:\\Users\\Alice\\secret.py", line 1', "ValueError: bad value"],
        },
    })

    traceback = normalizer.to_dict()["error"]["traceback"]
    assert "C:\\Users" not in traceback
    assert '<user-code>' in traceback
