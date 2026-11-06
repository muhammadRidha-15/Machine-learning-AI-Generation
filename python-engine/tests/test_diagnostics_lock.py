"""Exercise lock contention between independent sidecar processes."""

import os
import subprocess
import sys
from pathlib import Path

import pytest

from core.diagnostics_lock import DiagnosticLock


def test_lock_blocks_another_process_and_releases_on_close(tmp_path):
    path = tmp_path / "diagnostics.global.lock"
    engine = str(Path(__file__).resolve().parents[1])
    script = (
        "from pathlib import Path\n"
        "from core.diagnostics_lock import DiagnosticLock\n"
        "import sys\n"
        "try:\n"
        "    with DiagnosticLock(Path(sys.argv[1]), create=False, timeout=0.05): pass\n"
        "except TimeoutError:\n"
        "    sys.exit(42)\n"
    )
    env = dict(os.environ, PYTHONPATH=engine)
    with DiagnosticLock(path):
        child = subprocess.run([sys.executable, "-c", script, str(path)], env=env, timeout=10)
        assert child.returncode == 42
    child = subprocess.run([sys.executable, "-c", script, str(path)], env=env, timeout=10)
    assert child.returncode == 0
    assert path.exists()


def test_missing_owner_is_not_created(tmp_path):
    with pytest.raises(FileNotFoundError):
        DiagnosticLock(tmp_path / "missing.owner", create=False)
