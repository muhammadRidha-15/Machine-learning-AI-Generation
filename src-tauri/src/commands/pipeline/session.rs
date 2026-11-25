// filepath: src/commands/pipeline/session.rs

use tauri::State;
use serde::{Deserialize, Serialize};
use crate::state::AppState;
use crate::models::{
    ChatMessagePayload, ColumnAdvisorResult, DatasetProfile, ObjectiveSpec, ProjectStep, SessionInfo,
};


#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionRestorePayload {
    pub session_id: String,
    pub dataset_name: String,
    pub dataset_path: Option<String>,
    pub algorithm: Option<String>,
    pub dataset_profile: Option<DatasetProfile>,
    pub dataset_access_mode: Option<crate::ai::DatasetAccessMode>,
    pub objective: Option<ObjectiveSpec>,
    pub planned_steps: Vec<ProjectStep>,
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
    let _operation = state.workspace_operation()?;
    let (dataset_name, dataset_path, algorithm, dataset_access_mode, mut planned_steps, chat_history) = {
        let db = state.db()?;
        
        let (dataset_name, dataset_path, algorithm) = match db.get_session_info(&session_id).map_err(|e| e.to_string())? {
            Some(info) => info,
            None => return Err(format!("Session {} tidak ditemukan", session_id)),
        };
        let dataset_access_mode = db
            .session_dataset_access_mode(&session_id)
            .map_err(|e| e.to_string())?;

        let planned_steps = db.get_project_steps(&session_id).map_err(|e| e.to_string())?;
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

        (dataset_name, dataset_path, algorithm, dataset_access_mode, planned_steps, chat_history)
    };
    
    let objective = state.db()?.session_objective(&session_id)?;

    let is_active = state.session.get_current_session()?.is_some_and(|s| s.id == session_id)
        && state.session.get_python_session_id()?.is_some();
    let dataset_profile = if is_active {
        state.session.get_dataset_profile()?
    } else {
        let path = dataset_path.as_deref().ok_or("Dataset sumber sesi tidak tersedia. Buka proyek atau upload ulang dataset.")?;
        let target = objective.as_ref().map(|s| s.target_column.as_str()).filter(|s| !s.is_empty());
        let old_sid = state.session.get_python_session_id()?;
        let (sid, raw) = state.python_client.create_session(path, target).await.map_err(|e| e.to_string())?;
        let staged_result = (|| {
            let mut profile: DatasetProfile = serde_json::from_value(raw).map_err(|e| e.to_string())?;
            if let Some(spec) = &objective { profile.problem_type = Some(spec.problem_type.clone()); }
            let staged = state.session.detached()?;
            staged.restore_import(path.to_string(), Some(sid.clone()), Some(profile.clone()), SessionInfo { id: session_id.clone(), dataset_name: dataset_name.clone() }, dataset_access_mode)?;
            if let Some(spec) = &objective { staged.set_objective_spec(spec.clone())?; staged.set_target_column(spec.target_column.clone())?; }
            state.session.commit_prepared(&staged, || state.db()?.reset_session_execution(&session_id))?;
            Ok::<_, String>(profile)
        })();
        let profile = match staged_result {
            Ok(profile) => profile,
            Err(error) => { let _ = state.python_client.end_session(&sid).await; return Err(error); }
        };
        if let Some(old_sid) = old_sid { let _ = state.python_client.end_session(&old_sid).await; }
        for step in &mut planned_steps { step.status = "pending".into(); step.user_decision = None; }
        Some(profile)
    };
    state.session.set_dataset_access_mode(dataset_access_mode)?;

    Ok(SessionRestorePayload {
        session_id,
        dataset_name,
        dataset_path,
        algorithm,
        dataset_profile,
        dataset_access_mode,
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
