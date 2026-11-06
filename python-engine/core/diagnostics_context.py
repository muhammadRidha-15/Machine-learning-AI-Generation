"""Request-scoped diagnostic context and HTTP lifecycle instrumentation."""
import contextvars
import json
import time
import uuid

from .diagnostics_writer import DiagnosticWriter

_context: contextvars.ContextVar[tuple[str | None, str | None]] = contextvars.ContextVar("diagnostic_context", default=(None, None))
writer = DiagnosticWriter()


def _id(value):
    try:
        parsed = uuid.UUID(value)
        if parsed.version == 4 and str(parsed) == value:
            return value
    except (ValueError, TypeError, AttributeError):
        pass
    return str(uuid.uuid4())


def emit(operation, stage, outcome="success", **kwargs):
    request_id, execution_id = _context.get()
    try:
        writer.emit(operation, stage, outcome, request_id=request_id, execution_id=execution_id, **kwargs)
    except Exception:
        # Diagnostics must never change the outcome of an operation.
        pass


class DiagnosticsMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        headers = dict(scope.get("headers", []))
        request_id = _id(headers.get(b"x-request-id", b"").decode("latin1"))
        execution_id = _id(headers.get(b"x-execution-id", b"").decode("latin1"))
        token = _context.set((request_id, execution_id))
        path = scope.get("path", "")
        segment = path.split("/")[1:2]
        operation = {"profile": "profiling", "profiler": "profiling", "execute": "step_execution",
                     "session": "session", "trainer": "training", "train": "training",
                     "plots": "visualization", "packages": "package"}.get(segment[0] if segment else "", "sidecar")
        start = time.monotonic()
        status = 500
        response_body = bytearray()
        emit(operation, "start")

        async def send_wrapped(message):
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
            elif message["type"] == "http.response.body" and len(response_body) <= 65536:
                response_body.extend(message.get("body", b"")[:65537 - len(response_body)])
            await send(message)

        try:
            await self.app(scope, receive, send_wrapped)
        except BaseException:
            emit(operation, "terminal", "failed", role="terminal", duration_ms=int((time.monotonic() - start) * 1000))
            raise
        else:
            failed = status >= 400
            try:
                result = json.loads(response_body)
                failed = failed or (isinstance(result, dict) and result.get("success") is False)
            except (ValueError, UnicodeDecodeError):
                pass
            emit(operation, "terminal", "failed" if failed else "success", role="terminal", duration_ms=int((time.monotonic() - start) * 1000))
        finally:
            _context.reset(token)
