// filepath: src/commands/pipeline/export.rs

use tauri::State;
use crate::state::AppState;

#[tauri::command]
pub async fn cmd_export_file(
    dest_path: String,
    source_path: Option<String>,
    content: Option<String>,
) -> Result<(), String> {
    if let Some(src) = source_path {
        std::fs::copy(&src, &dest_path)
            .map_err(|e| format!("Gagal menyalin file dataset: {}", e))?;
    } else if let Some(text) = content {
        std::fs::write(&dest_path, text)
            .map_err(|e| format!("Gagal menyimpan file kode: {}", e))?;
    } else {
        return Err("Tidak ada konten atau file sumber untuk diekspor".to_string());
    }
    Ok(())
}

#[tauri::command]
pub async fn cmd_export_dataset_from_session(
    dest_path: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let session_id_opt = state.session.get_python_session_id()?;
    let sid = session_id_opt.ok_or_else(|| "Tidak ada sesi Python aktif".to_string())?;

    let temp_csv = state.python_client
        .export_session_csv(&sid)
        .await
        .map_err(|e| format!("Gagal mengekspor dataset: {}", e))?;

    std::fs::copy(&temp_csv, &dest_path)
        .map_err(|e| format!("Gagal menyimpan dataset ke tujuan: {}", e))?;

    let _ = std::fs::remove_file(temp_csv);
    Ok(())
}

#[tauri::command]
pub async fn cmd_end_python_session(
    state: State<'_, AppState>,
) -> Result<(), String> {
    let session_id_opt = state.session.take_python_session_id()?;
    if let Some(sid) = session_id_opt {
        let _ = state.python_client.end_session(&sid).await;
    }
    Ok(())
}

#[tauri::command]
pub async fn cmd_finalize_session(
    user_feedback: Option<String>,
    notes: Option<String>,
    state: State<'_, AppState>,
) -> Result<i64, String> {
    let session = state.session.get_current_session()?
        .ok_or_else(|| "Tidak ada sesi aktif untuk difinalisasi".to_string())?;

    let profile = state.session.require_dataset_profile()?;
    let profile_json = serde_json::to_string(&profile).unwrap_or_default();
    let dataset_hash = crate::ai::memory_retriever::calculate_dataset_structural_hash(&profile);

    let (steps_json, final_accuracy, algorithm, approved_steps) = {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        let steps = db.get_session_steps(&session.id).map_err(|e| e.to_string())?;
        let steps_json = serde_json::to_string(&steps).unwrap_or_default();

        let details = db.get_session_details(&session.id).ok().flatten();
        let algo = details.as_ref().and_then(|d| d.2.clone());
        let mut final_acc = details.as_ref().and_then(|d| d.3);

        if final_acc.is_none() {
            if let Ok(Some(last_tr)) = state.session.get_last_training_result() {
                if let Some(metrics) = last_tr.get("metrics") {
                    final_acc = metrics.get("accuracy")
                        .or_else(|| metrics.get("r2"))
                        .or_else(|| metrics.get("f1"))
                        .or_else(|| metrics.get("val_accuracy"))
                        .or_else(|| metrics.get("roc_auc"))
                        .and_then(|v| v.as_f64());
                }
            }
            if let Some(acc) = final_acc {
                if let Err(db_err) = db.update_session_accuracy(&session.id, acc) {
                    eprintln!("[export] Warning: Failed to update session accuracy: {}", db_err);
                }
            }
        }

        let approved_steps: Vec<_> = steps.into_iter()
            .filter(|s| {
                let is_excluded = matches!(
                    s.step_type.as_str(),
                    "load_data" | "training" | "evaluation" | "download_model"
                );
                !is_excluded
                    && (s.user_decision.as_deref() == Some("approved") || s.reason.contains("User decision: Some(\"approved\")") || s.reason.contains("User decision: Some(approved)"))
                    && s.generated_script.as_ref().map(|sc| !sc.trim().is_empty()).unwrap_or(false)
            })
            .collect();

        (steps_json, final_acc, algo, approved_steps)
    };

    let db = state.db.lock().map_err(|e| e.to_string())?;
    let id = db.save_episodic_memory(
        &session.id,
        &session.dataset_name,
        Some(&dataset_hash),
        &profile_json,
        profile.problem_type.as_deref().unwrap_or("classification"),
        algorithm.as_deref(),
        &steps_json,
        final_accuracy,
        Some("accuracy"),
    ).map_err(|e| format!("Gagal menyimpan episodic memory: {}", e))?;

    for step in approved_steps {
        if let Some(script) = step.generated_script {
            if !script.trim().is_empty() {
                let is_user_created = step.step_type == "custom"
                    || step.step_type == "custom_transformation";

                let input = crate::models::SaveCustomStepInput {
                    step_type: step.step_type.clone(),
                    step_name: step.step_name.clone(),
                    python_script: script,
                    trigger_condition: step.reason.clone(),
                    dataset_pattern: None,
                    score_improvement: final_accuracy.unwrap_or(0.01),
                    session_id: session.id.clone(),
                    is_user_created,
                    is_library_validated: false,
                    validation_reasoning: None,
                };
                if let Err(save_err) = crate::ai::self_learning::save_user_step_on_improvement(&db, &input) {
                    eprintln!("[export] Warning: Failed to save user step to library on improvement: {}", save_err);
                }
            }
        }
    }

    let _ = user_feedback;
    let _ = notes;

    Ok(id)
}
