// filepath: src/commands/chat/actions.rs

use tauri::State;
use crate::state::AppState;

#[tauri::command]
pub async fn cmd_check_ai_status(
    state: State<'_, AppState>,
) -> Result<bool, String> {
    let router = {
        let r = state.ai_router()?;
        r.clone()
    };
    router
        .test_connection()
        .await
        .map(|_| true)
        .map_err(|e| e.to_string())
}
