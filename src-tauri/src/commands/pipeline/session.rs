// filepath: src/commands/pipeline/session.rs

use tauri::State;
use serde::{Deserialize, Serialize};
use crate::state::AppState;
use crate::models::{
    ChatMessagePayload, ColumnAdvisorResult, DatasetProfile, ObjectiveSpec, PlannedStep, SessionInfo,
};


#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionRestorePayload {
    pub session_id: String,
    pub dataset_name: String,
    pub dataset_path: Option<String>,
    pub algorithm: Option<String>,
    pub dataset_profile: Option<DatasetProfile>,
    pub objective: Option<ObjectiveSpec>,
    pub planned_steps: Vec<PlannedStep>,
    pub chat_history: Vec<ChatMessagePayload>,
}

#[tauri::command]
pub async fn cmd_list_sessions(
    state: State<'_, AppState>,
) -> Result<Vec<SessionInfo>, String> {
    let db = state.db()?;
    db.list_sessions().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_load_session(
    session_id: String,
    state: State<'_, AppState>,
) -> Result<SessionRestorePayload, String> {
    let (dataset_name, dataset_path, algorithm, planned_steps, chat_history) = {
        let db = state.db()?;
        
        let (dataset_name, dataset_path, algorithm) = match db.get_session_info(&session_id).map_err(|e| e.to_string())? {
            Some(info) => info,
            None => return Err(format!("Session {} tidak ditemukan", session_id)),
        };

        let planned_steps = db.get_session_steps(&session_id).unwrap_or_default();
        let chat_history_records = db.get_session_chat_history(&session_id, 100).unwrap_or_default();
        let chat_history: Vec<ChatMessagePayload> = chat_history_records.into_iter().map(|c| ChatMessagePayload {
            id: c.id,
            session_id: c.session_id,
            created_at: c.created_at,
            role: c.role,
            content: c.content,
            related_step_id: c.related_step_id,
            provider_used: c.provider_used,
        }).collect();

        (dataset_name, dataset_path, algorithm, planned_steps, chat_history)
    };
    
    let dataset_profile = match dataset_path {
        Some(ref path) if std::path::Path::new(path).exists() => {
            state.python_client
                .profile_dataset(path)
                .await
                .ok()
                .and_then(|raw| serde_json::from_value::<DatasetProfile>(raw).ok())
        }
        _ => None,
    };

    let objective = state.session.get_objective_spec().ok().flatten();

    Ok(SessionRestorePayload {
        session_id,
        dataset_name,
        dataset_path,
        algorithm,
        dataset_profile,
        objective,
        planned_steps,
        chat_history,
    })
}

#[tauri::command]
pub async fn cmd_get_column_advisor(
    state: State<'_, AppState>,
) -> Result<Vec<ColumnAdvisorResult>, String> {
    if let Ok(Some(existing)) = state.session.get_column_advisor() {
        if !existing.is_empty() {
            return Ok(existing);
        }
    }

    if let Ok(Some(profile)) = state.session.get_dataset_profile() {
        let target_col = state.session.get_target_column().ok().flatten();
        return state.session.ensure_column_advisor(&state.python_client, target_col.as_deref(), &profile).await;
    }

    state.session.get_column_advisor()?
        .ok_or_else(|| "Column advisor belum dijalankan. Upload CSV terlebih dahulu.".to_string())
}
