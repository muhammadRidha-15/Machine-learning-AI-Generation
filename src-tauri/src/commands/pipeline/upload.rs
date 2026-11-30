// filepath: src/commands/pipeline/upload.rs

use serde::Serialize;
use std::path::Path;
use tauri::{AppHandle, Manager, State};
use uuid::Uuid;

use super::dataset_review::validate_source;
use crate::ai::DatasetAccessMode;
use crate::models::{DatasetProfile, SessionInfo};
use crate::state::AppState;

#[derive(Serialize)]
pub(crate) struct ReviewedUpload {
    csv_path: String,
    profile: DatasetProfile,
}

#[tauri::command]
pub(crate) async fn cmd_upload_csv(
    app: AppHandle,
    path: String,
    fingerprint: String,
    selected: Vec<usize>,
    state: State<'_, AppState>,
) -> Result<ReviewedUpload, String> {
    let _operation = state.workspace_operation()?;
    validate_source(&path)?;
    let file_name = Path::new(&path)
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or("Nama file CSV tidak valid.")?;
    let session_id = Uuid::new_v4().to_string();
    let directory = app
        .path()
        .app_data_dir()
        .map_err(|_| "Direktori proyek tidak tersedia.")?
        .join("projects")
        .join(&session_id);
    tokio::fs::create_dir_all(&directory)
        .await
        .map_err(|_| "Direktori proyek tidak dapat dibuat.")?;
    let work_path = directory.join(file_name);
    let result = async {
        state
            .python_client
            .project_dataset(&path, &fingerprint, &selected, &work_path)
            .await
            .map_err(|_| {
                "Dataset kerja tidak dapat disiapkan. Jika CSV berubah, batalkan dan impor ulang."
            })?;
        activate_reviewed_csv(
            &state,
            work_path.to_string_lossy().into_owned(),
            file_name.to_owned(),
            session_id,
        )
        .await
    }
    .await;
    if result.is_err() {
        let _ = tokio::fs::remove_file(&work_path).await;
        let _ = tokio::fs::remove_dir(&directory).await;
    }
    result
}

async fn activate_reviewed_csv(
    state: &AppState,
    path: String,
    dataset_name: String,
    session_id: String,
) -> Result<ReviewedUpload, String> {
    let old_python_session_id = state.session.get_python_session_id()?;
    let (python_sid, raw) = match state.python_client.create_session(&path, None).await {
        Ok((sid, raw)) => (Some(sid), raw),
        Err(_) => (
            None,
            state
                .python_client
                .profile_dataset(&path)
                .await
                .map_err(|_| "Dataset kerja tidak dapat diprofilkan.")?,
        ),
    };
    let prepared = (|| {
        let profile: DatasetProfile =
            serde_json::from_value(raw).map_err(|_| "Profil dataset kerja tidak valid.")?;
        state
            .db()?
            .create_reviewed_session(&session_id, &dataset_name, &path)
            .map_err(|_| "Sesi dataset kerja tidak dapat disimpan.")?;
        Ok::<_, String>(profile)
    })();
    let profile = match prepared {
        Ok(profile) => profile,
        Err(error) => {
            if let Some(sid) = python_sid {
                let _ = state.python_client.end_session(&sid).await;
            }
            return Err(error);
        }
    };

    // Phase 5: Partial Finalize sesi lama jika ada langkah yang memiliki generated_script
    if let Ok(Some(old_session)) = state.session.get_current_session() {
        if let Ok(db) = state.db() {
            if let Ok(steps) = db.get_session_steps(&old_session.id) {
                let executed: Vec<_> = steps
                    .into_iter()
                    .filter(|s| s.generated_script.is_some())
                    .collect();
                if !executed.is_empty() {
                    let steps_json = serde_json::to_string(&executed).unwrap_or_default();
                    let old_profile = state.session.get_dataset_profile().ok().flatten();
                    let old_profile_json = old_profile
                        .as_ref()
                        .map(|p| serde_json::to_string(p).unwrap_or_default())
                        .unwrap_or_default();
                    let old_hash = old_profile
                        .as_ref()
                        .map(|p| crate::ai::memory_retriever::calculate_dataset_structural_hash(p));
                    let old_prob_type = old_profile
                        .as_ref()
                        .and_then(|p| p.problem_type.clone())
                        .unwrap_or_else(|| "classification".into());

                    if let Err(mem_err) = db.save_episodic_memory(
                        &old_session.id,
                        &old_session.dataset_name,
                        old_hash.as_deref(),
                        &old_profile_json,
                        &old_prob_type,
                        None,
                        &steps_json,
                        None,
                        Some("accuracy"),
                    ) {
                        eprintln!("[upload] Warning: Failed to auto-save episodic memory for previous session: {}", mem_err);
                    }
                }
            }
        }
    }

    let session_info = SessionInfo {
        id: session_id,
        dataset_name,
    };
    state.session.restore_import(
        path.clone(),
        python_sid,
        Some(profile.clone()),
        session_info,
        Some(DatasetAccessMode::ReviewedColumns),
    )?;
    if let Some(old_sid) = old_python_session_id {
        if let Err(error) = state.python_client.end_session(&old_sid).await {
            eprintln!("[upload] Failed to clean up previous kernel: {error}");
        }
    }

    // Trigger column advisor analysis
    let target_col = profile.target_candidates.first().map(|s| s.as_str());
    match state
        .python_client
        .call_column_advisor(&path, target_col)
        .await
    {
        Ok(advisor_results) => {
            if let Err(e) = state.session.set_column_advisor(advisor_results) {
                eprintln!(
                    "[upload] Warning: Failed to store column advisor results: {}",
                    e
                );
            }
        }
        Err(e) => {
            eprintln!(
                "[upload] Warning: Column advisor analysis failed: {}. Using fallback.",
                e
            );
            let fallback = state
                .session
                .build_fallback_column_advisor(&profile, target_col);
            let _ = state.session.set_column_advisor(fallback);
        }
    }

    Ok(ReviewedUpload {
        csv_path: path,
        profile,
    })
}
