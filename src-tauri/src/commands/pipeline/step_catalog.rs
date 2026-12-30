// filepath: src/commands/pipeline/step_catalog.rs
//! Thin Tauri command boundary for the centralized dynamic step catalog (`DEC-051`).
//!
//! Seluruh business logic (listing, quality gate, promosi, pengarsipan) berada di
//! `workspace::step_catalog_service`.

use tauri::State;

use crate::state::AppState;
use crate::workspace::step_catalog::StepCatalogEntry;
use crate::workspace::step_catalog_service::{
    archive_step_catalog_entry_inner, list_visible_step_catalog_inner,
    promote_session_catalog_step_inner,
};

#[tauri::command]
pub async fn cmd_list_step_catalog(
    state: State<'_, AppState>,
) -> Result<Vec<StepCatalogEntry>, String> {
    list_visible_step_catalog_inner(&state)
}

#[tauri::command]
pub async fn cmd_promote_session_catalog_step(
    step_type: String,
    user_confirmed: bool,
    state: State<'_, AppState>,
) -> Result<StepCatalogEntry, String> {
    let _operation = state.workspace_operation()?;
    promote_session_catalog_step_inner(&state, &step_type, user_confirmed).await
}

#[tauri::command]
pub async fn cmd_archive_step_catalog_entry(
    step_type: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let _operation = state.workspace_operation()?;
    archive_step_catalog_entry_inner(&state, &step_type)
}
