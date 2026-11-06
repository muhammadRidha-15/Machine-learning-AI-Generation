"""Diagnostic record wire types; authority: fixtures/diagnostics/schema_v1.json."""
from typing import Literal, NotRequired, TypedDict

LogLevel = Literal['DEBUG', 'INFO', 'WARN', 'ERROR']
Component = Literal['rust_backend', 'python_engine', 'frontend_ui']
Event = Literal['operation', 'provider_attempt', 'dropped_records', 'logger_degraded']
Operation = Literal['startup', 'shutdown', 'sidecar', 'upload', 'profiling', 'objective', 'planning', 'chat', 'recommendation', 'step_execution', 'session', 'training', 'evaluation', 'visualization', 'export', 'project_save', 'project_open', 'package', 'settings', 'memory', 'background_job', 'frontend', 'logger', 'unknown']
Stage = Literal['start', 'validation', 'ast_validation', 'execution', 'transport', 'provider', 'parse', 'persistence', 'publish', 'shutdown', 'terminal', 'unknown']
Outcome = Literal['success', 'failed', 'cancelled', 'blocked']
Role = Literal['occurrence', 'propagation', 'attempt', 'terminal']
ErrorCode = Literal['unknown', 'timeout', 'ast_rejected', 'authentication', 'forbidden', 'rate_limited', 'provider_server_error', 'provider_http_error', 'io_error', 'quota_exceeded', 'invalid_record']
CauseCategory = Literal['unknown', 'timeout', 'validation', 'authentication', 'network', 'provider', 'io', 'quota', 'internal']
SourceLocation = Literal['commands::pipeline::execution::cmd_run_step', 'ai::providers::router::ProviderRouter::route', 'unknown']

class DiagnosticRecord(TypedDict):
    schema_version: Literal[1]
    timestamp: str
    level: LogLevel
    component: Component
    event: Event
    event_id: str
    operation: Operation
    stage: Stage
    outcome: Outcome
    role: Role
    app_version: str
    process_instance_id: str
    error_code: NotRequired[ErrorCode]
    cause_category: NotRequired[CauseCategory]
    source_location: NotRequired[SourceLocation]
    request_id: NotRequired[str]
    execution_id: NotRequired[str]
    step_id: NotRequired[str]
    project_session_id: NotRequired[str]
    python_session_id: NotRequired[str]
    cause_event_id: NotRequired[str]
    duration_ms: NotRequired[int]
