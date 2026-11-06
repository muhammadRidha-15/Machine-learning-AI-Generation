// filepath: src-tauri/src/commands/diagnostics.rs
//! Restricted desktop actions for local diagnostics.
use std::path::Path;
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
