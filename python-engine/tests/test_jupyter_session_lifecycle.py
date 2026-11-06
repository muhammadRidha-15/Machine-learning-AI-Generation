"""Lifecycle coverage for the stateful Jupyter adapter (TASK-156)."""

import os
import sys
import threading
from datetime import datetime, timedelta
from pathlib import Path

import pandas as pd
import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from core.jupyter_runtime import check_jupyter_runtime
from core.execution_policy import ExecutionPolicy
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


def test_sessions_have_independent_kernel_processes_and_namespaces(manager, sample_csv):
    first_id, _ = manager.create_session(sample_csv, "target")
    second_id, _ = manager.create_session(sample_csv, "target")

    first = manager.sessions[first_id]
    second = manager.sessions[second_id]
    assert first.pid and second.pid and first.pid != second.pid

    assert manager.execute_step(first_id, "df['first_only'] = 1")["success"]
    assert "first_only" in manager.get_df_state(first_id)["columns"]
    assert "first_only" not in manager.get_df_state(second_id)["columns"]


def test_ending_or_expiring_session_does_not_stop_other_kernel(manager, sample_csv):
    first_id, _ = manager.create_session(sample_csv)
    second_id, _ = manager.create_session(sample_csv)
    second_pid = manager.sessions[second_id].pid

    manager.end_session(first_id)
    assert first_id not in manager.sessions
    assert manager.sessions[second_id].health()["status"] == "ready"
    assert manager.sessions[second_id].pid == second_pid

    manager.sessions[second_id].last_activity = datetime.now() - timedelta(hours=1)
    manager.cleanup_idle_sessions()
    assert second_id not in manager.sessions


def test_ending_session_stops_child_kernel_and_removes_runtime_material(manager, sample_csv):
    session_id, _ = manager.create_session(sample_csv)
    adapter = manager.sessions[session_id]
    kernel_manager = adapter._manager
    runtime_dir = Path(adapter._runtime_dir)

    assert kernel_manager.is_alive()
    manager.end_session(session_id)

    assert not kernel_manager.is_alive()
    assert adapter.health()["status"] == "dead"
    assert not runtime_dir.exists()


def test_idle_cleanup_skips_session_with_active_operation(manager, sample_csv):
    session_id, _ = manager.create_session(sample_csv)
    adapter = manager.sessions[session_id]
    adapter.last_activity = datetime.now() - timedelta(hours=1)
    lock = manager._session_locks[session_id]

    entered = threading.Event()
    release = threading.Event()

    def hold_operation_lock():
        with lock:
            entered.set()
            release.wait(timeout=5)

    holder = threading.Thread(target=hold_operation_lock)
    holder.start()
    assert entered.wait(timeout=5)
    try:
        manager.cleanup_idle_sessions()
        assert session_id in manager.sessions
    finally:
        release.set()
        holder.join(timeout=5)

    manager.cleanup_idle_sessions()
    assert session_id not in manager.sessions


def test_capacity_reclaims_expired_idle_kernel(manager, sample_csv):
    manager.max_live_sessions = 1
    old_id, _ = manager.create_session(sample_csv)
    old = manager.sessions[old_id]
    old.last_activity = datetime.now() - timedelta(hours=1)

    new_id, _ = manager.create_session(sample_csv)

    assert old_id not in manager.sessions
    assert new_id in manager.sessions
    assert old.health()["status"] == "dead"


def test_capacity_preserves_recent_session(manager, sample_csv):
    manager.max_live_sessions = 1
    old_id, _ = manager.create_session(sample_csv)
    with pytest.raises(RuntimeError, match="RESOURCE_LIMIT_EXCEEDED"):
        manager.create_session(sample_csv)
    assert old_id in manager.sessions


def test_kernel_crash_becomes_structured_unavailable_state(manager, sample_csv):
    session_id, _ = manager.create_session(sample_csv)
    adapter = manager.sessions[session_id]
    adapter.shutdown()

    result = manager.execute_step(session_id, "df['x'] = 1")
    assert result["success"] is False
    assert "KERNEL_UNAVAILABLE" in result["stderr"]


@pytest.mark.parametrize("code", ["import os\nos.system('echo forbidden')", "import pathlib"])
def test_forbidden_code_is_rejected_before_kernel_dispatch(manager, sample_csv, monkeypatch, code):
    session_id, _ = manager.create_session(sample_csv)
    adapter = manager.sessions[session_id]
    dispatched = False

    def record_dispatch(_code):
        nonlocal dispatched
        dispatched = True
        return {"success": True}

    monkeypatch.setattr(adapter, "execute", record_dispatch)

    result = manager.execute_step(session_id, code)

    assert result["success"] is False
    assert result["error_code"] == "VALIDATION_FAILED"
    assert dispatched is False


def test_timeout_interrupts_kernel_and_sidecar_session_remains_usable(sample_csv):
    policy = ExecutionPolicy(cell_timeout_seconds=1, interrupt_grace_seconds=5, max_live_kernels=1)
    manager = SessionManager(execution_policy=policy, start_cleanup_thread=False)
    try:
        session_id, _ = manager.create_session(sample_csv)
        timed_out = manager.execute_step(session_id, "while True:\n    pass")

        assert timed_out["success"] is False
        assert timed_out["error_code"] == "EXECUTION_TIMEOUT"
        assert timed_out["kernel_action"] in {"interrupted", "restarted"}

        recovered = manager.execute_step(session_id, "df['after_timeout'] = 1")
        assert recovered["success"] is True
    finally:
        manager.shutdown()


def test_forced_kernel_crash_can_restart_and_does_not_expose_connection_secret(manager, sample_csv):
    session_id, _ = manager.create_session(sample_csv)
    adapter = manager.sessions[session_id]
    runtime_dir = Path(adapter._runtime_dir)
    adapter._manager.shutdown_kernel(now=True)

    failed = manager.execute_step(session_id, "df['x'] = 1")
    assert failed["success"] is False
    assert failed["error_code"] == "KERNEL_UNAVAILABLE"
    assert manager.get_session_health(session_id)["status"] == "failed"
    assert "connection" not in manager.get_session_health(session_id)
    assert "token" not in manager.get_session_health(session_id)
    assert not runtime_dir.exists()

    manager.restart_session(session_id)
    assert manager.execute_step(session_id, "df['recovered'] = 1")["success"] is True
