"""Secret-safe lifecycle logging for Jupyter kernels."""

from __future__ import annotations

import logging
from typing import Optional


_LOGGER = logging.getLogger("mlflow_studio.jupyter")


def log_kernel_event(event: str, session_id: str, *, duration_ms: Optional[int] = None, outcome: Optional[str] = None) -> None:
    """Log lifecycle metadata only; never accept code, paths, tokens, or tracebacks."""
    fields = [f"event={event}", f"session_id={session_id}", "mode=jupyter"]
    if duration_ms is not None:
        fields.append(f"duration_ms={duration_ms}")
    if outcome is not None:
        fields.append(f"outcome={outcome}")
    _LOGGER.info("jupyter_kernel %s", " ".join(fields))
