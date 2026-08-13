use tauri::State;
use crate::state::AppState;
use crate::ai::router::TaskType;

#[tauri::command]
pub async fn cmd_send_chat(
    message: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    if message.trim().is_empty() {
        return Err("Pesan tidak boleh kosong".to_string());
    }

    let dataset_info = {
        let profile_guard = state.dataset_profile.lock().map_err(|e| e.to_string())?;
        if let Some(ref prof) = *profile_guard {
            format!(
                "Dataset aktif: {} baris, {} kolom. Kolom: {:?}. Tipe masalah: {:?}.",
                prof.shape.first().unwrap_or(&0),
                prof.shape.get(1).unwrap_or(&0),
                prof.columns,
                prof.problem_type
            )
        } else {
            "Belum ada dataset yang diupload.".to_string()
        }
    };

    let system_prompt = format!(
        "You are an intelligent Machine Learning assistant helping a user build an ML pipeline.\n\
        Context saat ini:\n{}\n\n\
        Jawablah dalam bahasa Indonesia yang ramah, ringkas, jelas, dan relevan dengan proses ML.",
        dataset_info
    );

    let router = {
        let r = state.ai_router.lock().map_err(|e| e.to_string())?;
        r.clone()
    };

    let response = router
        .route(TaskType::ChatQA, &message, &system_prompt)
        .await
        .map_err(|e| format!("AI error: {}", e))?;

    Ok(response.content)
}

#[tauri::command]
pub async fn cmd_check_ai_status(
    state: State<'_, AppState>,
) -> Result<bool, String> {
    let router = {
        let r = state.ai_router.lock().map_err(|e| e.to_string())?;
        r.clone()
    };
    router
        .test_connection()
        .await
        .map(|_| true)
        .map_err(|e| e.to_string())
}
