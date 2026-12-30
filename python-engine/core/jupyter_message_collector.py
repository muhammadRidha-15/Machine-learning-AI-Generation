"""Normalize one correlated Jupyter execution into a bounded StepCard result."""

from __future__ import annotations

import base64
import re
import time
from queue import Empty
from typing import Any, Callable


class ExecutionCancelled(Exception):
    """Raised when a manual cancel does not stop the kernel within the grace period."""


_MIME_PRIORITY = ("image/png", "image/jpeg", "image/svg+xml", "text/html", "text/plain")
_FILE_PATH = re.compile(r'File "[^"]+"')
_WINDOWS_PATH = re.compile(r"[A-Za-z]:\\[^\s\"']+")
_UNIX_PATH = re.compile(r"(?<![\w:])/(?:[^\s\"']+/)+[^\s\"']+")


def sanitize_traceback(value: str) -> str:
    """Remove host paths while retaining exception context useful to StepCard."""
    sanitized = _FILE_PATH.sub('File "<user-code>"', value)
    sanitized = _WINDOWS_PATH.sub("<path>", sanitized)
    return _UNIX_PATH.sub("<path>", sanitized)


class JupyterMessageNormalizer:
    """Accumulate ordered, size-bounded messages for a single cell execution."""

    def __init__(self, max_total_bytes: int = 1_000_000, max_display_bytes: int = 512_000) -> None:
        self.max_total_bytes = max_total_bytes
        self.max_display_bytes = max_display_bytes
        self._used_bytes = 0
        self._stdout: list[str] = []
        self._stderr: list[str] = []
        self._displays: list[dict[str, Any]] = []
        self._preview: str | None = None
        self._error: dict[str, str] | None = None
        self._states: list[str] = []
        self._execution_count: int | None = None
        self._discarded_display_count = 0
        self._truncated = False

    def consume(self, message: dict[str, Any]) -> None:
        """Ingest one already-correlated IOPub message in arrival order."""
        message_type = message.get("msg_type")
        content = message.get("content", {})
        if message_type == "stream":
            self._append_text(self._stderr if content.get("name") == "stderr" else self._stdout, content.get("text", ""))
        elif message_type == "error":
            self._consume_error(content)
        elif message_type == "execute_result":
            self._consume_execute_result(content)
        elif message_type == "display_data":
            self._consume_display(content)
        elif message_type == "status":
            state = content.get("execution_state")
            if state in {"busy", "idle"}:
                self._states.append(state)
        elif message_type == "execute_input":
            self._set_execution_count(content.get("execution_count"))

    def record_reply(self, content: dict[str, Any]) -> None:
        """Record execute-reply diagnostics after the correlated shell reply arrives."""
        self._set_execution_count(content.get("execution_count"))

    def to_dict(self) -> dict[str, Any]:
        return {
            "stdout": "".join(self._stdout),
            "stderr": "".join(self._stderr),
            "preview": self._preview,
            "displays": self._displays,
            "error": self._error,
            "diagnostics": {
                "execution_count": self._execution_count,
                "states": self._states,
                "discarded_display_count": self._discarded_display_count,
                "truncated": self._truncated,
            },
        }

    def legacy_plots(self) -> list[str]:
        """Keep the existing StepCard plot field during the migration."""
        return [
            f"data:{display['mime_type']};base64,{display['data']}"
            for display in self._displays
            if display["mime_type"] in {"image/png", "image/jpeg"} and display["is_base64"]
        ]

    def _consume_error(self, content: dict[str, Any]) -> None:
        traceback = self._fit_text(sanitize_traceback("\n".join(content.get("traceback", []))))
        exception_name = str(content.get("ename", "ExecutionError"))
        exception_message = self._fit_text(sanitize_traceback(str(content.get("evalue", ""))))
        self._error = {
            "error_code": exception_name,
            "exception_name": exception_name,
            "exception_message": exception_message,
            "traceback": traceback,
        }
        self._stderr.append(traceback or f"{exception_name}: {exception_message}")

    def _consume_execute_result(self, content: dict[str, Any]) -> None:
        data = content.get("data", {})
        preview = self._as_text(data.get("text/plain"))
        if preview is not None:
            self._preview = self._fit_text(preview)
        else:
            self._consume_display(content)

    def _consume_display(self, content: dict[str, Any]) -> None:
        data = content.get("data", {})
        if not isinstance(data, dict):
            return
        mime_type = next((mime for mime in _MIME_PRIORITY if mime in data), None)
        if mime_type is None:
            return
        value = data[mime_type]
        if mime_type in {"image/png", "image/jpeg"}:
            self._append_binary_display(mime_type, value)
            return
        text = self._as_text(value)
        if text is None:
            self._discarded_display_count += 1
            return
        fitted = self._fit_text(text, self.max_display_bytes)
        if not fitted:
            self._discarded_display_count += 1
            return
        self._displays.append({"mime_type": mime_type, "data": fitted, "is_base64": False})

    def _append_binary_display(self, mime_type: str, value: Any) -> None:
        if not isinstance(value, str):
            self._discarded_display_count += 1
            return
        max_raw_bytes = min(self.max_display_bytes, self.max_total_bytes - self._used_bytes)
        max_base64_bytes = ((max_raw_bytes + 2) // 3) * 4
        if len(value) > max_base64_bytes:
            self._discarded_display_count += 1
            self._truncated = True
            return
        try:
            raw = base64.b64decode(value, validate=True)
        except (ValueError, TypeError):
            self._discarded_display_count += 1
            return
        if len(raw) > self.max_display_bytes or len(raw) > self.max_total_bytes - self._used_bytes:
            self._discarded_display_count += 1
            self._truncated = True
            return
        self._used_bytes += len(raw)
        self._displays.append({"mime_type": mime_type, "data": value, "is_base64": True})

    def _append_text(self, target: list[str], value: Any) -> None:
        text = self._as_text(value)
        if text is not None:
            target.append(self._fit_text(text))

    def _fit_text(self, text: str, limit: int | None = None) -> str:
        remaining = min(limit or self.max_total_bytes, self.max_total_bytes - self._used_bytes)
        encoded = text.encode("utf-8")
        if len(encoded) <= remaining:
            self._used_bytes += len(encoded)
            return text
        self._truncated = True
        if remaining <= 0:
            return ""
        fitted = encoded[:remaining].decode("utf-8", errors="ignore")
        self._used_bytes += len(fitted.encode("utf-8"))
        return fitted

    @staticmethod
    def _as_text(value: Any) -> str | None:
        if isinstance(value, str):
            return value
        if isinstance(value, list) and all(isinstance(item, str) for item in value):
            return "".join(value)
        return None

    def _set_execution_count(self, value: Any) -> None:
        if isinstance(value, int):
            self._execution_count = value


class JupyterMessageCollector:
    """Wait for the IOPub idle and shell reply that belong to one execute request."""

    def __init__(
        self,
        client: Any,
        on_message: Callable[[dict[str, Any]], None] | None = None,
        abort_check: Callable[[], bool] | None = None,
    ) -> None:
        self._client = client
        self._on_message = on_message
        self._abort_check = abort_check

    def _raise_if_aborted(self) -> None:
        if self._abort_check is not None and self._abort_check():
            raise ExecutionCancelled("EXECUTION_CANCELLED: execution cancelled")

    def collect(self, message_id: str, timeout: int) -> tuple[dict[str, Any], dict[str, Any]]:
        normalizer = JupyterMessageNormalizer()
        deadline = time.monotonic() + timeout
        while True:
            self._raise_if_aborted()
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise TimeoutError("EXECUTION_TIMEOUT: Step exceeded its execution limit")
            try:
                message = self._client.get_iopub_msg(timeout=min(remaining, 1))
            except Empty:
                continue
            if message.get("parent_header", {}).get("msg_id") != message_id:
                continue
            if self._on_message is not None:
                self._on_message(message)
            normalizer.consume(message)
            if message.get("msg_type") == "status" and message.get("content", {}).get("execution_state") == "idle":
                break

        reply = self._wait_for_reply(message_id, deadline)
        normalizer.record_reply(reply.get("content", {}))
        output = normalizer.to_dict()
        output["plots"] = normalizer.legacy_plots()
        return output, reply.get("content", {})

    def _wait_for_reply(self, message_id: str, deadline: float) -> dict[str, Any]:
        while True:
            self._raise_if_aborted()
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise TimeoutError("EXECUTION_TIMEOUT: Kernel reply was not received")
            try:
                reply = self._client.get_shell_msg(timeout=min(remaining, 0.5))
            except Empty:
                continue
            if reply.get("parent_header", {}).get("msg_id") == message_id:
                return reply
