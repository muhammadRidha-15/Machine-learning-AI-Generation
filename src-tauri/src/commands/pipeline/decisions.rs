// filepath: src/commands/pipeline/decisions.rs

use tauri::State;
use crate::state::AppState;

#[tauri::command]
pub async fn cmd_approve_step(
    step_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let _operation = state.workspace_operation()?;
    let db = state.db()?;
    db.update_step_decision(&step_id, "approved")
        .map_err(|e| format!("Gagal update step: {}", e))?;

    // Auto-save ke procedural_memory dipindah ke finalisasi: hanya skrip dari
    // pipeline yang lolos quality gate (`test_score > baseline_score`) disimpan.
    // Approve step hanya menaikkan usage bila skrip berasal dari library.
    if let Ok(Some(session)) = state.session.get_current_session() {
        if let Ok(steps) = db.get_session_steps(&session.id) {
            if let Some(step) = steps.into_iter().find(|s| s.id == step_id) {
                if step.memory_used.as_deref() == Some("library") {
                    if let Some(ref script) = step.generated_script {
                        let _ = db.increment_library_step_usage(&step.step_type, script);
                    }
                }
            }
        }
    }

    Ok(())
}

#[tauri::command]
pub async fn cmd_skip_step(
    step_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let _operation = state.workspace_operation()?;
    let db = state.db()?;
    db.update_step_decision(&step_id, "skipped")
        .map_err(|e| format!("Gagal update step: {}", e))?;
    Ok(())
}
