"""Bounded, privacy-preserving JSONL output coordinated with the Rust writer."""
import json
import math
import queue
import re
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

from .diagnostics_lock import DiagnosticLock

MAX_FOLDER_BYTES = 100 * 1024 * 1024
MAX_MANAGED_FILES = 200
MAX_FILE_BYTES = 5 * 1024 * 1024
MAX_ARCHIVES = 4
MAX_QUEUE_BYTES = 4 * 1024 * 1024
MAX_RECORDS = 1024
_ARCHIVE = re.compile(r"^(mlflow_(?:python|rust)_([0-9a-f-]+))\.([0-9]+)\.log$")


def _reserve(directory, incoming, new_files):
    size, managed, archives = 0, 0, []
    for path in directory.iterdir():
        if path.is_symlink() or not path.is_file():
            raise OSError("unsafe diagnostic directory entry")
        stat = path.stat()
        size += stat.st_size
        managed += int(path.name.startswith("mlflow_") or path.name == "diagnostics.global.lock")
        match = _ARCHIVE.fullmatch(path.name)
        if match:
            try:
                value = uuid.UUID(match.group(2))
                if value.version == 4 and str(value) == match.group(2):
                    archives.append((stat.st_mtime, path, directory / (match.group(1) + ".owner"), stat.st_size))
            except ValueError:
                pass
    for modified, path, owner, length in sorted(archives):
        if size + incoming <= MAX_FOLDER_BYTES and managed + new_files <= MAX_MANAGED_FILES and time.time() - modified <= 14 * 86400:
            continue
        try:
            with DiagnosticLock(owner, create=False, timeout=0):
                path.unlink()
        except (OSError, TimeoutError):
            continue
        size -= length
        managed -= 1
    if size + incoming > MAX_FOLDER_BYTES or managed + new_files > MAX_MANAGED_FILES:
        raise OSError("diagnostic quota exhausted")


class DiagnosticWriter:
    def __init__(self, directory=None):
        self.directory = Path(directory) if directory is not None else Path.home() / ".mlflow" / "logs"
        self.instance_id = str(uuid.uuid4())
        self.name = "mlflow_python_" + self.instance_id
        self.queue = queue.Queue(maxsize=MAX_RECORDS)
        self._mutex = threading.Lock()
        self._bytes = 0
        self.dropped = 0
        self._closed = False
        self._owner = None
        self._thread = threading.Thread(target=self._run, name="diagnostics-writer", daemon=True)
        self._thread.start()

    def _drop(self):
        with self._mutex:
            self.dropped = min(self.dropped + 1, (1 << 64) - 1)

    def emit(self, operation, stage, outcome="success", *, role="occurrence", error_code=None,
             cause_category=None, request_id=None, execution_id=None, python_session_id=None, duration_ms=None):
        # Closed vocabulary: no caller-provided messages, paths, scripts, or stack traces.
        from .diagnostics_protocol import Operation, Stage, Outcome, Role, ErrorCode, CauseCategory
        from typing import get_args
        if (operation not in get_args(Operation) or stage not in get_args(Stage) or
                outcome not in get_args(Outcome) or role not in get_args(Role)):
            self._drop()
            return
        record: dict[str, object] = dict(schema_version=1, timestamp=datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
                      level="ERROR" if outcome == "failed" else "INFO", component="python_engine", event="operation",
                      event_id=str(uuid.uuid4()), operation=operation, stage=stage, outcome=outcome, role=role,
                      app_version="0.1.0", process_instance_id=self.instance_id)
        if outcome == "failed":
            record.update(error_code=error_code if error_code in get_args(ErrorCode) else "unknown",
                          cause_category=cause_category if cause_category in get_args(CauseCategory) else "internal",
                          source_location="unknown")
        for key, value in (("request_id", request_id), ("execution_id", execution_id), ("python_session_id", python_session_id)):
            try:
                parsed = uuid.UUID(str(value))
                if parsed.version == 4 and str(parsed) == value:
                    record[key] = value
            except (ValueError, AttributeError, TypeError):
                pass
        if isinstance(duration_ms, (int, float)) and math.isfinite(duration_ms) and 0 <= duration_ms <= 9007199254740991:
            record["duration_ms"] = int(duration_ms)
        data = (json.dumps(record, allow_nan=False, separators=(",", ":")) + "\n").encode("utf-8")
        with self._mutex:
            if self._closed or len(data) > 4096 or self._bytes + len(data) > MAX_QUEUE_BYTES or self.queue.full():
                self.dropped = min(self.dropped + 1, (1 << 64) - 1)
                return
            self._bytes += len(data)
            self.queue.put_nowait(data)

    def _write(self, data):
        self.directory.mkdir(parents=True, exist_ok=True)
        with DiagnosticLock(self.directory / "diagnostics.global.lock"):
            if self._owner is None:
                _reserve(self.directory, 0, 1)
                self._owner = DiagnosticLock(self.directory / (self.name + ".owner"))
            active = self.directory / (self.name + ".log")
            exists = active.exists()
            rotate = exists and active.stat().st_size + len(data) > MAX_FILE_BYTES
            _reserve(self.directory, len(data), int(not exists or rotate))
            if rotate:
                ts = time.time_ns()
                target = self.directory / (self.name + "." + str(ts) + ".log")
                while target.exists():
                    ts += 1
                    target = self.directory / (self.name + "." + str(ts) + ".log")
                active.rename(target)
                archives = sorted(self.directory.glob(self.name + ".*.log"), key=lambda path: int(path.name.split(".")[-2]))
                for old in archives[:-MAX_ARCHIVES]:
                    old.unlink()
            with active.open("ab") as stream:
                stream.write(data)

    def _run(self):
        while True:
            data = self.queue.get()
            if data is None:
                self.queue.task_done()
                break
            try:
                self._write(data)
            except (OSError, TimeoutError):
                self._drop()
            finally:
                with self._mutex:
                    self._bytes -= len(data)
                self.queue.task_done()
        if self._owner is not None:
            self._owner.close()

    def close(self):
        with self._mutex:
            if self._closed:
                return
            self._closed = True
        self.queue.put(None)
        self._thread.join()
