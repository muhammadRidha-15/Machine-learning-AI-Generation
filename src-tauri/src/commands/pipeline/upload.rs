// filepath: src/commands/pipeline/upload.rs

use tauri::State;
use crate::state::AppState;
use crate::models::{DatasetProfile, SessionInfo};
use crate::utils::lock::LockExt;
use uuid::Uuid;

#[tauri::command]
pub async fn cmd_upload_csv(
    path: String,
    state: State<'_, AppState>,
) -> Result<DatasetProfile, String> {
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

    let (python_sid, profile) = match state.python_client.create_session(&path).await {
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

    // Simpan ke state
    *state.current_csv.lock_safe()? = Some(path.clone());
    *state.python_session_id.lock_safe()? = python_sid;
    *state.dataset_profile.lock_safe()? = Some(profile.clone());

    // Buat session baru di SQLite
    let session_id = Uuid::new_v4().to_string();
    let dataset_name = std::path::Path::new(&path)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("unknown.csv")
        .to_string();

    {
        let db = state.db.lock_safe()?;
        db.create_session(&session_id, &dataset_name)
            .map_err(|e| format!("Gagal buat session: {}", e))?;
    }

    *state.current_session.lock_safe()? = Some(
        SessionInfo { id: session_id, dataset_name }
    );

    Ok(profile)
}
