// Wire contract: fixtures/diagnostics/schema_v1.json.
export const DIAGNOSTICS_UI_EVENT = 'diagnostics:ui' as const;

export type LogLevel = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';
export type Component = 'rust_backend' | 'python_engine' | 'frontend_ui';
export type Event = 'operation' | 'provider_attempt' | 'dropped_records' | 'logger_degraded';
export type Operation = 'startup' | 'shutdown' | 'sidecar' | 'upload' | 'profiling' | 'objective' | 'planning' | 'chat' | 'recommendation' | 'step_execution' | 'session' | 'training' | 'evaluation' | 'visualization' | 'export' | 'project_save' | 'project_open' | 'package' | 'settings' | 'memory' | 'background_job' | 'frontend' | 'logger' | 'unknown';
export type Stage = 'start' | 'validation' | 'ast_validation' | 'execution' | 'transport' | 'provider' | 'parse' | 'persistence' | 'publish' | 'shutdown' | 'terminal' | 'unknown';
export type Outcome = 'success' | 'failed' | 'cancelled' | 'blocked';
export type Role = 'occurrence' | 'propagation' | 'attempt' | 'terminal';
export type ErrorCode = 'unknown' | 'timeout' | 'ast_rejected' | 'authentication' | 'forbidden' | 'rate_limited' | 'provider_server_error' | 'provider_http_error' | 'io_error' | 'quota_exceeded' | 'invalid_record';
export type CauseCategory = 'unknown' | 'timeout' | 'validation' | 'authentication' | 'network' | 'provider' | 'io' | 'quota' | 'internal';
export type SourceLocation = 'commands::pipeline::execution::cmd_run_step' | 'ai::providers::router::ProviderRouter::route' | 'unknown';

export interface DiagnosticRecord {
  schema_version: 1;
  timestamp: string;
  level: LogLevel;
  component: Component;
  event: Event;
  event_id: string;
  operation: Operation;
  stage: Stage;
  outcome: Outcome;
  role: Role;
  app_version: string;
  process_instance_id: string;
  error_code?: ErrorCode;
  cause_category?: CauseCategory;
  source_location?: SourceLocation;
  request_id?: string;
  execution_id?: string;
  step_id?: string;
  project_session_id?: string;
  python_session_id?: string;
  cause_event_id?: string;
  duration_ms?: number;
}

export interface DiagnosticsUiEvent {
  schema_version: 1;
  event_id: string;
  request_id: string;
  execution_id?: string;
  origin_window_id: string;
  operation: Operation;
  phase: 'attempt' | 'terminal';
  outcome: Outcome;
  error_code?: ErrorCode;
  provider?: 'openai' | 'claude' | 'gemini' | '9router';
  incident_key?: string;
  fallback_used?: boolean;
  cause_category?: CauseCategory;
}
