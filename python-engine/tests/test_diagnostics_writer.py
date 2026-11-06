"""Diagnostic output and correlation regression coverage."""
import asyncio
import json
import uuid

from fastapi import FastAPI
from fastapi.testclient import TestClient

from core import diagnostics_context as context
from core.diagnostics_writer import DiagnosticWriter


def test_writer_filters_untrusted_values_and_sanitizes_duration(tmp_path):
    writer = DiagnosticWriter(tmp_path)
    writer.emit("session", "execution", "failed", python_session_id="password=secret", duration_ms=float("nan"))
    writer.close()
    record = json.loads(next(tmp_path.glob("*.log")).read_text(encoding="utf-8"))
    assert record["outcome"] == "failed"
    assert "python_session_id" not in record
    assert "duration_ms" not in record
    assert "password" not in json.dumps(record)


def test_request_context_survives_thread_and_domain_failure(monkeypatch):
    records = []
    class Capture:
        def emit(self, *args, **kwargs):
            records.append((args, kwargs))
    monkeypatch.setattr(context, "writer", Capture())
    app = FastAPI()
    app.add_middleware(context.DiagnosticsMiddleware)

    @app.get("/execute/test")
    async def endpoint():
        await asyncio.to_thread(context.emit, "step_execution", "execution")
        return {"success": False}

    request_id, execution_id = str(uuid.uuid4()), str(uuid.uuid4())
    client = TestClient(app)
    response = client.get("/execute/test", headers={"X-Request-Id": request_id, "X-Execution-Id": execution_id})
    assert response.status_code == 200
    assert all(item[1]["request_id"] == request_id and item[1]["execution_id"] == execution_id for item in records)
    assert records[-1][0][2] == "failed"
    records.clear()
    client.get("/execute/test")
    assert uuid.UUID(records[0][1]["request_id"]).version == 4
    assert uuid.UUID(records[0][1]["execution_id"]).version == 4
    assert records[0][1]["request_id"] == records[1][1]["request_id"]


def test_rotation_and_archive_limit(tmp_path, monkeypatch):
    from core import diagnostics_writer as module
    monkeypatch.setattr(module, "MAX_FILE_BYTES", 512)
    writer = DiagnosticWriter(tmp_path)
    for _ in range(15):
        writer.emit("session", "execution")
    writer.close()
    archives = list(tmp_path.glob(writer.name + ".*.log"))
    assert len(archives) == 4
    assert all(path.stat().st_size <= 512 for path in archives)


def test_quota_blocks_foreign_data_without_deleting_it(tmp_path, monkeypatch):
    from core import diagnostics_writer as module
    monkeypatch.setattr(module, "MAX_FOLDER_BYTES", 100)
    foreign = tmp_path / "foreign"
    foreign.write_bytes(b"x" * 100)
    writer = DiagnosticWriter(tmp_path)
    writer.emit("session", "execution")
    writer.close()
    assert foreign.read_bytes() == b"x" * 100
    assert writer.dropped == 1


def test_queue_saturation_counts_drops(tmp_path, monkeypatch):
    import threading
    from core import diagnostics_writer as module
    entered = threading.Event()
    release = threading.Event()
    monkeypatch.setattr(module, "MAX_RECORDS", 1)
    def blocked_write(self, data):
        entered.set()
        release.wait(5)
    monkeypatch.setattr(DiagnosticWriter, "_write", blocked_write)
    writer = DiagnosticWriter(tmp_path)
    writer.emit("session", "execution")
    assert entered.wait(2)
    writer.emit("session", "execution")
    writer.emit("session", "execution")
    assert writer.dropped == 1
    release.set()
    writer.close()


def test_rotation_at_five_mib_boundary(tmp_path):
    from core.diagnostics_writer import MAX_FILE_BYTES
    writer = DiagnosticWriter(tmp_path)
    active = tmp_path / (writer.name + ".log")
    with active.open("wb") as stream:
        stream.truncate(MAX_FILE_BYTES)
    writer.emit("session", "execution")
    writer.close()
    assert len(list(tmp_path.glob(writer.name + ".*.log"))) == 1
    assert active.stat().st_size < MAX_FILE_BYTES
