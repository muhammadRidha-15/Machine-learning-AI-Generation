// filepath: src-tauri/src/diagnostics/runtime.rs
//! Best-effort diagnostic bootstrap and safe failure records.
use std::sync::OnceLock;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use uuid::Uuid;
use super::models::{
    CauseCategory, Component, DiagnosticRecord, ErrorCode, Event, LogLevel, Operation, Outcome,
    Role, SourceLocation, Stage,
};

use super::writer::{DiagnosticWriter, QueueSender};

static SENDER: OnceLock<QueueSender> = OnceLock::new();
static INSTANCE: OnceLock<Uuid> = OnceLock::new();

/// Start the bounded writer before application setup. Failure must not prevent startup.
pub(crate) fn bootstrap() -> Option<DiagnosticWriter> {
    let instance = *INSTANCE.get_or_init(Uuid::new_v4);
    let writer = DiagnosticWriter::start(instance).ok();
    if let Some(writer) = &writer {
        let _ = SENDER.set(writer.sender.clone());
    }
    std::panic::set_hook(Box::new(|info| {
        // Compiler-provided source locations can contain build-machine paths.
        let location = info.location();
        let file = location
            .and_then(|location| std::path::Path::new(location.file()).file_name())
            .and_then(|name| name.to_str())
            .unwrap_or("unknown");
        let line = location.map(|location| location.line()).unwrap_or(0);
        let _ = std::io::Write::write_fmt(
            &mut std::io::stderr(),
            format_args!("[panic] {file}:{line}\n"),
        );
        record_failure(Operation::Startup, Stage::Unknown, None, None);
    }));
    writer
}

fn timestamp() -> String {
    let seconds = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or(Duration::ZERO)
        .as_secs();
    let days = (seconds / 86400) as i64;
    let z = days + 719468;
    let era = z / 146097;
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let mut year = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = mp + if mp < 10 { 3 } else { -9 };
    year += i64::from(month <= 2);
    let within_day = seconds % 86400;
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}Z",
        within_day / 3600,
        (within_day % 3600) / 60,
        within_day % 60
    )
}

pub(crate) fn record_failure(
    operation: Operation,
    stage: Stage,
    request_id: Option<Uuid>,
    execution_id: Option<Uuid>,
) {
    let (Some(sender), Some(instance)) = (SENDER.get(), INSTANCE.get()) else {
        return;
    };
    let record = DiagnosticRecord {
        schema_version: 1,
        timestamp: timestamp(),
        level: LogLevel::Error,
        component: Component::RustBackend,
        event: Event::Operation,
        event_id: Uuid::new_v4().to_string(),
        operation,
        stage,
        outcome: Outcome::Failed,
        role: Role::Terminal,
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        process_instance_id: instance.to_string(),
        error_code: Some(ErrorCode::Unknown),
        cause_category: Some(CauseCategory::Unknown),
        source_location: Some(if operation == Operation::StepExecution {
            SourceLocation::RunStep
        } else {
            SourceLocation::Unknown
        }),
        request_id: request_id.map(|id| id.to_string()),
        execution_id: execution_id.map(|id| id.to_string()),
        step_id: None,
        project_session_id: None,
        python_session_id: None,
        cause_event_id: None,
        duration_ms: None,
    };
    let _ = sender.try_send(&record);
}

pub(crate) fn record_frontend_event(event: &super::models::DiagnosticsUiEvent) {
    let (Some(sender), Some(instance)) = (SENDER.get(), INSTANCE.get()) else {
        return;
    };
    let record = DiagnosticRecord {
        schema_version: 1,
        timestamp: timestamp(),
        level: match event.outcome {
            Outcome::Failed => LogLevel::Error,
            _ => LogLevel::Info,
        },
        component: Component::FrontendUi,
        event: Event::Operation,
        event_id: event.event_id.clone(),
        operation: event.operation,
        stage: Stage::Execution,
        outcome: event.outcome,
        role: Role::Occurrence,
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        process_instance_id: instance.to_string(),
        error_code: event.error_code,
        cause_category: event.cause_category,
        source_location: None,
        request_id: Some(event.request_id.clone()),
        execution_id: event.execution_id.clone(),
        step_id: None,
        project_session_id: None,
        python_session_id: None,
        cause_event_id: None,
        duration_ms: None,
    };
    let _ = sender.try_send(&record);
}
