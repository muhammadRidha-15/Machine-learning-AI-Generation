// filepath: src/commands/token.rs

use crate::models::TokenUsage;
use crate::state::AppState;
use tauri::State;

#[tauri::command]
pub fn cmd_get_token_usage(state: State<'_, AppState>) -> Result<TokenUsage, String> {
    state.session.get_token_usage()
}

#[tauri::command]
pub fn cmd_reset_token_usage(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<TokenUsage, String> {
    use tauri::Emitter;

    let payload = state.session.reset_token_usage()?;
    let _ = app.emit("token-usage-updated", &payload);
    Ok(payload)
}
