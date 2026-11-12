// filepath: src/commands/pipeline/decisions.rs

use tauri::State;
use crate::state::AppState;
use crate::models::memory::SaveCustomStepInput;

#[tauri::command]
pub async fn cmd_approve_step(
    step_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let _operation = state.workspace_operation()?;
    let db = state.db()?;
    db.update_step_decision(&step_id, "approved")
        .map_err(|e| format!("Gagal update step: {}", e))?;

    // Auto-save step yang di-approve ke procedural_memory
    if let Ok(Some(session)) = state.session.get_current_session() {
        if let Ok(steps) = db.get_session_steps(&session.id) {
            if let Some(step) = steps.into_iter().find(|s| s.id == step_id) {
                // Guard: Jika step berasal dari library AI, increment usage & skip re-validasi
                if step.memory_used.as_deref() == Some("library") {
                    if let Some(ref script) = step.generated_script {
                        let _ = db.increment_library_step_usage(&step.step_type, script);
                    }
                    return Ok(());
                }

                let excluded = matches!(
                    step.step_type.as_str(),
                    "load_data" | "training" | "evaluation"
                );

                if !excluded {
                    if let Some(ref script) = step.generated_script {
                        if !script.trim().is_empty() {
                            let is_user_created = step.step_type == "custom"
                                || step.step_type == "custom_transformation";

                            let input = SaveCustomStepInput {
                                step_type: step.step_type,
                                step_name: step.step_name,
                                python_script: script.clone(),
                                trigger_condition: step.reason,
                                dataset_pattern: None,
                                score_improvement: 0.01,
                                session_id: session.id,
                                is_user_created,
                                is_library_validated: false,
                                validation_reasoning: None,
                            };

                            let _ = db.upsert_procedural_memory(&input);
                        }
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
