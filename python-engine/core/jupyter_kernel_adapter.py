"""Jupyter-backed stateful execution adapter.

Only this module knows about ``jupyter_client``. It keeps one kernel process
and its connection material private to one live session.
"""

from __future__ import annotations

import ast
import json
import shutil
import tempfile
import threading
import time
from datetime import datetime
from pathlib import Path
from queue import Empty
from typing import Any, Callable, Optional
from uuid import uuid4

import pandas as pd

from jupyter_client.manager import KernelManager

from .execution_policy import ExecutionPolicy
from .jupyter_observability import log_kernel_event
from .jupyter_runtime import get_runtime_env
from .jupyter_message_collector import ExecutionCancelled, JupyterMessageCollector
from .replay_manifest import ExecutionManifest, replayable_steps


class JupyterKernelAdapter:
    """Own one ``ipykernel`` child process for a stateful session."""

    _MAX_INTERNAL_RESULT_BYTES = 8 * 1024 * 1024
    _IN_MEMORY_CHECKPOINT_LIMIT_BYTES = 64 * 1024 * 1024
    _REGISTERED_ARTIFACTS = (
        "model", "X_train", "X_test", "y_train", "y_test", "feature_cols",
        "target_column", "target_col", "pipeline_descriptor", "metric_descriptor",
    )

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
        self._manifest = ExecutionManifest(csv_path, target_column)
        self._checkpoint_path: Optional[Path] = None
        self._checkpoint_strategy: Optional[str] = None
        self._policy = policy or ExecutionPolicy.from_environment()
        self._state = "starting"
        self._active_execution_started = threading.Event()
        self._track_execution_lifecycle = False
        self._execution_lock = threading.Lock()
        self._execution_active = False
        self._execution_committed = False
        self._cancel_requested = False
        self._cancel_abort_at: Optional[float] = None
        self._pending_cancel_until: Optional[float] = None
        self._execution_finished = threading.Event()
        self._execution_finished.set()
        self._last_cancel_result: Optional[dict[str, Any]] = None
        self._start(startup_timeout)

    @property
    def pid(self) -> Optional[int]:
        provisioner = getattr(self._manager, "provisioner", None)
        pid = getattr(provisioner, "pid", None)
        return int(pid) if pid else None

    def _start(self, startup_timeout: int) -> None:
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
                f"import sys as __mlflow_sys\n__mlflow_sys.path.insert(0, {str(Path(__file__).resolve().parents[1])!r})\n"
                "from core.profiling import build_profile as __mlflow_build_profile, to_string_records as __mlflow_to_string_records\n"
                "import core.data_labeling as __mlflow_data_labeling\n"
                "__mlflow_apply_threshold_labeling = __mlflow_data_labeling.apply_threshold_labeling\n"
                "__mlflow_apply_mapping_labeling = __mlflow_data_labeling.apply_mapping_labeling\n"
                "__mlflow_apply_keyword_labeling = __mlflow_data_labeling.apply_keyword_labeling\n"
                "__mlflow_apply_lexicon_labeling = __mlflow_data_labeling.apply_lexicon_labeling\n"
                "__mlflow_apply_existing_labels = __mlflow_data_labeling.apply_existing_labels\n"
                "__mlflow_evaluate_weak_labels = __mlflow_data_labeling.evaluate_weak_labels\n"
                "__mlflow_leakage_candidates = __mlflow_data_labeling.leakage_candidates\n"
                "import json\nimport pandas as pd\nimport numpy as np\n"
                "def __mlflow_internal_json(value):\n"
                "    payload = json.dumps(value, default=str, allow_nan=False)\n"
                f"    if len(payload.encode('utf-8')) > {self._MAX_INTERNAL_RESULT_BYTES}:\n"
                "        raise ValueError('PROFILE_TOO_LARGE: Internal result exceeded the configured limit')\n"
                "    return payload\n"
                f"df = pd.read_csv({self.csv_path!r})\n"
                f"target_column = {self.target_column!r}\n"
                "target_col = target_column\nfeature_cols = list(df.columns)\n"
            )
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

    _TRAINING_STEP_TYPES = frozenset({
        "training", "model_training", "model_comparison", "hyperparameter_tuning",
    })
    _FEATURE_STEP_TYPES = frozenset({
        "encoding", "categorical_encoding", "scaling", "scaling_normalization",
        "imputation", "missing_values", "feature_selection", "feature_engineering",
        "dimensionality_reduction", "class_balancing", "training", "model_training",
        "model_comparison", "hyperparameter_tuning", "evaluation", "model_evaluation",
        "train_test_data", "text_vectorization",
    })

    def _timeout_seconds(self, step_type: Optional[str]) -> int:
        if step_type in self._TRAINING_STEP_TYPES:
            return self._policy.training_timeout_seconds
        return self._policy.cell_timeout_seconds

    def _begin_execution(self) -> None:
        now = time.monotonic()
        with self._execution_lock:
            pending_cancel = (
                self._pending_cancel_until is not None
                and now <= self._pending_cancel_until
            )
            self._pending_cancel_until = None
            self._execution_active = True
            self._execution_committed = False
            self._cancel_requested = pending_cancel
            self._cancel_abort_at = (
                now + self._policy.interrupt_grace_seconds if pending_cancel else None
            )
            self._last_cancel_result = None
            self._execution_finished.clear()
            self._active_execution_started.clear()

    def _end_execution(self) -> None:
        with self._execution_lock:
            self._execution_active = False
            self._cancel_requested = False
            self._cancel_abort_at = None
        self._execution_finished.set()

    def _commit_execution(self) -> bool:
        with self._execution_lock:
            if self._cancel_requested:
                return False
            self._execution_committed = True
            return True

    def _is_cancel_requested(self) -> bool:
        with self._execution_lock:
            return self._cancel_requested

    def _cancel_abort_due(self) -> bool:
        with self._execution_lock:
            if not self._cancel_requested:
                return False
            abort_at = self._cancel_abort_at
        return abort_at is not None and time.monotonic() >= abort_at

    def _cancelled_result(self, kernel_action: str, restored: bool, elapsed_ms: int) -> dict[str, Any]:
        message = "EXECUTION_CANCELLED: Step was cancelled by the user."
        if kernel_action == "restarted":
            message += " Kernel was restarted and previous successful steps were restored."
        elif kernel_action == "failed":
            message += " Kernel recovery failed; restart this session before retrying."
        result = {
            "success": False,
            "stdout": "",
            "stderr": message,
            "execution_time_ms": elapsed_ms,
            "plots": [],
            "error_code": "EXECUTION_CANCELLED",
            "kernel_action": kernel_action,
            "execution_output": None,
            "rollback": {"df_restored": restored, "artifacts_restored": restored},
        }
        with self._execution_lock:
            self._last_cancel_result = result
        return result

    def _drain_execution(
        self,
        message_id: str,
        timeout: int,
        abort_check: Optional[Callable[[], bool]] = None,
    ) -> tuple[str, str, list[str], dict[str, Any], dict[str, Any]]:
        self._ensure_live()
        output, reply = JupyterMessageCollector(
            self._client,
            self._observe_execution_message,
            abort_check=abort_check,
        ).collect(message_id, timeout)
        return output["stdout"], output["stderr"], output["plots"], reply, output

    def _observe_execution_message(self, message: dict[str, Any]) -> None:
        if (
            self._track_execution_lifecycle
            and message.get("msg_type") == "status"
            and message.get("content", {}).get("execution_state") == "busy"
        ):
            self._active_execution_started.set()

    def _run_trusted(
        self,
        code: str,
        timeout: int = 30,
        user_expressions: Optional[dict[str, str]] = None,
        abort_check: Optional[Callable[[], bool]] = None,
    ) -> tuple[str, str, list[str], dict[str, Any], dict[str, Any]]:
        self._ensure_live()
        execute_options: dict[str, Any] = {"allow_stdin": False, "stop_on_error": True}
        if user_expressions is not None:
            execute_options["user_expressions"] = user_expressions
        message_id = self._client.execute(code, **execute_options)
        return self._drain_execution(message_id, timeout, abort_check=abort_check)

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

    def _recover_timeout(self, outcome: str = "timeout") -> str:
        """Interrupt a timed-out cell, then restart only if it remains stuck."""
        log_kernel_event("interrupt_requested", self.session_id, outcome=outcome)
        try:
            self.interrupt()
            if self._wait_for_idle(self._policy.interrupt_grace_seconds):
                return "interrupted"
        except Exception:
            pass
        try:
            self.restart()
            log_kernel_event("kernel_restarted", self.session_id, outcome=outcome)
            return "restarted"
        except Exception:
            self._state = "failed"
            log_kernel_event("kernel_restart_failed", self.session_id, outcome=outcome)
            return "failed"

    def _read_json(self, expression: str) -> Any:
        json_expression = f"__mlflow_internal_json(({expression}))"
        _, stderr, _, reply, _ = self._run_trusted(
            "",
            user_expressions={"__mlflow_internal_value": json_expression},
        )
        if reply.get("status") != "ok" or stderr:
            raise RuntimeError("KERNEL_UNAVAILABLE: Unable to read kernel state")

        result = reply.get("user_expressions", {}).get("__mlflow_internal_value")
        if not isinstance(result, dict) or result.get("status") != "ok":
            exception_name = result.get("ename", "InternalExpressionError") if isinstance(result, dict) else "MissingExpressionResult"
            exception_message = result.get("evalue", "Kernel did not return the internal result") if isinstance(result, dict) else "Kernel did not return the internal result"
            raise RuntimeError(f"KERNEL_METADATA_FAILED: {exception_name}: {exception_message}")

        try:
            encoded_result = ast.literal_eval(result["data"]["text/plain"])
            if not isinstance(encoded_result, str):
                raise ValueError("Internal expression did not return JSON text")
            if len(encoded_result.encode("utf-8")) > self._MAX_INTERNAL_RESULT_BYTES:
                raise RuntimeError("KERNEL_METADATA_TOO_LARGE: Internal result exceeded the 8 MiB limit")
            return json.loads(encoded_result)
        except RuntimeError:
            raise
        except Exception as error:
            raise RuntimeError("KERNEL_METADATA_FAILED: Internal result could not be decoded") from error

    def _checkpoint_code(self, strategy: str, snapshot_path: Optional[Path]) -> str:
        snapshot = repr(snapshot_path.as_posix()) if snapshot_path else "None"
        return (
            "import copy\n"
            f"__mlflow_registered_artifacts = {self._REGISTERED_ARTIFACTS!r}\n"
            "__mlflow_artifact_checkpoint = {}\n"
            "__mlflow_artifact_errors = []\n"
            "for __mlflow_name in __mlflow_registered_artifacts:\n"
            "    if __mlflow_name in globals():\n"
            "        try:\n"
            "            __mlflow_artifact_checkpoint[__mlflow_name] = copy.deepcopy(globals()[__mlflow_name])\n"
            "        except Exception:\n"
            "            __mlflow_artifact_errors.append(__mlflow_name)\n"
            f"__mlflow_checkpoint_strategy = {strategy!r}\n"
            f"__mlflow_checkpoint_path = {snapshot}\n"
            "if __mlflow_checkpoint_strategy == 'serialized_temp':\n"
            "    df.to_pickle(__mlflow_checkpoint_path)\n"
            "else:\n"
            "    __mlflow_df_checkpoint = df.copy(deep=True)\n"
        )

    def _create_checkpoint(self) -> None:
        state = self._read_json(
            "{'exists': 'df' in globals(), 'is_dataframe': isinstance(df, pd.DataFrame) if 'df' in globals() else False, "
            "'memory_bytes': int(df.memory_usage(deep=True).sum()) if 'df' in globals() and isinstance(df, pd.DataFrame) else 0}"
        )
        if not state["exists"] or not state["is_dataframe"]:
            raise RuntimeError("ROLLBACK_FAILED: DataFrame checkpoint could not be created")
        strategy = "serialized_temp" if state["memory_bytes"] > self._IN_MEMORY_CHECKPOINT_LIMIT_BYTES else "deep_copy"
        path = self._runtime_dir / f"checkpoint-{uuid4().hex}.pkl" if strategy == "serialized_temp" else None
        self._run_trusted(self._checkpoint_code(strategy, path))
        errors = self._read_json("__mlflow_artifact_errors")
        if errors:
            self._discard_checkpoint()
            raise RuntimeError("ROLLBACK_FAILED: Registered artifacts could not be checkpointed")
        self._checkpoint_strategy = strategy
        self._checkpoint_path = path

    def _discard_checkpoint(self) -> None:
        if self._checkpoint_path is not None:
            self._checkpoint_path.unlink(missing_ok=True)
        self._checkpoint_path = None
        self._checkpoint_strategy = None

    def _clear_kernel_checkpoint(self) -> None:
        try:
            self._run_trusted(
                "for __mlflow_name in ('__mlflow_df_checkpoint', '__mlflow_artifact_checkpoint', "
                "'__mlflow_artifact_errors', '__mlflow_registered_artifacts', '__mlflow_checkpoint_strategy', "
                "'__mlflow_checkpoint_path'):\n"
                "    globals().pop(__mlflow_name, None)\n"
            )
        except RuntimeError:
            pass

    def _restore_checkpoint(self) -> bool:
        if self._checkpoint_strategy is None:
            return False
        try:
            self._run_trusted(
                "import copy\n"
                "if __mlflow_checkpoint_strategy == 'serialized_temp':\n"
                "    df = pd.read_pickle(__mlflow_checkpoint_path)\n"
                "else:\n"
                "    df = __mlflow_df_checkpoint.copy(deep=True)\n"
                "for __mlflow_name in __mlflow_registered_artifacts:\n"
                "    if __mlflow_name in __mlflow_artifact_checkpoint:\n"
                "        globals()[__mlflow_name] = copy.deepcopy(__mlflow_artifact_checkpoint[__mlflow_name])\n"
                "    else:\n"
                "        globals().pop(__mlflow_name, None)\n"
                "for __mlflow_internal_name in ('__mlflow_df_checkpoint', '__mlflow_artifact_checkpoint', "
                "'__mlflow_artifact_errors', '__mlflow_registered_artifacts', '__mlflow_checkpoint_strategy', "
                "'__mlflow_checkpoint_path'):\n"
                "    globals().pop(__mlflow_internal_name, None)\n"
            )
            return True
        except RuntimeError:
            return False
        finally:
            self._discard_checkpoint()

    def _validate_dataframe(self) -> None:
        state = self._read_json(
            "{'exists': 'df' in globals(), 'is_dataframe': isinstance(df, pd.DataFrame) if 'df' in globals() else False, "
            "'columns': list(df.columns) if 'df' in globals() and isinstance(df, pd.DataFrame) else []}"
        )
        if not state["exists"] or not state["is_dataframe"]:
            raise RuntimeError("EXECUTION_FAILED: Step did not leave a usable DataFrame")
        if self.target_column and self.target_column not in state["columns"]:
            raise RuntimeError(f"SAFETY NET: Target column '{self.target_column}' was dropped by this step.")
        if self.get_metadata() is None:
            raise RuntimeError("EXECUTION_FAILED: DataFrame could not be profiled after this step")

    def _artifact_metadata(self) -> list[dict[str, Any]]:
        artifacts = self._read_json(
            "[{'kind': name, 'type': type(globals()[name]).__name__, 'regenerable': True} "
            "for name in __mlflow_registered_artifacts if name in globals()]"
        )
        return list(artifacts)

    def execute(self, code: str, step_type: Optional[str] = None) -> dict[str, Any]:
        self._begin_execution()
        try:
            return self._execute(code, step_type)
        finally:
            self._end_execution()

    def _execute(self, code: str, step_type: Optional[str] = None) -> dict[str, Any]:
        self.last_activity = datetime.now()
        started = time.monotonic()
        timeout_seconds = self._timeout_seconds(step_type)
        log_kernel_event("execution_started", self.session_id)
        try:
            self._create_checkpoint()
            if self._is_cancel_requested():
                elapsed_ms = int((time.monotonic() - started) * 1000)
                restored = self._restore_checkpoint()
                log_kernel_event("execution_failed", self.session_id, duration_ms=elapsed_ms, outcome="EXECUTION_CANCELLED")
                return self._cancelled_result("interrupted", restored, elapsed_ms)
            if (step_type or "").strip().lower() in self._FEATURE_STEP_TYPES:
                code = (
                    "df = __mlflow_data_labeling.enforce_feature_exclusions(df, globals().get('target_column'))\n"
                    "if isinstance(globals().get('feature_cols'), list):\n"
                    "    feature_cols = [c for c in feature_cols if c in df.columns]\n"
                ) + code
            self._track_execution_lifecycle = True
            try:
                stdout, stderr, plots, reply, execution_output = self._run_trusted(
                    code,
                    timeout=timeout_seconds,
                    abort_check=self._cancel_abort_due,
                )
            finally:
                self._track_execution_lifecycle = False
            if self._is_cancel_requested():
                elapsed_ms = int((time.monotonic() - started) * 1000)
                restored = self._restore_checkpoint()
                log_kernel_event("execution_failed", self.session_id, duration_ms=elapsed_ms, outcome="EXECUTION_CANCELLED")
                return self._cancelled_result("interrupted", restored, elapsed_ms)
        except ExecutionCancelled:
            elapsed_ms = int((time.monotonic() - started) * 1000)
            action = "restarted"
            try:
                self.restart()
                log_kernel_event("kernel_restarted", self.session_id, outcome="cancel")
            except Exception:
                action = "failed"
                self._state = "failed"
            restored = action == "restarted"
            log_kernel_event("execution_failed", self.session_id, duration_ms=elapsed_ms, outcome="EXECUTION_CANCELLED")
            return self._cancelled_result(action, restored, elapsed_ms)
        except TimeoutError as error:
            if self._is_cancel_requested():
                elapsed_ms = int((time.monotonic() - started) * 1000)
                action = self._recover_timeout(outcome="cancel")
                restored = self._restore_checkpoint() if action == "interrupted" else action == "restarted"
                log_kernel_event("execution_failed", self.session_id, duration_ms=elapsed_ms, outcome="EXECUTION_CANCELLED")
                return self._cancelled_result(action, restored, elapsed_ms)
            action = self._recover_timeout()
            restored = self._restore_checkpoint() if action == "interrupted" else action == "restarted"
            message = "EXECUTION_TIMEOUT: Step exceeded its execution limit."
            if action == "restarted":
                message += " Kernel was restarted and previous successful steps were restored."
            elif action == "failed":
                message += " Kernel recovery failed; restart this session before retrying."
            log_kernel_event(
                "execution_failed",
                self.session_id,
                duration_ms=int((time.monotonic() - started) * 1000),
                outcome="EXECUTION_TIMEOUT",
            )
            return {
                "success": False,
                "stdout": "",
                "stderr": message,
                "execution_time_ms": timeout_seconds * 1000,
                "plots": [],
                "error_code": "EXECUTION_TIMEOUT",
                "kernel_action": action,
                "execution_output": None,
                "rollback": {"df_restored": restored, "artifacts_restored": restored},
            }
        except RuntimeError as error:
            if self._is_cancel_requested():
                elapsed_ms = int((time.monotonic() - started) * 1000)
                restored = self._restore_checkpoint()
                return self._cancelled_result("interrupted", restored, elapsed_ms)
            error_code = "KERNEL_UNAVAILABLE" if str(error).startswith("KERNEL_UNAVAILABLE") else "EXECUTION_FAILED"
            if error_code == "KERNEL_UNAVAILABLE":
                self.shutdown()
            restored = self._restore_checkpoint()
            log_kernel_event("execution_failed", self.session_id, outcome=error_code)
            return {
                "success": False,
                "stdout": "",
                "stderr": str(error),
                "execution_time_ms": 0,
                "plots": [],
                "error_code": error_code,
                "execution_output": None,
                "rollback": {"df_restored": restored, "artifacts_restored": restored},
            }
        duration_ms = int((time.monotonic() - started) * 1000)
        success = reply.get("status") == "ok"
        if not success:
            restored = self._restore_checkpoint()
            log_kernel_event(
                "execution_failed",
                self.session_id,
                duration_ms=duration_ms,
                outcome="EXECUTION_FAILED",
            )
            return {
                "success": False,
                "stdout": stdout,
                "stderr": stderr,
                "execution_time_ms": duration_ms,
                "plots": plots,
                "error_code": "EXECUTION_FAILED",
                "execution_output": execution_output,
                "rollback": {"df_restored": restored, "artifacts_restored": restored},
            }
        try:
            self._validate_dataframe()
            if self._is_cancel_requested():
                return self._cancelled_result(
                    "interrupted",
                    self._restore_checkpoint(),
                    int((time.monotonic() - started) * 1000),
                )
            artifacts = self._artifact_metadata()
        except RuntimeError as error:
            if self._is_cancel_requested():
                elapsed_ms = int((time.monotonic() - started) * 1000)
                restored = self._restore_checkpoint()
                log_kernel_event("execution_failed", self.session_id, duration_ms=elapsed_ms, outcome="EXECUTION_CANCELLED")
                return self._cancelled_result("interrupted", restored, elapsed_ms)
            restored = self._restore_checkpoint()
            error_code = "TARGET_COLUMN_DROPPED" if str(error).startswith("SAFETY NET") else "EXECUTION_FAILED"
            log_kernel_event(
                "execution_failed",
                self.session_id,
                duration_ms=duration_ms,
                outcome=error_code,
            )
            return {
                "success": False,
                "stdout": stdout,
                "stderr": str(error),
                "execution_time_ms": duration_ms,
                "plots": plots,
                "error_code": error_code,
                "execution_output": execution_output,
                "rollback": {"df_restored": restored, "artifacts_restored": restored},
            }
        if not self._commit_execution():
            elapsed_ms = int((time.monotonic() - started) * 1000)
            restored = self._restore_checkpoint()
            log_kernel_event("execution_failed", self.session_id, duration_ms=elapsed_ms, outcome="EXECUTION_CANCELLED")
            return self._cancelled_result("interrupted", restored, elapsed_ms)
        self._manifest.record_success(code, duration_ms, artifacts)
        self._clear_kernel_checkpoint()
        self._discard_checkpoint()
        log_kernel_event("execution_finished", self.session_id, duration_ms=duration_ms, outcome="ok")
        return {
            "success": True,
            "stdout": stdout,
            "stderr": stderr,
            "execution_time_ms": duration_ms,
            "plots": plots,
            "execution_output": execution_output,
            "rollback": {"df_restored": False, "artifacts_restored": False},
        }

    def set_target_column(self, target_column: Optional[str]) -> None:
        self.target_column = target_column
        self._manifest.target_column = target_column
        self._run_trusted(f"target_column = {target_column!r}\ntarget_col = target_column")

    def get_metadata(self) -> Optional[dict[str, Any]]:
        try:
            return self._read_json("__mlflow_build_profile(df)")
        except Exception as error:
            log_kernel_event("profile_failed", self.session_id, outcome=type(error).__name__)
            if isinstance(error, RuntimeError) and str(error).startswith("KERNEL_METADATA_TOO_LARGE"):
                raise RuntimeError(f"PROFILE_TOO_LARGE: {error}") from error
            if isinstance(error, RuntimeError) and "PROFILE_TOO_LARGE:" in str(error):
                raise RuntimeError(f"PROFILE_TOO_LARGE: {error}") from error
            raise RuntimeError(f"PROFILE_FAILED: DataFrame profiling failed ({type(error).__name__}): {error}") from error

    def get_preview(self, limit: int = 10, offset: int = 0) -> Optional[dict[str, Any]]:
        try:
            safe_limit = int(limit)
            safe_offset = int(offset)
            expression = (
                "{'shape': [int(df.shape[0]), int(df.shape[1])], 'columns': [str(c) for c in df.columns], "
                "'dtypes': {str(k): str(v) for k, v in df.dtypes.items()}, "
                f"'total_rows': int(df.shape[0]), 'total_columns': int(df.shape[1]), 'limit': {safe_limit}, 'offset': {safe_offset}, "
                f"'data': __mlflow_to_string_records(df.iloc[{safe_offset}:{safe_offset + safe_limit}])}}"
            )
            return self._read_json(expression)
        except Exception:
            return None

    def export_csv(self, output_path: str) -> str:
        self._run_trusted(f"df.to_csv({output_path!r}, index=False)")
        return output_path

    def interrupt(self) -> None:
        manager = self._manager
        if not self._closed and manager is not None and manager.is_alive():
            manager.interrupt_kernel()

    def cancel_active_execution(self) -> dict[str, Any]:
        """Interrupt the active cell from another thread and report its cancel outcome."""
        with self._execution_lock:
            if not self._execution_active or self._execution_committed:
                if not self._execution_active and not self._execution_committed:
                    # An execute request may still be in flight; carry the cancel to its start.
                    self._pending_cancel_until = time.monotonic() + 2.0
                return {
                    "success": True,
                    "cancelled": False,
                    "error_code": None,
                    "kernel_action": None,
                    "rollback": None,
                }
            self._cancel_requested = True
            self._cancel_abort_at = time.monotonic() + self._policy.interrupt_grace_seconds
        log_kernel_event("interrupt_requested", self.session_id, outcome="manual")
        try:
            self.interrupt()
        except Exception:
            pass
        # Execute thread owns channel reads; wait for it to finish rollback/recovery.
        wait_seconds = self._policy.interrupt_grace_seconds + 5
        if self._execution_finished.wait(timeout=wait_seconds):
            with self._execution_lock:
                result = self._last_cancel_result
            if result is not None:
                return dict(result)
        return {
            "success": False,
            "stdout": "",
            "stderr": "EXECUTION_CANCELLED: Step was cancelled by the user.",
            "execution_time_ms": 0,
            "plots": [],
            "error_code": "EXECUTION_CANCELLED",
            "kernel_action": "interrupt_requested",
            "execution_output": None,
            "rollback": {"df_restored": False, "artifacts_restored": False},
        }

    def restart(self) -> None:
        manifest = self.get_replay_manifest()
        self.shutdown()
        self._closed = False
        self._runtime_dir = Path(tempfile.mkdtemp(prefix=f"mlflow-kernel-{self.session_id}-"))
        self._start(30)
        report = self._replay_manifest_in_current_kernel(manifest)
        if not report["success"]:
            self.shutdown()
            raise RuntimeError(f"REPLAY_FAILED: Step {report['failed_step_id']} could not be replayed")
        log_kernel_event("kernel_restarted", self.session_id, outcome="manual_or_recovery")

    def reset(self) -> None:
        self._manifest = ExecutionManifest(self.csv_path, self.target_column)
        self.restart()

    def get_replay_manifest(self) -> dict[str, Any]:
        return self._manifest.as_dict()

    def _replay_manifest_in_current_kernel(self, manifest: dict[str, Any]) -> dict[str, Any]:
        completed: list[dict[str, Any]] = []
        try:
            steps = replayable_steps(manifest, self.csv_path)
        except RuntimeError as error:
            return {"success": False, "completed_steps": completed, "failed_step_id": None, "error": str(error)}
        self.target_column = (manifest.get("objective") or {}).get("target_column")
        self._run_trusted(f"target_column = {self.target_column!r}\ntarget_col = target_column")
        for step in steps:
            stdout, stderr, _, reply, _ = self._run_trusted(step["code"], timeout=90)
            if reply.get("status") != "ok":
                return {"success": False, "completed_steps": completed, "failed_step_id": step["step_id"], "error": stderr or "REPLAY_FAILED: Replay script failed"}
            try:
                self._validate_dataframe()
            except RuntimeError as error:
                return {"success": False, "completed_steps": completed, "failed_step_id": step["step_id"], "error": str(error)}
            completed.append({"step_id": step["step_id"], "position": step["position"], "success": True})
        self._manifest = ExecutionManifest(self.csv_path, self.target_column)
        for step in steps:
            self._manifest.steps.append(dict(step))
        self._manifest.artifacts = list(manifest.get("artifacts", []))
        return {"success": True, "completed_steps": completed, "failed_step_id": None, "error": None}

    def replay_manifest(self, manifest: dict[str, Any]) -> dict[str, Any]:
        """Rebuild state in a new kernel from verified successful steps only."""
        self.shutdown()
        self._closed = False
        self._runtime_dir = Path(tempfile.mkdtemp(prefix=f"mlflow-kernel-{self.session_id}-"))
        self._start(30)
        report = self._replay_manifest_in_current_kernel(manifest)
        if not report["success"]:
            self.shutdown()
        return report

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
            self._discard_checkpoint()
            self._client = None
            self._manager = None
            shutil.rmtree(self._runtime_dir, ignore_errors=True)
            log_kernel_event("kernel_shutdown", self.session_id)

    def health(self) -> dict[str, Any]:
        alive = bool(self._manager and not self._closed and self._manager.is_alive())
        status = "failed" if self._state == "failed" else ("ready" if alive else "dead")
        return {"status": status, "mode": "jupyter", "pid": self.pid}
