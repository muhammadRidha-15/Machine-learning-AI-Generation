// filepath: src/commands/model.rs

use tauri::State;
use crate::state::AppState;

#[tauri::command]
pub async fn train_model(
    state: State<'_, AppState>,
    csv_path: Option<String>,
    target_column: String,
    task_type: String,
    algorithm: String,
    hyperparameters: Option<serde_json::Value>,
    train_ratio: Option<f64>,
    random_state: Option<u64>,
    cv_folds: Option<u64>,
    candidates: Option<Vec<String>>,
    tuning_mode: Option<String>,
) -> Result<serde_json::Value, String> {
    let effective_path = csv_path.or_else(|| state.session.get_csv_path().ok().flatten());

    let result = state
        .python_client
        .train_model(
            effective_path.as_deref(),
            &target_column,
            &task_type,
            &algorithm,
            hyperparameters,
            train_ratio,
            random_state,
            cv_folds,
            candidates,
            tuning_mode.as_deref(),
        )
        .await?;

    let _ = state.session.set_last_training_result(result.clone());
    Ok(result)
}

#[tauri::command]
pub async fn cmd_export_trained_model(
    destination_path: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let last_res = state.session.get_last_training_result()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "Belum ada model yang dilatih pada sesi ini".to_string())?;

    let model_path = last_res.get("model_path")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Lokasi file model tidak ditemukan dalam hasil pelatihan".to_string())?;

    let src = std::path::Path::new(model_path);
    if !src.exists() {
        return Err(format!("File model artefak tidak ditemukan di {}", model_path));
    }

    let dest = std::path::Path::new(&destination_path);
    if let Some(parent) = dest.parent() {
        let _ = std::fs::create_dir_all(parent);
    }

    std::fs::copy(src, dest)
        .map_err(|e| format!("Gagal menyalin model ke {}: {}", destination_path, e))?;

    Ok(format!("Model berhasil disimpan di {}", destination_path))
}
