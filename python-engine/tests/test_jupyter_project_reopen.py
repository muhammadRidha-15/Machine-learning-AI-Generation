"""Project reopen coverage for portable Jupyter replay state."""

import os
import sys
from hashlib import sha256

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
    path = tmp_path / "project.csv"
    pd.DataFrame({"feature": [1, 2, 3], "target": [0, 1, 0]}).to_csv(path, index=False)
    return str(path)


def create_manager():
    return SessionManager(mode="jupyter", start_cleanup_thread=False)


def test_reopen_replays_portable_success_steps_in_a_new_kernel(sample_csv):
    original = create_manager()
    restored = create_manager()
    try:
        original_id, _ = original.create_session(sample_csv, "target")
        original_pid = original.get_session_health(original_id)["pid"]
        assert original.execute_step(original_id, "df['scaled'] = df['feature'] * 10")["success"]
        assert original.execute_step(
            original_id,
            "pipeline_descriptor = {'target': 'target', 'version': 1}\ndf['ready'] = True",
        )["success"]
        manifest = original.get_replay_manifest(original_id)
        assert any(artifact["kind"] == "pipeline_descriptor" for artifact in manifest["artifacts"])
        manifest["steps"].extend(
            [
                {"status": "failed", "code": "raise RuntimeError('must not execute')"},
                {"status": "pending", "code": "raise RuntimeError('must not execute')"},
            ]
        )

        serialized_manifest = str(manifest).lower()
        assert "connection" not in serialized_manifest
        assert "kernel_id" not in serialized_manifest
        assert "runtime_dir" not in serialized_manifest
        original.end_session(original_id)

        restored_id, _ = restored.create_session(sample_csv, "target")
        report = restored.replay_session(restored_id, manifest)

        assert report["success"] is True
        assert restored.get_session_health(restored_id)["pid"] != original_pid
        assert [step["position"] for step in report["completed_steps"]] == [1, 2]
        preview = restored.get_df_preview(restored_id, limit=3)
        assert preview is not None
        assert preview["data"][0]["scaled"] == "10"
        assert preview["data"][0]["ready"] == "True"
    finally:
        original.shutdown()
        restored.shutdown()


def test_partial_replay_failure_allows_reset_and_retry(sample_csv):
    original = create_manager()
    restored = create_manager()
    try:
        original_id, _ = original.create_session(sample_csv, "target")
        assert original.execute_step(original_id, "df['first_replayed'] = 1")["success"]
        manifest = original.get_replay_manifest(original_id)
        failed_code = "df['should_rollback'] = 1\nraise RuntimeError('replay failure')"
        manifest["steps"].append(
            {
                "step_id": "failed-replay-step",
                "position": 2,
                "status": "success",
                "validated": True,
                "replayable": True,
                "code": failed_code,
                "code_sha256": sha256(failed_code.encode("utf-8")).hexdigest(),
            }
        )
        original.end_session(original_id)

        restored_id, _ = restored.create_session(sample_csv, "target")
        report = restored.replay_session(restored_id, manifest)

        assert report["success"] is False
        assert report["failed_step_id"] == "failed-replay-step"
        reset_profile = restored.reset_session(restored_id)
        assert reset_profile["columns"] == ["feature", "target"]
        assert restored.execute_step(restored_id, "df['retry_after_replay_failure'] = 1")["success"]
    finally:
        original.shutdown()
        restored.shutdown()


def test_replay_rejects_incompatible_dataset_without_mutating_restored_session(sample_csv, tmp_path):
    source = create_manager()
    restored = create_manager()
    try:
        source_id, _ = source.create_session(sample_csv, "target")
        assert source.execute_step(source_id, "df['from_source'] = 1")["success"]
        manifest = source.get_replay_manifest(source_id)
        incompatible_csv = tmp_path / "different-project.csv"
        pd.DataFrame({"feature": [99], "target": [1]}).to_csv(incompatible_csv, index=False)
        restored_id, _ = restored.create_session(str(incompatible_csv), "target")

        report = restored.replay_session(restored_id, manifest)

        assert report["success"] is False
        assert report["failed_step_id"] is None
        assert "Dataset identity does not match" in report["error"]
        reset_profile = restored.reset_session(restored_id)
        assert "from_source" not in reset_profile["columns"]
    finally:
        source.shutdown()
        restored.shutdown()
