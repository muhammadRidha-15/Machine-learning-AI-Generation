// filepath: src-tauri/src/commands/pipeline/plan_preview.rs
use crate::{
    models::{algorithm_change::PipelinePreviewResult, ObjectiveSpec},
    state::AppState,
    workspace::pipeline_preview,
};
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn cmd_preview_pipeline(
    session_id: String,
    fingerprint: String,
    spec: ObjectiveSpec,
    user_overrode_warning: bool,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<PipelinePreviewResult, String> {
    let _operation = state.workspace_operation()?;
    pipeline_preview::prepare(
        session_id,
        fingerprint,
        spec,
        user_overrode_warning,
        app,
        &state,
    )
    .await
}
