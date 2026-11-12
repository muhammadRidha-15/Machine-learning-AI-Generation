// filepath: src/commands/pipeline/upload.rs

use tauri::State;
use crate::state::AppState;
use crate::models::{DatasetProfile, SessionInfo};

use uuid::Uuid;

#[tauri::command]
pub async fn cmd_upload_csv(
    path: String,
    state: State<'_, AppState>,
) -> Result<DatasetProfile, String> {
    let _operation = state.workspace_operation()?;
    // Validasi file
    let metadata = std::fs::metadata(&path)
        .map_err(|e| format!("File tidak ditemukan: {}", e))?;

    if !path.to_lowercase().ends_with(".csv") {
        return Err("File harus berekstensi .csv".to_string());
    }

    if metadata.len() > 50 * 1024 * 1024 {
        return Err("File terlalu besar (maksimal 50MB)".to_string());
    }

    state.python_client.ensure_alive().await.map_err(|e| e.to_string())?;

    // Phase 5: Partial Finalize sesi lama jika ada langkah yang memiliki generated_script
    if let Ok(Some(old_session)) = state.session.get_current_session() {
        if let Ok(db) = state.db() {
            if let Ok(steps) = db.get_session_steps(&old_session.id) {
                let executed: Vec<_> = steps.into_iter().filter(|s| s.generated_script.is_some()).collect();
                if !executed.is_empty() {
                    let steps_json = serde_json::to_string(&executed).unwrap_or_default();
                    let old_profile = state.session.get_dataset_profile().ok().flatten();
                    let old_profile_json = old_profile.as_ref().map(|p| serde_json::to_string(p).unwrap_or_default()).unwrap_or_default();
                    let old_hash = old_profile.as_ref().map(|p| crate::ai::memory_retriever::calculate_dataset_structural_hash(p));
                    let old_prob_type = old_profile.as_ref().and_then(|p| p.problem_type.clone()).unwrap_or_else(|| "classification".into());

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

    let old_python_session_id = state.session.get_python_session_id()?;
    let (python_sid, profile) = match state.python_client.create_session(&path, None).await {
        Ok((sid, raw)) => {
            let prof: DatasetProfile = serde_json::from_value(raw)
                .map_err(|e| format!("Parse profil gagal: {}", e))?;
            (Some(sid), prof)
        }
        Err(session_err) => {
            let raw = state.python_client
                .profile_dataset(&path)
                .await
                .map_err(|profile_err| format!("Profiling gagal: {} | {}", session_err, profile_err))?;
            let prof: DatasetProfile = serde_json::from_value(raw)
                .map_err(|e| format!("Parse profil gagal: {}", e))?;
            (None, prof)
        }
    };

    // Buat session baru di SQLite
    let session_id = Uuid::new_v4().to_string();
    let dataset_name = std::path::Path::new(&path)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("unknown.csv")
        .to_string();

    {
        let db = state.db()?;
        db.create_session(&session_id, &dataset_name)
            .map_err(|e| format!("Gagal buat session: {}", e))?;
        db.set_session_source(&session_id, &path)?;
    }

    // Simpan ke state
    let session_info = SessionInfo { id: session_id, dataset_name };
    state.session.store_upload(path.clone(), python_sid, profile.clone(), session_info)?;
    if let Some(old_sid) = old_python_session_id {
        if let Err(error) = state.python_client.end_session(&old_sid).await {
            eprintln!("[upload] Failed to clean up previous kernel: {error}");
        }
    }

    // Trigger column advisor analysis
    let target_col = profile.target_candidates.first().map(|s| s.as_str());
    match state.python_client.call_column_advisor(&path, target_col).await {
        Ok(advisor_results) => {
            if let Err(e) = state.session.set_column_advisor(advisor_results) {
                eprintln!("[upload] Warning: Failed to store column advisor results: {}", e);
            }
        }
        Err(e) => {
            eprintln!("[upload] Warning: Column advisor analysis failed: {}. Using fallback.", e);
            let fallback = state.session.build_fallback_column_advisor(&profile, target_col);
            let _ = state.session.set_column_advisor(fallback);
        }
    }

    Ok(profile)
}

#[tauri::command]
pub async fn cmd_profile_secondary_csv(
    path: String,
    state: State<'_, AppState>,
) -> Result<DatasetProfile, String> {
    let metadata = std::fs::metadata(&path)
        .map_err(|e| format!("File tidak ditemukan: {}", e))?;

    if !path.to_lowercase().ends_with(".csv") {
        return Err("File harus berekstensi .csv".to_string());
    }

    if metadata.len() > 50 * 1024 * 1024 {
        return Err("File terlalu besar (maksimal 50MB)".to_string());
    }

    let _ = state.session.add_secondary_csv(path.clone());

    state.python_client.ensure_alive().await.map_err(|e| e.to_string())?;

    let raw = state.python_client
        .profile_dataset(&path)
        .await
        .map_err(|profile_err| format!("Profiling secondary gagal: {}", profile_err))?;

    let profile: DatasetProfile = serde_json::from_value(raw)
        .map_err(|e| format!("Parse profil gagal: {}", e))?;

    Ok(profile)
}

#[tauri::command]
pub async fn cmd_sync_secondary_csvs(
    paths: Vec<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let _operation = state.workspace_operation()?;
    state.session.set_secondary_csvs(paths)
}
