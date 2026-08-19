// filepath: src/commands/token.rs

use crate::models::TokenUsage;
use crate::state::AppState;
use tauri::State;

#[tauri::command]
pub fn cmd_get_token_usage(state: State<'_, AppState>) -> Result<TokenUsage, String> {
    let usage = state.token_usage.lock().map_err(|e| e.to_string())?;
    Ok(usage.clone())
}

#[tauri::command]
pub fn cmd_reset_token_usage(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<TokenUsage, String> {
    use tauri::Emitter;

    let mut usage = state.token_usage.lock().map_err(|e| e.to_string())?;
    usage.reset();
    let payload = usage.clone();
    drop(usage);

    let _ = app.emit("token-usage-updated", &payload);
    Ok(payload)
}
