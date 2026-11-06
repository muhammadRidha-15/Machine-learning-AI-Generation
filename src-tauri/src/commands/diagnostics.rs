// filepath: src-tauri/src/commands/diagnostics.rs
//! Restricted desktop actions for local diagnostics.
use std::path::Path;
use tauri::Manager;
use tauri_plugin_opener::OpenerExt;

#[tauri::command]
pub(crate) async fn cmd_open_log_directory(app: tauri::AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = crate::diagnostics::writer::log_directory()
            .map_err(|_| "log_directory_unavailable".to_string())?;
        open_directory(&path, |path| app.opener().open_path(path, None::<&str>))
    })
    .await
    .map_err(|_| "log_directory_open_failed".to_string())?
}

const MAX_FRONTEND_EVENT_BYTES: usize = 4096;
const FRONTEND_EVENTS_PER_MINUTE: u32 = 60;

#[tauri::command]
pub(crate) fn cmd_log_frontend_event(
    window: tauri::WebviewWindow,
    event: serde_json::Value,
) -> Result<(), String> {
    let event = validate_frontend_event(event, window.label())?;
    static RATE: std::sync::OnceLock<std::sync::Mutex<(std::time::Instant, u32)>> =
        std::sync::OnceLock::new();
    let mut rate = RATE
        .get_or_init(|| std::sync::Mutex::new((std::time::Instant::now(), 0)))
        .try_lock()
        .map_err(|_| "diagnostic_rate_limited".to_string())?;
    if rate.0.elapsed() >= std::time::Duration::from_secs(60) {
        *rate = (std::time::Instant::now(), 0);
    }
    if rate.1 >= FRONTEND_EVENTS_PER_MINUTE {
        return Err("diagnostic_rate_limited".to_string());
    }
    rate.1 += 1;
    drop(rate);
    crate::diagnostics::ui_event::emit_diagnostics_ui(window.app_handle(), &event);
    Ok(())
}

fn validate_frontend_event(
    value: serde_json::Value,
    window_label: &str,
) -> Result<crate::diagnostics::models::DiagnosticsUiEvent, String> {
    if serde_json::to_vec(&value)
        .map_err(|_| "invalid_diagnostic_event")?
        .len()
        >= MAX_FRONTEND_EVENT_BYTES
    {
        return Err("invalid_diagnostic_event".into());
    }
    let mut event: crate::diagnostics::models::DiagnosticsUiEvent =
        serde_json::from_value(value).map_err(|_| "invalid_diagnostic_event")?;
    let valid_id = |id: &str| {
        uuid::Uuid::parse_str(id).is_ok_and(|uuid| {
            uuid.get_version_num() == 4
                && uuid.get_variant() == uuid::Variant::RFC4122
                && uuid.hyphenated().to_string() == id
        })
    };
    if event.schema_version != 1
        || !valid_id(&event.event_id)
        || !valid_id(&event.request_id)
        || event
            .execution_id
            .as_deref()
            .is_some_and(|id| !valid_id(id))
        || event.incident_key.is_some()
    {
        return Err("invalid_diagnostic_event".into());
    }
    event.origin_window_id = window_label.to_string();
    Ok(event)
}

fn open_directory<E>(path: &Path, open: impl FnOnce(&str) -> Result<(), E>) -> Result<(), String> {
    std::fs::create_dir_all(path).map_err(|_| "log_directory_unavailable".to_string())?;
    let path = path
        .to_str()
        .ok_or_else(|| "log_directory_unavailable".to_string())?;
    open(path).map_err(|_| "log_directory_open_failed".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frontend_event_rejects_invalid_metadata_and_uses_runtime_origin() {
        let id = uuid::Uuid::new_v4().to_string();
        let mut event = serde_json::json!({"schema_version": 1, "event_id": id, "request_id": id, "origin_window_id": "spoofed", "operation": "frontend", "phase": "terminal", "outcome": "failed"});
        assert_eq!(
            validate_frontend_event(event.clone(), "main")
                .unwrap()
                .origin_window_id,
            "main"
        );
        event["schema_version"] = serde_json::json!(2);
        assert!(validate_frontend_event(event.clone(), "main").is_err());
        event["schema_version"] = serde_json::json!(1);
        event["origin_window_id"] = serde_json::json!("x".repeat(4096));
        assert!(validate_frontend_event(event, "main").is_err());
    }

    #[test]
    fn creates_directory_and_opens_it() {
        let root = std::env::temp_dir().join(format!("mlflow-open-{}", uuid::Uuid::new_v4()));
        let logs = root.join("logs");
        let result = open_directory(&logs, |path| {
            assert_eq!(Path::new(path), logs);
            Ok::<_, ()>(())
        });
        assert_eq!(result, Ok(()));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn reports_safe_errors_without_calling_opener_when_creation_fails() {
        let file = std::env::temp_dir().join(format!("mlflow-open-{}", uuid::Uuid::new_v4()));
        std::fs::write(&file, b"").unwrap();
        let result = open_directory(&file.join("logs"), |_| -> Result<(), ()> {
            panic!("opener must not be called")
        });
        assert_eq!(result, Err("log_directory_unavailable".to_string()));
        std::fs::remove_file(file).unwrap();
    }

    #[test]
    fn reports_safe_opener_failure() {
        let root = std::env::temp_dir().join(format!("mlflow-open-{}", uuid::Uuid::new_v4()));
        let result = open_directory(&root, |_| Err("sensitive opener details"));
        assert_eq!(result, Err("log_directory_open_failed".to_string()));
        std::fs::remove_dir_all(root).unwrap();
    }
}
