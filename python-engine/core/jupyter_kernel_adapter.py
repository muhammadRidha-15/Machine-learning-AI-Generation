"""Jupyter-backed stateful execution adapter.

Only this module knows about ``jupyter_client``. It keeps one kernel process
and its connection material private to one live session.
"""

from __future__ import annotations

import base64
from io import StringIO
import json
import shutil
import tempfile
import time
from datetime import datetime
from pathlib import Path
from queue import Empty
from typing import Any, Optional

import pandas as pd

from jupyter_client.manager import KernelManager

from .execution_policy import ExecutionPolicy
from .jupyter_observability import log_kernel_event
from .jupyter_runtime import get_runtime_env
from .profiling import build_profile


class JupyterKernelAdapter:
    """Own one ``ipykernel`` child process for a stateful session."""

    _RESULT_PREFIX = "__MLFLOW_RESULT__:"

    def __init__(
        self,
        session_id: str,
        csv_path: str,
        target_column: Optional[str] = None,
        startup_timeout: int = 30,
        policy: Optional[ExecutionPolicy] = None,
    ) -> None:
        self.session_id = session_id
        self.csv_path = csv_path
        self.target_column = target_column
        self.last_activity = datetime.now()
        self._runtime_dir = Path(tempfile.mkdtemp(prefix=f"mlflow-kernel-{session_id}-"))
        self._manager: Any = None
        self._client: Any = None
        self._closed = False
        self._successful_code: list[str] = []
        self._policy = policy or ExecutionPolicy.from_environment()
        self._state = "starting"
        self._start(startup_timeout)

    @property
    def pid(self) -> Optional[int]:
        provisioner = getattr(self._manager, "provisioner", None)
        pid = getattr(provisioner, "pid", None)
        return int(pid) if pid else None

    def _start(self, startup_timeout: int, replay_code: tuple[str, ...] = ()) -> None:
        try:
            self._manager = KernelManager(connection_file=str(self._runtime_dir / "kernel.json"))
            self._manager.start_kernel(
                env=get_runtime_env(), extra_arguments=["--IPKernelApp.ip=127.0.0.1"]
            )
            log_kernel_event("kernel_created", self.session_id)
            self._client = self._manager.client()
            self._client.start_channels()
            self._client.wait_for_ready(timeout=startup_timeout)
            connection_ip = self._manager.get_connection_info().get("ip")
            if connection_ip not in {"127.0.0.1", "::1", "localhost"}:
                raise RuntimeError("KERNEL_START_FAILED: Kernel did not bind to local runtime")
            self._run_trusted(
                "import pandas as pd\nimport numpy as np\n"
                f"df = pd.read_csv({self.csv_path!r})\n"
                f"target_column = {self.target_column!r}\n"
                "target_col = target_column\nfeature_cols = list(df.columns)\n"
            )
            for code in replay_code:
                _, stderr, _, reply = self._run_trusted(code, timeout=90)
                if reply.get("status") != "ok":
                    raise RuntimeError(stderr or "REPLAY_FAILED: A previous session step could not be replayed")
            self._state = "ready"
            log_kernel_event("kernel_ready", self.session_id)
        except RuntimeError as error:
            self.shutdown()
            if str(error).startswith("REPLAY_FAILED:"):
                raise
            raise RuntimeError("KERNEL_START_FAILED: Jupyter kernel could not start") from error
        except Exception as error:
            self.shutdown()
            raise RuntimeError("KERNEL_START_FAILED: Jupyter kernel could not start") from error

    def _ensure_live(self) -> None:
        if self._closed or self._manager is None or not self._manager.is_alive():
            self._state = "failed"
            raise RuntimeError("KERNEL_UNAVAILABLE: Jupyter kernel is not running")

    def _drain_execution(self, message_id: str, timeout: int) -> tuple[str, str, list[str], dict[str, Any]]:
        self._ensure_live()
        stdout: list[str] = []
        stderr: list[str] = []
        plots: list[str] = []
        deadline = time.monotonic() + timeout
        while True:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise TimeoutError("EXECUTION_TIMEOUT: Step exceeded its execution limit")
            try:
                message = self._client.get_iopub_msg(timeout=min(remaining, 1))
            except Empty:
                continue
            if message.get("parent_header", {}).get("msg_id") != message_id:
                continue
            message_type = message.get("msg_type")
            content = message.get("content", {})
            if message_type == "stream":
                (stderr if content.get("name") == "stderr" else stdout).append(content.get("text", ""))
            elif message_type == "error":
                stderr.extend(content.get("traceback", []))
            elif message_type in {"display_data", "execute_result"}:
                png = content.get("data", {}).get("image/png")
                if png:
                    plots.append(f"data:image/png;base64,{png}")
            elif message_type == "status" and content.get("execution_state") == "idle":
                break
        remaining = max(0.1, deadline - time.monotonic())
        reply = self._client.get_shell_msg(timeout=remaining)
        while reply.get("parent_header", {}).get("msg_id") != message_id:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise TimeoutError("EXECUTION_TIMEOUT: Kernel reply was not received")
            reply = self._client.get_shell_msg(timeout=remaining)
        return "".join(stdout), "\n".join(stderr), plots, reply.get("content", {})

    def _run_trusted(self, code: str, timeout: int = 30) -> tuple[str, str, list[str], dict[str, Any]]:
        self._ensure_live()
        message_id = self._client.execute(code, allow_stdin=False, stop_on_error=True)
        return self._drain_execution(message_id, timeout)

    def _wait_for_idle(self, grace_seconds: int) -> bool:
        """Wait only for the active kernel to become idle after an interrupt."""
        deadline = time.monotonic() + grace_seconds
        while time.monotonic() < deadline:
            try:
                message = self._client.get_iopub_msg(timeout=min(1, deadline - time.monotonic()))
            except Empty:
                continue
            if message.get("msg_type") == "status" and message.get("content", {}).get("execution_state") == "idle":
                return True
        return False

    def _recover_timeout(self) -> str:
        """Interrupt a timed-out cell, then restart only if it remains stuck."""
        log_kernel_event("interrupt_requested", self.session_id, outcome="timeout")
        try:
            self.interrupt()
            if self._wait_for_idle(self._policy.interrupt_grace_seconds):
                return "interrupted"
        except Exception:
            pass
        try:
            self.restart()
            log_kernel_event("kernel_restarted", self.session_id, outcome="timeout")
            return "restarted"
        except Exception:
            self._state = "failed"
            log_kernel_event("kernel_restart_failed", self.session_id, outcome="timeout")
            return "failed"

    def _read_json(self, expression: str) -> Any:
        code = (
            "import base64, json\n"
            f"_mlflow_value = ({expression})\n"
            "print('" + self._RESULT_PREFIX + "' + base64.b64encode("
            "json.dumps(_mlflow_value, default=str).encode('utf-8')).decode('ascii'))"
        )
        stdout, stderr, _, reply = self._run_trusted(code)
        if reply.get("status") != "ok" or stderr:
            raise RuntimeError(stderr or "KERNEL_UNAVAILABLE: Unable to read kernel state")
        for line in stdout.splitlines():
            if line.startswith(self._RESULT_PREFIX):
                return json.loads(base64.b64decode(line[len(self._RESULT_PREFIX):]).decode("utf-8"))
        raise RuntimeError("KERNEL_UNAVAILABLE: Kernel did not return state")

    def execute(self, code: str) -> dict[str, Any]:
        self.last_activity = datetime.now()
        started = time.monotonic()
        log_kernel_event("execution_started", self.session_id)
        try:
            self._run_trusted("__mlflow_df_checkpoint = df.copy(deep=True)")
            stdout, stderr, plots, reply = self._run_trusted(code, timeout=self._policy.cell_timeout_seconds)
        except TimeoutError as error:
            action = self._recover_timeout()
            if action == "interrupted":
                self._restore_checkpoint()
            message = "Step exceeded its execution limit."
            if action == "restarted":
                message += " Kernel was restarted and previous successful steps were restored."
            elif action == "failed":
                message += " Kernel recovery failed; restart this session before retrying."
            log_kernel_event("execution_failed", self.session_id, duration_ms=int((time.monotonic() - started) * 1000), outcome="EXECUTION_TIMEOUT")
            return {
                "success": False, "stdout": "", "stderr": message,
                "execution_time_ms": self._policy.cell_timeout_seconds * 1000, "plots": [],
                "error_code": "EXECUTION_TIMEOUT", "kernel_action": action,
            }
        except RuntimeError as error:
            # A dead kernel leaves connection material behind unless channels and
            # the private runtime directory are explicitly released here.
            self.shutdown()
            self._restore_checkpoint()
            log_kernel_event("execution_failed", self.session_id, outcome="KERNEL_UNAVAILABLE")
            return {"success": False, "stdout": "", "stderr": str(error), "execution_time_ms": 0, "plots": [], "error_code": "KERNEL_UNAVAILABLE"}
        duration_ms = int((time.monotonic() - started) * 1000)
        success = reply.get("status") == "ok"
        if not success:
            self._restore_checkpoint()
        elif self.target_column and self.target_column not in self._read_json("list(df.columns)"):
            self._restore_checkpoint()
            return {"success": False, "stdout": stdout, "stderr": f"SAFETY NET: Target column '{self.target_column}' was dropped by this step.", "execution_time_ms": duration_ms, "plots": plots}
        if success:
            self._successful_code.append(code)
            log_kernel_event("execution_finished", self.session_id, duration_ms=duration_ms, outcome="ok")
        else:
            log_kernel_event("execution_failed", self.session_id, duration_ms=duration_ms, outcome="EXECUTION_FAILED")
        return {"success": success, "stdout": stdout, "stderr": stderr, "execution_time_ms": duration_ms, "plots": plots}

    def _restore_checkpoint(self) -> None:
        try:
            self._run_trusted("df = __mlflow_df_checkpoint.copy(deep=True)")
        except RuntimeError:
            # A dead kernel cannot be rolled back in-process; SessionManager
            # exposes it as unavailable and callers can deliberately restart.
            pass

    def set_target_column(self, target_column: Optional[str]) -> None:
        self.target_column = target_column
        self._run_trusted(f"target_column = {target_column!r}\ntarget_col = target_column")

    def get_metadata(self) -> Optional[dict[str, Any]]:
        try:
            payload = self._read_json("df.to_json(orient='split')")
            return build_profile(pd.read_json(StringIO(payload), orient="split"))
        except Exception:
            return None

    def get_preview(self, limit: int = 10, offset: int = 0, df_name: str = "df") -> Optional[dict[str, Any]]:
        if df_name != "df":
            return None
        try:
            expression = (
                "{'shape': [int(df.shape[0]), int(df.shape[1])], 'columns': [str(c) for c in df.columns], "
                "'dtypes': {str(k): str(v) for k, v in df.dtypes.items()}, "
                f"'total_rows': int(df.shape[0]), 'total_columns': int(df.shape[1]), 'limit': {limit}, 'offset': {offset}, "
                f"'data': df.iloc[{offset}:{offset + limit}].fillna('').astype(str).to_dict(orient='records')}}"
            )
            return self._read_json(expression)
        except Exception:
            return None

    def export_csv(self, output_path: str) -> str:
        self._run_trusted(f"df.to_csv({output_path!r}, index=False)")
        return output_path

    def interrupt(self) -> None:
        if not self._closed and self._manager is not None and self._manager.is_alive():
            self._manager.interrupt_kernel()

    def restart(self) -> None:
        replay_code = tuple(self._successful_code)
        self.shutdown()
        self._closed = False
        self._runtime_dir = Path(tempfile.mkdtemp(prefix=f"mlflow-kernel-{self.session_id}-"))
        self._start(30, replay_code)
        log_kernel_event("kernel_restarted", self.session_id, outcome="manual_or_recovery")

    def reset(self) -> None:
        self._successful_code.clear()
        self.restart()

    def shutdown(self) -> None:
        if self._closed:
            return
        self._closed = True
        try:
            if self._client is not None:
                self._client.stop_channels()
            if self._manager is not None and self._manager.is_alive():
                self._manager.shutdown_kernel(now=True)
        finally:
            self._client = None
            self._manager = None
            shutil.rmtree(self._runtime_dir, ignore_errors=True)
            log_kernel_event("kernel_shutdown", self.session_id)

    def health(self) -> dict[str, Any]:
        alive = bool(self._manager and not self._closed and self._manager.is_alive())
        status = "failed" if self._state == "failed" else ("ready" if alive else "dead")
        return {"status": status, "mode": "jupyter", "pid": self.pid}
