// filepath: src/commands/pipeline/dataset_access.rs

use tauri::State;

use crate::ai::DatasetAccessMode;
use crate::state::AppState;

#[tauri::command]
pub async fn cmd_get_dataset_access_mode(
    state: State<'_, AppState>,
) -> Result<Option<DatasetAccessMode>, String> {
    state.session.get_dataset_access_mode()
}

#[tauri::command]
pub async fn cmd_set_dataset_access_mode(
    mode: DatasetAccessMode,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let _operation = state.workspace_operation()?;
    if mode == DatasetAccessMode::ReviewedColumns
        || state.session.get_dataset_access_mode()? == Some(DatasetAccessMode::ReviewedColumns)
    {
        return Err("Akses data proyek ini ditentukan melalui tinjauan kolom CSV.".into());
    }
    let session = state
        .session
        .get_current_session()?
        .ok_or_else(|| "Tidak ada proyek aktif untuk menyimpan izin akses data".to_string())?;
    state
        .db()?
        .set_session_dataset_access_mode(&session.id, mode)
        .map_err(|error| format!("Gagal menyimpan izin akses data: {error}"))?;
    state.session.set_dataset_access_mode(Some(mode))
}
