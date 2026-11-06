// filepath: src-tauri/src/diagnostics/models.rs
//! Closed diagnostic metadata contract. Free-form messages are intentionally absent.
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) enum LogLevel {
    #[serde(rename = "DEBUG")]
    Debug,
    #[serde(rename = "INFO")]
    Info,
    #[serde(rename = "WARN")]
    Warn,
    #[serde(rename = "ERROR")]
    Error,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) enum Component {
    #[serde(rename = "rust_backend")]
    RustBackend,
    #[serde(rename = "python_engine")]
    PythonEngine,
    #[serde(rename = "frontend_ui")]
    FrontendUi,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) enum Event {
    #[serde(rename = "operation")]
    Operation,
    #[serde(rename = "provider_attempt")]
    ProviderAttempt,
    #[serde(rename = "dropped_records")]
    DroppedRecords,
    #[serde(rename = "logger_degraded")]
    LoggerDegraded,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) enum Operation {
    #[serde(rename = "startup")]
    Startup,
    #[serde(rename = "shutdown")]
    Shutdown,
    #[serde(rename = "sidecar")]
    Sidecar,
    #[serde(rename = "upload")]
    Upload,
    #[serde(rename = "profiling")]
    Profiling,
    #[serde(rename = "objective")]
    Objective,
    #[serde(rename = "planning")]
    Planning,
    #[serde(rename = "chat")]
    Chat,
    #[serde(rename = "recommendation")]
    Recommendation,
    #[serde(rename = "step_execution")]
    StepExecution,
    #[serde(rename = "session")]
    Session,
    #[serde(rename = "training")]
    Training,
    #[serde(rename = "evaluation")]
    Evaluation,
    #[serde(rename = "visualization")]
    Visualization,
    #[serde(rename = "export")]
    Export,
    #[serde(rename = "project_save")]
    ProjectSave,
    #[serde(rename = "project_open")]
    ProjectOpen,
    #[serde(rename = "package")]
    Package,
    #[serde(rename = "settings")]
    Settings,
    #[serde(rename = "memory")]
    Memory,
    #[serde(rename = "background_job")]
    BackgroundJob,
    #[serde(rename = "frontend")]
    Frontend,
    #[serde(rename = "logger")]
    Logger,
    #[serde(rename = "unknown")]
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) enum Stage {
    #[serde(rename = "start")]
    Start,
    #[serde(rename = "validation")]
    Validation,
    #[serde(rename = "ast_validation")]
    AstValidation,
    #[serde(rename = "execution")]
    Execution,
    #[serde(rename = "transport")]
    Transport,
    #[serde(rename = "provider")]
    Provider,
    #[serde(rename = "parse")]
    Parse,
    #[serde(rename = "persistence")]
    Persistence,
    #[serde(rename = "publish")]
    Publish,
    #[serde(rename = "shutdown")]
    Shutdown,
    #[serde(rename = "terminal")]
    Terminal,
    #[serde(rename = "unknown")]
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) enum Outcome {
    #[serde(rename = "success")]
    Success,
    #[serde(rename = "failed")]
    Failed,
    #[serde(rename = "cancelled")]
    Cancelled,
    #[serde(rename = "blocked")]
    Blocked,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) enum Role {
    #[serde(rename = "occurrence")]
    Occurrence,
    #[serde(rename = "propagation")]
    Propagation,
    #[serde(rename = "attempt")]
    Attempt,
    #[serde(rename = "terminal")]
    Terminal,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) enum ErrorCode {
    #[serde(rename = "unknown")]
    Unknown,
    #[serde(rename = "timeout")]
    Timeout,
    #[serde(rename = "ast_rejected")]
    AstRejected,
    #[serde(rename = "authentication")]
    Authentication,
    #[serde(rename = "forbidden")]
    Forbidden,
    #[serde(rename = "rate_limited")]
    RateLimited,
    #[serde(rename = "provider_server_error")]
    ProviderServerError,
    #[serde(rename = "provider_http_error")]
    ProviderHttpError,
    #[serde(rename = "io_error")]
    IoError,
    #[serde(rename = "quota_exceeded")]
    QuotaExceeded,
    #[serde(rename = "invalid_record")]
    InvalidRecord,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) enum CauseCategory {
    #[serde(rename = "unknown")]
    Unknown,
    #[serde(rename = "timeout")]
    Timeout,
    #[serde(rename = "validation")]
    Validation,
    #[serde(rename = "authentication")]
    Authentication,
    #[serde(rename = "network")]
    Network,
    #[serde(rename = "provider")]
    Provider,
    #[serde(rename = "io")]
    Io,
    #[serde(rename = "quota")]
    Quota,
    #[serde(rename = "internal")]
    Internal,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) enum SourceLocation {
    #[serde(rename = "commands::pipeline::execution::cmd_run_step")]
    RunStep,
    #[serde(rename = "ai::providers::router::ProviderRouter::route")]
    ProviderRoute,
    #[serde(rename = "unknown")]
    Unknown,
}

