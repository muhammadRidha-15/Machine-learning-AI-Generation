"""Server-owned resource limits for stateful Jupyter execution."""

from __future__ import annotations

import os
from dataclasses import dataclass


def _positive_int(name: str, default: int) -> int:
    """Read a positive integer environment override without breaking startup."""
    try:
        value = int(os.getenv(name, str(default)))
    except ValueError:
        return default
    return value if value > 0 else default


@dataclass(frozen=True)
class ExecutionPolicy:
    """Limits controlled by the sidecar, never by StepCard input."""

    cell_timeout_seconds: int = 90
    training_timeout_seconds: int = 180
    interrupt_grace_seconds: int = 5
    max_live_kernels: int = 3

    @classmethod
    def from_environment(cls) -> "ExecutionPolicy":
        return cls(
            cell_timeout_seconds=_positive_int("JUPYTER_CELL_TIMEOUT_SECONDS", 90),
            training_timeout_seconds=_positive_int("JUPYTER_TRAINING_TIMEOUT_SECONDS", 180),
            interrupt_grace_seconds=_positive_int("JUPYTER_INTERRUPT_GRACE_SECONDS", 5),
            max_live_kernels=_positive_int("JUPYTER_MAX_LIVE_KERNELS", 3),
        )
