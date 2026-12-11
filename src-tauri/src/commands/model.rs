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
) -> Result<serde_json::Value, String> {
    let _operation = state.workspace_operation()?;
    let session = state.session.get_current_session()?.ok_or("Tidak ada sesi aktif.")?;
    state.db()?.mark_training_started(&session.id)?;
    let effective_path = csv_path.or_else(|| state.session.get_csv_path().ok().flatten());

    let text_columns = state
        .session
        .get_dataset_profile()
        .ok()
        .flatten()
        .map(|profile| profile.text_cols)
        .unwrap_or_default();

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
            if text_columns.is_empty() {
                None
            } else {
                Some(text_columns.as_slice())
            },
        )
        .await?;

    let _ = state.session.set_last_training_result(result.clone());
    Ok(result)
}
