"""Own stateful-session adapters and their lifecycle."""

from __future__ import annotations

import threading
import uuid
from datetime import datetime, timedelta
from typing import Callable, Dict, Optional, Tuple

from .jupyter_kernel_adapter import JupyterKernelAdapter
from .execution_policy import ExecutionPolicy
from .jupyter_observability import log_kernel_event
from .diagnostics_context import emit
from .stateful_execution import StatefulExecutionAdapter
from .profiling import build_runtime_summary
from utils.validator import validate_script


class SessionManager:
    """Serializes work per session and owns every adapter shutdown path."""

    def __init__(
        self,
        idle_timeout_minutes: int = 30,
        max_live_sessions: Optional[int] = None,
        execution_policy: Optional[ExecutionPolicy] = None,
        adapter_factory: Optional[Callable[[str, str, Optional[str]], StatefulExecutionAdapter]] = None,
        start_cleanup_thread: bool = True,
    ) -> None:
        self.execution_policy = execution_policy or ExecutionPolicy.from_environment()
        self.max_live_sessions = max_live_sessions or self.execution_policy.max_live_kernels
        self.idle_timeout = timedelta(minutes=idle_timeout_minutes)
        self.sessions: Dict[str, StatefulExecutionAdapter] = {}
        self._session_locks: Dict[str, threading.RLock] = {}
        self._lock = threading.RLock()
        self._stopped = threading.Event()
        self._adapter_factory = adapter_factory or self._create_adapter
        if start_cleanup_thread:
            self._start_cleanup_thread()

    def _create_adapter(self, session_id: str, csv_path: str, target_column: Optional[str]) -> StatefulExecutionAdapter:
        return JupyterKernelAdapter(session_id, csv_path, target_column, policy=self.execution_policy)

    def _session(self, session_id: str) -> tuple[StatefulExecutionAdapter, threading.RLock]:
        with self._lock:
            adapter = self.sessions.get(session_id)
            lock = self._session_locks.get(session_id)
        if adapter is None or lock is None:
            raise ValueError(f"Session {session_id} not found")
        return adapter, lock

    def create_session(self, csv_path: str, target_column: Optional[str] = None) -> Tuple[str, Optional[dict]]:
        # Reclaim only expired idle sessions; an unlocked session can still be
        # the active workspace and must survive a failed project import.
        with self._lock:
            at_capacity = len(self.sessions) >= self.max_live_sessions
        if at_capacity:
            self.cleanup_idle_sessions()
        with self._lock:
            if len(self.sessions) >= self.max_live_sessions:
                raise RuntimeError("RESOURCE_LIMIT_EXCEEDED: Maximum live sessions reached")
            session_id = str(uuid.uuid4())
            adapter = self._adapter_factory(session_id, csv_path, target_column)
            self.sessions[session_id] = adapter
            self._session_locks[session_id] = threading.RLock()
        return session_id, adapter.get_metadata()

    def execute_step(
        self,
        session_id: str,
        code: str,
        target_column: Optional[str] = None,
        step_type: Optional[str] = None,
    ) -> dict:
        adapter, lock = self._session(session_id)
        validation = validate_script(code)
        if not validation.is_safe:
            emit("step_execution", "ast_validation", "failed", error_code="ast_rejected", cause_category="validation", python_session_id=session_id)
            return {
                "success": False,
                "stdout": "",
                "stderr": f"Unsafe script: {validation.reason}",
                "execution_time_ms": 0,
                "new_profile": None,
                "error_code": "VALIDATION_FAILED",
            }
        if not lock.acquire(blocking=False):
            return {"success": False, "stdout": "", "stderr": "SESSION_BUSY: Session is executing another operation", "execution_time_ms": 0, "new_profile": None}
        try:
            if target_column and not adapter.target_column:
                adapter.set_target_column(target_column)
            result = adapter.execute(code, step_type=step_type)
            profile = adapter.get_metadata() if result.get("success") else None
            result["new_profile"] = profile
            result["runtime_summary"] = (
                build_runtime_summary(profile) if profile else None
            )
            return result
        finally:
            lock.release()

    def reset_session(self, session_id: str) -> dict:
        adapter, lock = self._session(session_id)
        with lock:
            adapter.reset()
            return adapter.get_metadata() or {}

    def interrupt_session(self, session_id: str) -> dict:
        adapter, _ = self._session(session_id)
        # An interrupt must reach a cell that currently owns the session lock.
        return adapter.cancel_active_execution()

    def restart_session(self, session_id: str) -> dict:
        adapter, lock = self._session(session_id)
        with lock:
            adapter.restart()
            return adapter.get_metadata() or {}

    def get_replay_manifest(self, session_id: str) -> dict:
        adapter, lock = self._session(session_id)
        with lock:
            getter = getattr(adapter, "get_replay_manifest", None)
            if getter is None:
                raise RuntimeError("REPLAY_UNAVAILABLE: Replay manifests require the Jupyter execution mode")
            return getter()

    def replay_session(self, session_id: str, manifest: dict) -> dict:
        adapter, lock = self._session(session_id)
        with lock:
            replay = getattr(adapter, "replay_manifest", None)
            if replay is None:
                raise RuntimeError("REPLAY_UNAVAILABLE: Replay manifests require the Jupyter execution mode")
            return replay(manifest)

    def get_session_health(self, session_id: str) -> dict:
        adapter, lock = self._session(session_id)
        with lock:
            return adapter.health()

    def export_csv(self, session_id: str, output_path: str) -> str:
        adapter, lock = self._session(session_id)
        with lock:
            return adapter.export_csv(output_path)

    def get_df_state(self, session_id: str) -> Optional[dict]:
        adapter, lock = self._session(session_id)
        with lock:
            return adapter.get_metadata()

    def get_df_preview(self, session_id: str, limit: int = 10, offset: int = 0) -> Optional[dict]:
        adapter, lock = self._session(session_id)
        with lock:
            return adapter.get_preview(limit=limit, offset=offset)

    def end_session(self, session_id: str) -> None:
        with self._lock:
            adapter = self.sessions.pop(session_id, None)
            lock = self._session_locks.pop(session_id, None)
        if adapter is not None and lock is not None:
            with lock:
                adapter.shutdown()

    def cleanup_idle_sessions(self) -> None:
        now = datetime.now()
        with self._lock:
            candidates = [
                (session_id, adapter, self._session_locks[session_id])
                for session_id, adapter in self.sessions.items()
                if now - adapter.last_activity > self.idle_timeout
            ]
        for session_id, adapter, lock in candidates:
            # An active cell owns this lock. Never queue a shutdown behind it:
            # the session has become active again by the time it would run.
            if not lock.acquire(blocking=False):
                continue
            try:
                if datetime.now() - adapter.last_activity <= self.idle_timeout:
                    continue
                with self._lock:
                    if self.sessions.get(session_id) is not adapter:
                        continue
                    self.sessions.pop(session_id, None)
                    self._session_locks.pop(session_id, None)
                adapter.shutdown()
                log_kernel_event("idle_cleanup", session_id)
            finally:
                lock.release()

    def shutdown(self) -> None:
        with self._lock:
            session_ids = list(self.sessions)
        for session_id in session_ids:
            self.end_session(session_id)
        self._stopped.set()

    def _start_cleanup_thread(self) -> None:
        def cleanup_loop() -> None:
            while not self._stopped.wait(300):
                self.cleanup_idle_sessions()

        threading.Thread(target=cleanup_loop, daemon=True, name="session-idle-cleanup").start()


session_manager = SessionManager(idle_timeout_minutes=30)