/// Metadata sent to the UI; the wire shape follows `src/shared/types/diagnostics.ts`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct DiagnosticsUiEvent {
    pub schema_version: u8,
    pub event_id: String,
    pub request_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub execution_id: Option<String>,
    pub origin_window_id: String,
    pub operation: Operation,
    pub phase: UiPhase,
    pub outcome: Outcome,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_code: Option<ErrorCode>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub provider: Option<UiProvider>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub incident_key: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fallback_used: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cause_category: Option<CauseCategory>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum UiPhase {
    Attempt,
    Terminal,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub(crate) enum UiProvider {
    #[serde(rename = "openai")]
    OpenAi,
    #[serde(rename = "claude")]
    Claude,
    #[serde(rename = "gemini")]
    Gemini,
    #[serde(rename = "9router")]
    NineRouter,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct DiagnosticRecord {
    pub schema_version: u8,
    pub timestamp: String,
    pub level: LogLevel,
    pub component: Component,
    pub event: Event,
    pub event_id: String,
    pub operation: Operation,
    pub stage: Stage,
    pub outcome: Outcome,
    pub role: Role,
    pub app_version: String,
    pub process_instance_id: String,
    #[serde(
        default,
        deserialize_with = "non_null",
        skip_serializing_if = "Option::is_none"
    )]
    pub error_code: Option<ErrorCode>,
    #[serde(
        default,
        deserialize_with = "non_null",
        skip_serializing_if = "Option::is_none"
    )]
    pub cause_category: Option<CauseCategory>,
    #[serde(
        default,
        deserialize_with = "non_null",
        skip_serializing_if = "Option::is_none"
    )]
    pub source_location: Option<SourceLocation>,
    #[serde(
        default,
        deserialize_with = "non_null",
        skip_serializing_if = "Option::is_none"
    )]
    pub request_id: Option<String>,
    #[serde(
        default,
        deserialize_with = "non_null",
        skip_serializing_if = "Option::is_none"
    )]
    pub execution_id: Option<String>,
    #[serde(
        default,
        deserialize_with = "non_null",
        skip_serializing_if = "Option::is_none"
    )]
    pub step_id: Option<String>,
    #[serde(
        default,
        deserialize_with = "non_null",
        skip_serializing_if = "Option::is_none"
    )]
    pub project_session_id: Option<String>,
    #[serde(
        default,
        deserialize_with = "non_null",
        skip_serializing_if = "Option::is_none"
    )]
    pub python_session_id: Option<String>,
    #[serde(
        default,
        deserialize_with = "non_null",
        skip_serializing_if = "Option::is_none"
    )]
    pub cause_event_id: Option<String>,
    #[serde(
        default,
        deserialize_with = "non_null",
        skip_serializing_if = "Option::is_none"
    )]
    pub duration_ms: Option<u64>,
}

fn non_null<'de, D, T>(deserializer: D) -> Result<Option<T>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: Deserialize<'de>,
{
    T::deserialize(deserializer).map(Some)
}

