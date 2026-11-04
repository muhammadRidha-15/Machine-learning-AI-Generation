// filepath: src-tauri/src/commands/project_close_guard.rs

use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};

use crate::{
    state::AppState,
    workspace::close_guard::{CloseGuardKind, CloseGuardRequest},
};

#[tauri::command]
pub(crate) fn cmd_begin_close_guard(
    window: WebviewWindow,
    window_label: String,
    state: State<'_, AppState>,
) -> Result<CloseGuardRequest, String> {
    if window.label() != window_label {
        return Err("Close request window does not match the invoking window.".to_string());
    }
    Ok(state
        .close_guard()?
        .begin(&window_label, CloseGuardKind::WindowClose))
}

#[tauri::command]
pub(crate) fn complete_close_guard(
    request_id: String,
    window_label: String,
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    if window.label() != window_label {
        return Err("Close completion window does not match the invoking window.".to_string());
    }
    let kind = state.close_guard()?.verify(&request_id, &window_label)?;
    match kind {
        CloseGuardKind::WindowClose => {
            window
                .destroy()
                .map_err(|error| format!("Unable to close project window: {error}"))?;
            state.close_guard()?.finish(&request_id, &window_label)?;
        }
        CloseGuardKind::Quit | CloseGuardKind::TrayQuit => {
            let mut registry = state.close_guard()?;
            registry.finish(&request_id, &window_label)?;
            registry.permit_shutdown();
            app.exit(0);
        }
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn cancel_close_guard(
    request_id: String,
    window_label: String,
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> Result<(), String> {
    if window.label() != window_label {
        return Err("Close cancellation window does not match the invoking window.".to_string());
    }
    state.close_guard()?.cancel(&request_id, &window_label)
}

pub(crate) fn request_application_close(
    app: &AppHandle,
    kind: CloseGuardKind,
) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "The main project window is no longer available.".to_string())?;
    let request = app
        .state::<AppState>()
        .close_guard()?
        .begin(window.label(), kind);
    app.emit_to(window.label(), "project-close-guard-requested", request)
        .map_err(|error| format!("Unable to request a safe project close: {error}"))
}
