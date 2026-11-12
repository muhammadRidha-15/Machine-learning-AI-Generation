// filepath: src-tauri/src/commands/pipeline/plan_confirmation.rs
use crate::{models::PlannedStep, state::AppState, workspace::algorithm_change};
use tauri::State;

#[tauri::command]
pub async fn cmd_confirm_pipeline_plan(
    session_id: String,
    fingerprint: String,
    algorithm: String,
    steps: Vec<PlannedStep>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let _operation = state.workspace_operation()?;
    let current = algorithm_change::context(&state)?;
    if current.session_id != session_id || current.fingerprint != fingerprint {
        return Err("Workspace berubah. Bangun ulang rencana sebelum konfirmasi.".into());
    }
    let db = state.db()?;
    let stored = db
        .get_session_steps(&session_id)
        .map_err(|e| e.to_string())?;
    if !stored.is_empty() {
        // Algorithm apply already committed these steps; confirmation only reveals
        // them. It must never overwrite an existing pipeline or reset its history.
        if stored.len() == steps.len() && stored.iter().zip(&steps).all(|(a, b)| a.id == b.id) {
            return Ok(());
        }
        return Err("Pipeline sudah aktif. Gunakan Ubah pada Objective Spec.".into());
    }
    db.save_initial_pipeline(&session_id, &algorithm, "manual", &steps)
}
