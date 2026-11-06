"""Secret-safe lifecycle logging for Jupyter kernels."""
from .diagnostics_context import emit


def log_kernel_event(event, session_id, *, duration_ms=None, outcome=None):
    failed = event.endswith("failed") or outcome in {"timeout", "error"}
    emit("session", "execution", "failed" if failed else "success", python_session_id=session_id,
         duration_ms=duration_ms, error_code="timeout" if outcome == "timeout" else None,
         cause_category="timeout" if outcome == "timeout" else None)
