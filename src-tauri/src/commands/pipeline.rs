use tauri::{State, Emitter, AppHandle};
use crate::state::{AppState, DatasetProfile};
use crate::ai::router::TaskType;
use uuid::Uuid;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StepResult {
    pub success: bool,
    pub stdout: String,
    pub stderr: String,
    pub output_csv_path: Option<String>,
    pub new_profile: Option<DatasetProfile>,
    pub execution_time_ms: i64,
    pub generated_script: String,
    pub provider_used: String,
}

#[tauri::command]
pub async fn cmd_upload_csv(
    path: String,
    state: State<'_, AppState>,
) -> Result<DatasetProfile, String> {
    // Validasi file
    let metadata = std::fs::metadata(&path)
        .map_err(|e| format!("File tidak ditemukan: {}", e))?;

    if !path.to_lowercase().ends_with(".csv") {
        return Err("File harus berekstensi .csv".to_string());
    }

    if metadata.len() > 50 * 1024 * 1024 {
        return Err("File terlalu besar (maksimal 50MB)".to_string());
    }

    // Panggil Python sidecar untuk profiling
    let raw = state.python_client
        .profile_dataset(&path)
        .await
        .map_err(|e| format!("Profiling gagal: {}", e))?;

    let profile: DatasetProfile = serde_json::from_value(raw)
        .map_err(|e| format!("Parse profil gagal: {}", e))?;

    // Simpan ke state
    *state.current_csv.lock().map_err(|e| e.to_string())? = Some(path.clone());
    *state.dataset_profile.lock().map_err(|e| e.to_string())? = Some(profile.clone());

    // Buat session baru di SQLite
    let session_id = Uuid::new_v4().to_string();
    let dataset_name = std::path::Path::new(&path)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("unknown.csv")
        .to_string();

    {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        db.create_session(&session_id, &dataset_name)
            .map_err(|e| format!("Gagal buat session: {}", e))?;
    }

    *state.current_session.lock().map_err(|e| e.to_string())? = Some(
        crate::state::SessionInfo { id: session_id, dataset_name }
    );

    Ok(profile)
}

#[tauri::command]
pub async fn cmd_run_step(
    step_type: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<StepResult, String> {
    let profile = state.dataset_profile.lock()
        .map_err(|e| e.to_string())?
        .clone()
        .ok_or("Belum ada dataset yang diupload".to_string())?;

    let csv_path = state.current_csv.lock()
        .map_err(|e| e.to_string())?
        .clone()
        .ok_or("Belum ada CSV yang diload".to_string())?;

    // Build system prompt
    let system_prompt = "You are an expert Python ML engineer. Generate ONLY executable Python code — no explanation, no markdown, no comments, no code blocks.\n\nRules:\n- Input: variable `df` (pandas DataFrame) already loaded\n- Output: variable `df` (transformed DataFrame)\n- Handle errors gracefully with try/except\n- Use ONLY: pandas, numpy, sklearn, matplotlib, seaborn, scipy, math, json, warnings\n- Do NOT use: os, sys, subprocess, open(), exec(), eval()";

    // Build user prompt berdasarkan step_type dan profile
    let profile_json = serde_json::to_string_pretty(&profile)
        .unwrap_or_default();

    let user_prompt = format!(
        "Dataset profile:\n{}\n\nTask: Generate Python code for step: {}\n\nGenerate the transformation code only.",
        profile_json, step_type
    );

    // Get router clone to release lock before await
    let router = {
        let r = state.ai_router.lock().map_err(|e| e.to_string())?;
        r.clone()
    };

    // Panggil AI
    let ai_response = router.route(TaskType::CodeGeneration, &user_prompt, system_prompt)
        .await
        .map_err(|e| format!("AI error: {}", e))?;

    let script = ai_response.content.clone();

    // Emit script ke frontend (user bisa lihat sebelum execute)
    app.emit("step:script_ready", &script)
        .map_err(|e| e.to_string())?;

    // Execute via Python sidecar
    let exec_raw = state.python_client
        .execute_step(&script, &csv_path, &step_type)
        .await
        .map_err(|e| format!("Execution error: {}", e))?;

    // Parse result
    let success = exec_raw["success"].as_bool().unwrap_or(false);
    let stdout = exec_raw["stdout"].as_str().unwrap_or("").to_string();
    let stderr = exec_raw["stderr"].as_str().unwrap_or("").to_string();
    let output_csv_path = exec_raw["output_csv_path"].as_str().map(|s| s.to_string());
    let execution_time_ms = exec_raw["execution_time_ms"].as_i64().unwrap_or(0);

    // Update dataset profile jika berhasil
    let new_profile: Option<DatasetProfile> = if success {
        exec_raw["new_profile"].as_object()
            .and_then(|_| serde_json::from_value(exec_raw["new_profile"].clone()).ok())
    } else {
        None
    };

    if let Some(ref new_prof) = new_profile {
        *state.dataset_profile.lock().map_err(|e| e.to_string())? = Some(new_prof.clone());
        if let Some(ref out_csv) = output_csv_path {
            *state.current_csv.lock().map_err(|e| e.to_string())? = Some(out_csv.clone());
        }
    }

    Ok(StepResult {
        success,
        stdout,
        stderr,
        output_csv_path,
        new_profile,
        execution_time_ms,
        generated_script: script,
        provider_used: ai_response.provider,
    })
}

#[tauri::command]
pub async fn cmd_approve_step(
    step_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.update_step_decision(&step_id, "approved")
        .map_err(|e| format!("Gagal update step: {}", e))?;
    Ok(())
}

#[tauri::command]
pub async fn cmd_skip_step(
    step_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.update_step_decision(&step_id, "skipped")
        .map_err(|e| format!("Gagal update step: {}", e))?;
    Ok(())
}
