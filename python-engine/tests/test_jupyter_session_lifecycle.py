"""Lifecycle coverage for the stateful Jupyter adapter (TASK-156)."""

import os
import sys
import threading
from datetime import datetime, timedelta

import pandas as pd
import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from core.jupyter_runtime import check_jupyter_runtime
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
    instance = SessionManager(mode="jupyter", start_cleanup_thread=False)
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


def test_kernel_crash_becomes_structured_unavailable_state(manager, sample_csv):
    session_id, _ = manager.create_session(sample_csv)
    adapter = manager.sessions[session_id]
    adapter.shutdown()

    result = manager.execute_step(session_id, "df['x'] = 1")
    assert result["success"] is False
    assert "KERNEL_UNAVAILABLE" in result["stderr"]
