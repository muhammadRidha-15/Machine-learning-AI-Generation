// filepath: src/commands/pipeline/export.rs

use std::path::Path;

use sha2::Digest;
use tauri::{AppHandle, Emitter, Manager, State};
use uuid::Uuid;
use crate::state::AppState;
use crate::models::{ProjectImportResult, ProjectReplayState, SessionInfo};
use crate::workspace::project_archive::{read_project_archive, write_project_archive, ProjectArchiveInput};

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
        let db = state.db()?;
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

    let db = state.db()?;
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

#[tauri::command]
pub async fn cmd_export_project(
    destination_path: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    app.emit("project-replay-progress", serde_json::json!({ "stage": "validating", "status": "running" }))
        .map_err(|error| error.to_string())?;
    let session = state.session.get_current_session()?
        .ok_or_else(|| "Tidak ada proyek aktif untuk diekspor".to_string())?;
    let dataset_path = state.session.require_csv_path()?;
    let objective = state.session.get_objective_spec()?;
    let (algorithm, steps) = {
        let db = state.db()?;
        let details = db.get_session_details(&session.id).map_err(|error| error.to_string())?;
        let algorithm = details.and_then(|detail| detail.2);
        let steps: Vec<crate::models::ProjectStep> = db
            .get_project_steps(&session.id)
            .map_err(|error| error.to_string())?;
        (algorithm, steps)
    };
    let execution_manifest = match state.session.get_python_session_id()? {
        Some(session_id) => state.python_client.get_session_replay_manifest(&session_id).await
            .unwrap_or_else(|_| build_persisted_replay_manifest(&dataset_path, &steps)),
        None => build_persisted_replay_manifest(&dataset_path, &steps),
    };
    write_project_archive(
        Path::new(&destination_path),
        ProjectArchiveInput {
            dataset_path: Path::new(&dataset_path),
            dataset_name: &session.dataset_name,
            source_path_hint: &dataset_path,
            algorithm,
            objective,
            steps: steps.to_vec(),
            execution_manifest,
        },
    )?;
    app.emit("project-replay-progress", serde_json::json!({ "stage": "exported", "status": "success" }))
        .map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn cmd_import_project(
    source_path: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<ProjectImportResult, String> {
    app.emit("project-replay-progress", serde_json::json!({ "stage": "validating", "status": "running" }))
        .map_err(|error| error.to_string())?;
    let restored = read_project_archive(Path::new(&source_path))?;
    let project_id = Uuid::new_v4().to_string();
    let project_dir = app.path().app_data_dir().map_err(|error| error.to_string())?
        .join("projects").join(&project_id);
    std::fs::create_dir_all(&project_dir).map_err(|error| format!("Tidak dapat menyiapkan proyek: {error}"))?;
    let dataset_path = project_dir.join("primary.csv");
    std::fs::write(&dataset_path, &restored.dataset)
        .map_err(|error| format!("Tidak dapat memulihkan dataset: {error}"))?;
    let dataset_path_string = dataset_path.to_string_lossy().to_string();
    let session_id = Uuid::new_v4().to_string();
    {
        let db = state.db()?;
        db.create_session(&session_id, &restored.manifest.session.dataset_name).map_err(|error| error.to_string())?;
        db.set_project_session_metadata(
            &session_id,
            &dataset_path_string,
            restored.manifest.objective.as_ref().map(|objective| objective.problem_type.as_str()),
            restored.manifest.session.algorithm.as_deref(),
        ).map_err(|error| error.to_string())?;
        db.restore_project_steps(&session_id, &restored.manifest.steps).map_err(|error| error.to_string())?;
    }
    app.emit("project-replay-progress", serde_json::json!({ "stage": "kernel", "status": "running" }))
        .map_err(|error| error.to_string())?;
    let target_column = restored.manifest.objective.as_ref().map(|objective| objective.target_column.as_str());
    let (python_session_id, profile) = match state.python_client.create_session(&dataset_path_string, target_column).await {
        Ok(created) => created,
        Err(error) => return Ok(ProjectImportResult {
            session_id,
            dataset_path: dataset_path_string,
            replay: ProjectReplayState { status: "recovery_required".to_string(), failed_step_id: None, message: Some(format!("Project data restored, but the new kernel could not start: {error}")) },
        }),
    };
    let profile = serde_json::from_value(profile).map_err(|error| format!("Profil proyek tidak valid: {error}"))?;
    state.session.store_upload(
        dataset_path_string.clone(),
        Some(python_session_id.clone()),
        profile,
        SessionInfo { id: session_id.clone(), dataset_name: restored.manifest.session.dataset_name.clone() },
    )?;
    if let Some(objective) = restored.manifest.objective.clone() {
        state.session.set_target_column(objective.target_column.clone())?;
        state.session.set_objective_spec(objective)?;
    }
    app.emit("project-replay-progress", serde_json::json!({ "stage": "replaying", "status": "running" }))
        .map_err(|error| error.to_string())?;
    let replay = match state.python_client.replay_session_manifest(&python_session_id, &restored.replay_manifest).await {
        Ok(report) if report.get("success").and_then(serde_json::Value::as_bool) == Some(true) => ProjectReplayState {
            status: "success".to_string(), failed_step_id: None, message: None,
        },
        Ok(report) => ProjectReplayState {
            status: "recovery_required".to_string(),
            failed_step_id: report.get("failed_step_id").and_then(serde_json::Value::as_str).map(str::to_owned),
            message: report.get("error").and_then(serde_json::Value::as_str).map(str::to_owned),
        },
        Err(error) => ProjectReplayState {
            status: "recovery_required".to_string(), failed_step_id: None, message: Some(error.to_string()),
        },
    };
    app.emit("project-replay-progress", serde_json::json!({ "stage": "replayed", "status": replay.status, "failed_step_id": replay.failed_step_id }))
        .map_err(|error| error.to_string())?;
    Ok(ProjectImportResult { session_id, dataset_path: dataset_path_string, replay })
}

fn build_persisted_replay_manifest(dataset_path: &str, steps: &[crate::models::ProjectStep]) -> serde_json::Value {
    let replay_steps = steps.iter().filter_map(|step| {
        (step.status == "success" && step.user_decision.as_deref() == Some("approved"))
            .then(|| step.generated_script.as_ref().map(|code| serde_json::json!({
                "step_id": step.id,
                "position": step.step_order,
                "status": "success",
                "validated": true,
                "replayable": true,
                "code": code,
                "code_sha256": format!("{:x}", sha2::Sha256::digest(code.as_bytes())),
            })))
            .flatten()
    }).collect::<Vec<_>>();
    serde_json::json!({
        "execution_manifest_version": 1,
        "dataset": { "source_path_hint": dataset_path.replace('\\', "/"), "sha256": "" },
        "objective": {},
        "steps": replay_steps,
        "artifacts": [],
    })
}