impl DiagnosticRecord {
    /// Reject invalid metadata before generating a single complete JSONL record.
    pub(crate) fn to_json_line(&self) -> Result<Vec<u8>, &'static str> {
        if self.schema_version != 1
            || !valid_timestamp(&self.timestamp)
            || !valid_version(&self.app_version)
            || !valid_uuid(&self.event_id)
            || !valid_uuid(&self.process_instance_id)
            || self.duration_ms.is_some_and(|v| v > 9_007_199_254_740_991)
        {
            return Err("invalid diagnostic metadata");
        }
        for id in [
            self.request_id.as_deref(),
            self.execution_id.as_deref(),
            self.step_id.as_deref(),
            self.project_session_id.as_deref(),
            self.python_session_id.as_deref(),
            self.cause_event_id.as_deref(),
        ]
        .into_iter()
        .flatten()
        {
            if !valid_uuid(id) {
                return Err("invalid correlation id");
            }
        }
        if self.outcome == Outcome::Failed
            && (self.error_code.is_none()
                || self.cause_category.is_none()
                || self.source_location.is_none())
        {
            return Err("missing failure metadata");
        }
        let mut bytes = serde_json::to_vec(self).map_err(|_| "serialization failed")?;
        bytes.push(b'\n');
        if bytes.len() > 4096 {
            return Err("record too large");
        }
        Ok(bytes)
    }
}

fn valid_uuid(value: &str) -> bool {
    Uuid::parse_str(value).is_ok_and(|id| {
        id.get_version_num() == 4
            && id.get_variant() == uuid::Variant::RFC4122
            && id.hyphenated().to_string() == value
    })
}

fn valid_version(value: &str) -> bool {
    value.len() <= 32
        && value.split('.').count() == 3
        && value
            .split('.')
            .all(|part| !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit()))
}

fn valid_timestamp(value: &str) -> bool {
    let bytes = value.as_bytes();
    if bytes.len() < 20
        || bytes.len() > 30
        || bytes.last() != Some(&b'Z')
        || bytes[4] != b'-'
        || bytes[7] != b'-'
        || bytes[10] != b'T'
        || bytes[13] != b':'
        || bytes[16] != b':'
    {
        return false;
    }
    if bytes.len() != 20
        && (bytes.len() < 22
            || bytes[19] != b'.'
            || !bytes[20..bytes.len() - 1].iter().all(u8::is_ascii_digit))
    {
        return false;
    }
    let number = |start: usize, end: usize| -> Option<u32> {
        bytes[start..end].iter().try_fold(0_u32, |acc, b| {
            if b.is_ascii_digit() {
                Some(acc * 10 + u32::from(b - b'0'))
            } else {
                None
            }
        })
    };
    let Some((year, month, day, hour, minute, second)) = (|| {
        Some((
            number(0, 4)?,
            number(5, 7)?,
            number(8, 10)?,
            number(11, 13)?,
            number(14, 16)?,
            number(17, 19)?,
        ))
    })() else {
        return false;
    };
    let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
    let days = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap => 29,
        2 => 28,
        _ => 0,
    };
    year > 0 && day > 0 && day <= days && hour < 24 && minute < 60 && second < 60
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ui_event_wire_shape_matches_typescript_contract() {
        let json = serde_json::json!({
            "schema_version": 1,
            "event_id": "e",
            "request_id": "r",
            "origin_window_id": "main",
            "operation": "chat",
            "phase": "terminal",
            "outcome": "success",
            "provider": "9router",
            "fallback_used": true
        });
        let event: DiagnosticsUiEvent = serde_json::from_value(json.clone()).unwrap();
        assert_eq!(serde_json::to_value(event).unwrap(), json);
    }

    #[test]
    fn timestamp_requires_real_utc_date_and_ascii_digits() {
        assert!(valid_timestamp("2024-02-29T23:59:59.123Z"));
        for value in [
            "2023-02-29T23:59:59Z",
            "2024-02-29T23:59:59+00:00",
            "2024-02-29T23:59:a9Z",
            "2024-02-29T23:59:59.Z",
        ] {
            assert!(!valid_timestamp(value));
        }
    }

    #[test]
    fn fixtures_validate_and_serialize_as_one_line() {
        for line in include_str!("../../../fixtures/diagnostics/valid_records.jsonl").lines() {
            let record: DiagnosticRecord = serde_json::from_str(line).unwrap();
            let bytes = record.to_json_line().unwrap();
            assert_eq!(bytes.iter().filter(|&&b| b == b'\n').count(), 1);
        }
        for line in include_str!("../../../fixtures/diagnostics/invalid_records.jsonl").lines() {
            let parsed = serde_json::from_str::<DiagnosticRecord>(line);
            assert!(parsed.is_err() || parsed.unwrap().to_json_line().is_err());
        }
    }
}
