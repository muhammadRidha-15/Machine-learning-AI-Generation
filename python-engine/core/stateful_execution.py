"""Stateful execution adapter seam used by ``SessionManager``.

Adapters own their transport details. Callers receive only the stable dataset
operations that existed before the Jupyter migration.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Optional, Protocol

from .kernel import PythonKernel


class StatefulExecutionAdapter(Protocol):
    """Transport-neutral interface for one stateful execution session."""

    @property
    def target_column(self) -> Optional[str]: ...

    @property
    def last_activity(self) -> datetime: ...

    def execute(self, code: str) -> dict[str, Any]: ...
    def set_target_column(self, target_column: Optional[str]) -> None: ...
    def reset(self) -> None: ...
    def export_csv(self, output_path: str) -> str: ...
    def get_metadata(self) -> Optional[dict[str, Any]]: ...
    def get_preview(self, limit: int = 10, offset: int = 0, df_name: str = "df") -> Optional[dict[str, Any]]: ...
    def interrupt(self) -> None: ...
    def restart(self) -> None: ...
    def shutdown(self) -> None: ...
    def health(self) -> dict[str, Any]: ...


class LegacyPythonKernelAdapter:
    """Compatibility adapter for the pre-Jupyter in-process kernel."""

    def __init__(self, session_id: str, csv_path: str, target_column: Optional[str] = None) -> None:
        self.kernel = PythonKernel(session_id, csv_path)
        self.session_id = session_id
        self.csv_path = csv_path
        if target_column:
            self.kernel.target_column = target_column

    @property
    def last_activity(self) -> datetime:
        return self.kernel.last_activity

    @property
    def target_column(self) -> Optional[str]:
        return self.kernel.target_column

    @target_column.setter
    def target_column(self, value: Optional[str]) -> None:
        self.kernel.target_column = value

    def execute(self, code: str) -> dict[str, Any]:
        return self.kernel.execute(code)

    def set_target_column(self, target_column: Optional[str]) -> None:
        self.kernel.target_column = target_column

    def reset(self) -> None:
        self.kernel.reset()

    def export_csv(self, output_path: str) -> str:
        return self.kernel.export_csv(output_path)

    def get_metadata(self) -> Optional[dict[str, Any]]:
        return self.kernel.get_metadata()

    def get_preview(self, limit: int = 10, offset: int = 0, df_name: str = "df") -> Optional[dict[str, Any]]:
        return self.kernel.get_preview(limit=limit, offset=offset, df_name=df_name)

    def interrupt(self) -> None:
        self.kernel.reset()

    def restart(self) -> None:
        self.kernel.reset()

    def shutdown(self) -> None:
        self.kernel.cleanup()

    def health(self) -> dict[str, Any]:
        return {"status": "ready", "mode": "legacy_in_process"}
