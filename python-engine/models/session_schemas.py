from typing import Any, Literal, Optional

from pydantic import BaseModel, Field


class CreateSessionRequest(BaseModel):
    csv_path: str
    target_column: Optional[str] = None


class ExecuteStepRequest(BaseModel):
    code: str
    target_column: Optional[str] = None
    step_type: Optional[str] = None


class ReplaySessionRequest(BaseModel):
    """Portable execution history supplied by a validated project archive."""

    manifest: dict[str, Any]


class RichDisplay(BaseModel):
    mime_type: str
    data: str
    is_base64: bool


class ExecutionError(BaseModel):
    error_code: str
    exception_name: str
    exception_message: str
    traceback: str


class ExecutionDiagnostics(BaseModel):
    execution_count: Optional[int] = None
    states: list[str] = Field(default_factory=list)
    discarded_display_count: int = 0
    truncated: bool = False


class JupyterExecutionOutput(BaseModel):
    preview: Optional[str] = None
    displays: list[RichDisplay] = Field(default_factory=list)
    error: Optional[ExecutionError] = None
    diagnostics: ExecutionDiagnostics = Field(default_factory=ExecutionDiagnostics)


class ExecuteStepResponse(BaseModel):
    """Backward-compatible stateful execution result exposed to Rust."""

    success: bool
    stdout: str = ""
    stderr: str = ""
    execution_time_ms: int = 0
    plots: list[str] = Field(default_factory=list)
    new_profile: Optional[dict[str, Any]] = None
    runtime_summary: Optional[dict[str, Any]] = None
    execution_output: Optional[JupyterExecutionOutput] = None
    rollback: Optional[dict[str, bool]] = None
    error_code: Optional[str] = None
    recovery_action: Optional[Literal["retry", "reset_session"]] = None
    kernel_action: Optional[str] = None
    cancelled: Optional[bool] = None


class SessionHealthResponse(BaseModel):
    """Caller-safe stateful session status."""

    status: str


class SessionMutationResponse(BaseModel):
    success: bool
    message: str
    profile: Optional[dict[str, Any]] = None
