// filepath: src/commands/pipeline/export.rs

use tauri::State;
use crate::state::AppState;
use crate::utils::lock::LockExt;

#[tauri::command]
pub async fn cmd_export_file(
    dest_path: String,
    source_path: Option<String>,
    content: Option<String>,
) -> Result<(), String> {
    if let Some(src) = source_path {
        std::fs::copy(&src, &dest_path)
            .map_err(|e| format!("Gagal menyalin file dataset: {}", e))?;
    } else if let Some(text) = content {
        std::fs::write(&dest_path, text)
            .map_err(|e| format!("Gagal menyimpan file kode: {}", e))?;
    } else {
        return Err("Tidak ada konten atau file sumber untuk diekspor".to_string());
    }
    Ok(())
}

#[tauri::command]
pub async fn cmd_export_dataset_from_session(
    dest_path: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let session_id_opt = state.python_session_id.lock_safe()?.clone();
    let sid = session_id_opt.ok_or_else(|| "Tidak ada sesi Python aktif".to_string())?;

    let temp_csv = state.python_client
        .export_session_csv(&sid)
        .await
        .map_err(|e| format!("Gagal mengekspor dataset: {}", e))?;

    std::fs::copy(&temp_csv, &dest_path)
        .map_err(|e| format!("Gagal menyimpan dataset ke tujuan: {}", e))?;

    let _ = std::fs::remove_file(temp_csv);
    Ok(())
}

#[tauri::command]
pub async fn cmd_end_python_session(
    state: State<'_, AppState>,
) -> Result<(), String> {
    let session_id_opt = state.python_session_id.lock_safe()?.take();
    if let Some(sid) = session_id_opt {
        let _ = state.python_client.end_session(&sid).await;
    }
    Ok(())
}
