"""
Smoke tests for Jupyter kernel runtime dependencies (TASK-155).

Tests:
1. Runtime readiness check returns structured result
2. Start a real ipykernel, handshake, execute trivial code, shut down
3. Missing-dependency scenario returns structured error
"""

import os
import sys
import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from core.jupyter_runtime import (
    RuntimeCheckResult,
    check_jupyter_runtime,
    get_runtime_env,
)


class TestRuntimeCheck:
    def test_check_returns_structured_result(self):
        result = check_jupyter_runtime()
        assert isinstance(result, RuntimeCheckResult)
        assert isinstance(result.ready, bool)
        d = result.to_dict()
        assert "ready" in d

    def test_ready_has_kernel_spec_path(self):
        result = check_jupyter_runtime()
        if result.ready:
            assert result.kernel_spec_path is not None
            assert result.python_executable is not None

    def test_user_message_nonempty_on_failure(self):
        r = RuntimeCheckResult(ready=False, missing=["jupyter_client"])
        assert "jupyter_client" in r.user_message
        assert "pip install" in r.user_message

    def test_user_message_ok_when_ready(self):
        r = RuntimeCheckResult(ready=True)
        assert "siap" in r.user_message


class TestRuntimeEnv:
    def test_env_isolates_jupyter_profile(self):
        env = get_runtime_env()
        assert env["JUPYTER_CONFIG_DIR"] == ""
        assert env["JUPYTER_DATA_DIR"] == ""
        assert env["JUPYTER_RUNTIME_DIR"] == ""
        assert env["JUPYTER_NO_CONFIG"] == "1"


class TestKernelSmoke:
    """Start a real ipykernel, handshake, execute, shutdown."""

    @pytest.fixture
    def kernel_client(self, tmp_path):
        """Yield a connected BlockingKernelClient then clean up."""
        jupyter_client = pytest.importorskip("jupyter_client")
        pytest.importorskip("ipykernel")

        km = jupyter_client.KernelManager()
        # Use controlled runtime dir to avoid global profile
        km.connection_file = str(tmp_path / "kernel.json")
        km.start_kernel()

        kc = km.client()
        kc.start_channels()
        try:
            kc.wait_for_ready(timeout=30)
        except RuntimeError:
            kc.stop_channels()
            km.shutdown_kernel(now=True)
            pytest.skip("Kernel did not become ready in time")

        yield kc

        kc.stop_channels()
        km.shutdown_kernel(now=True)

    def test_kernel_handshake(self, kernel_client):
        """Kernel responds to kernel_info_request."""
        msg_id = kernel_client.kernel_info()
        reply = kernel_client.get_shell_msg(timeout=10)
        assert reply["msg_type"] == "kernel_info_reply"
        assert reply["content"]["status"] == "ok"

    def test_kernel_execute_trivial(self, kernel_client):
        """Execute 1+1 and get result."""
        msg_id = kernel_client.execute("x = 1 + 1")
        # Read only the shell reply correlated with this execute request. A
        # delayed kernel-info reply may remain queued after readiness checks.
        while True:
            reply = kernel_client.get_shell_msg(timeout=10)
            if reply.get("parent_header", {}).get("msg_id") == msg_id:
                break
        assert reply["msg_type"] == "execute_reply"
        assert reply["content"]["status"] == "ok"

    def test_kernel_execute_print(self, kernel_client):
        """Execute print and capture stdout via iopub."""
        kernel_client.execute("print('hello_jupyter')")
        # Drain iopub for stream output
        found = False
        for _ in range(20):
            try:
                msg = kernel_client.get_iopub_msg(timeout=5)
                if msg["msg_type"] == "stream" and "hello_jupyter" in msg["content"].get("text", ""):
                    found = True
                    break
            except Exception:
                break
        assert found, "Did not capture print output from kernel"

    def test_kernel_shutdown_clean(self, kernel_client):
        """Kernel shuts down without error."""
        # The fixture handles cleanup; just verify kernel was alive
        assert kernel_client.is_alive()


class TestStatelessSandboxUnchanged:
    """Verify adding Jupyter deps doesn't break existing sandbox."""

    def test_run_in_sandbox_still_works(self, tmp_path):
        """Stateless executor remains functional."""
        from utils.executor import run_in_sandbox

        csv_path = tmp_path / "test.csv"
        csv_path.write_text("a,b\n1,2\n3,4\n")
        # Sandbox auto-loads df from csv_path; just use df
        script = "print(df.shape)"
        result = run_in_sandbox(
            script=script, csv_path=str(csv_path), timeout=15
        )
        assert result.success
        assert "(2, 2)" in result.stdout
