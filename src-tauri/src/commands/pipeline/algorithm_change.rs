// filepath: src-tauri/src/commands/pipeline/algorithm_change.rs
use crate::workspace::algorithm_change;
use crate::{
    models::{
        algorithm_change::{AlgorithmChangeContext, AlgorithmChangeResult},
        ObjectiveSpec,
    },
    state::AppState,
};
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn cmd_algorithm_change_context(
    state: State<'_, AppState>,
) -> Result<AlgorithmChangeContext, String> {
    let _operation = state.workspace_operation()?;
    algorithm_change::context(&state)
}

#[tauri::command]
pub async fn cmd_apply_algorithm_change(
    session_id: String,
    fingerprint: String,
    spec: ObjectiveSpec,
    confirmed: bool,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<AlgorithmChangeResult, String> {
    let _operation = state.workspace_operation()?;
    algorithm_change::apply(session_id, fingerprint, spec, confirmed, app, &state).await
}
