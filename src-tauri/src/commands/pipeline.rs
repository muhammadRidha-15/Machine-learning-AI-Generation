use tauri::{State, Emitter, AppHandle};
use crate::state::{AppState, DatasetProfile};
use crate::ai::router::TaskType;
use crate::ai::skill::read_skill;
use uuid::Uuid;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlannedStep {
    pub id: String,
    pub step_type: String,
    pub step_name: String,
    pub step_order: i32,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RawPlannedStep {
    pub step_type: String,
    pub step_name: String,
    pub reason: String,
}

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
    pub explanation: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ObjectiveResult {
    pub target_columns: Vec<String>,
    pub problem_type: String,
    pub goal_mode: String,   // "specific" | "whole_data" | "multi"
    pub explanation: String,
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
pub async fn cmd_interpret_objective(
    objective: String,
    state: State<'_, AppState>,
) -> Result<ObjectiveResult, String> {
    let profile = state.dataset_profile.lock()
        .map_err(|e| e.to_string())?
        .clone()
        .ok_or("Belum ada dataset yang diupload".to_string())?;

    let skill_content = read_skill("engineering");

    let system_prompt = format!(
"{}\n\n---\nYou are an ML expert helping a user define their analysis goal. Given a dataset profile and user objective, return a JSON object identifying the best target setup.\n\nRules:\n- Return ONLY valid JSON, no explanation, no markdown\n- JSON format: {{\"target_columns\": [...], \"problem_type\": \"...\", \"goal_mode\": \"...\", \"explanation\": \"...\"}}\n- goal_mode must be one of: \"specific\" (single target), \"multi\" (multiple targets), \"whole_data\" (no fixed target, e.g. clustering/anomaly)\n- problem_type: \"classification\", \"regression\", or \"clustering\"\n- target_columns: array of column names from dataset (empty array if goal_mode is \"whole_data\")\n- explanation in bahasa Indonesia (1-2 sentences, friendly)",
        skill_content
    );

    let profile_json = serde_json::to_string_pretty(&profile).unwrap_or_default();
    let user_prompt = format!(
        "Dataset profile:\n{}\n\nUser objective: {}",
        profile_json, objective
    );

    let router = {
        let r = state.ai_router.lock().map_err(|e| e.to_string())?;
        r.clone()
    };

    let ai_response = router.route(TaskType::DataAnalysis, &user_prompt, &system_prompt)
        .await
        .map_err(|e| format!("AI error: {}", e))?;

    let content = ai_response.content.trim();
    let json_str = if let (Some(start), Some(end)) = (content.find('{'), content.rfind('}')) {
        &content[start..=end]
    } else {
        content
    };

    let result: ObjectiveResult = serde_json::from_str(json_str)
        .map_err(|e| format!("Gagal parse objective result: {}. Content: {}", e, content))?;

    Ok(result)
}

#[tauri::command]
pub async fn cmd_plan_pipeline(
    target_columns: Vec<String>,
    objective: String,
    state: State<'_, AppState>,
) -> Result<Vec<PlannedStep>, String> {
    let profile = state.dataset_profile.lock()
        .map_err(|e| e.to_string())?
        .clone()
        .ok_or("Belum ada dataset yang diupload".to_string())?;

    let skill_content = read_skill("engineering");

    let system_prompt = format!(
"{}\n\n---\nYou are planning ML pipeline steps. Given the dataset profile and target column, return a JSON array of relevant preprocessing steps to perform. Only include steps that are actually needed based on the data profile.\n\nRules:\n- Return ONLY valid JSON array, no explanation, no markdown\n- Each step: {{\"step_type\": \"...\", \"step_name\": \"...\", \"reason\": \"...\"}}\n- Available step types: missing_values, encoding, scaling, outlier_removal, feature_selection, class_balancing\n- Skip steps not needed (e.g., no encoding if no categorical columns)\n- step_name in bahasa Indonesia (simple, user-friendly)\n- reason in bahasa Indonesia (1 sentence why this step is needed)",
        skill_content
    );

    let profile_json = serde_json::to_string_pretty(&profile).unwrap_or_default();
    let user_prompt = format!(
        "Dataset profile:\n{}\n\nUser objective: {}\nTarget columns: {}",
        profile_json,
        objective,
        if target_columns.is_empty() { "none (whole data analysis)".to_string() } else { target_columns.join(", ") }
    );

    let router = {
        let r = state.ai_router.lock().map_err(|e| e.to_string())?;
        r.clone()
    };

    let ai_response = router.route(TaskType::CodeGeneration, &user_prompt, &system_prompt)
        .await
        .map_err(|e| format!("AI error: {}", e))?;

    let content = ai_response.content.trim();
    let json_str = if let (Some(start), Some(end)) = (content.find('['), content.rfind(']')) {
        &content[start..=end]
    } else {
        content
    };

    let raw_steps: Vec<RawPlannedStep> = serde_json::from_str(json_str)
        .map_err(|e| format!("Gagal parse JSON plan: {}. Content: {}", e, content))?;

    let planned_steps: Vec<PlannedStep> = raw_steps.into_iter().enumerate().map(|(idx, step)| {
        PlannedStep {
            id: Uuid::new_v4().to_string(),
            step_type: step.step_type,
            step_name: step.step_name,
            step_order: (idx + 1) as i32,
            reason: step.reason,
        }
    }).collect();

    if let Some(session) = state.current_session.lock().map_err(|e| e.to_string())?.clone() {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        db.create_pipeline_steps(&session.id, &planned_steps)
            .map_err(|e| format!("Gagal simpan pipeline steps ke DB: {}", e))?;
    }

    Ok(planned_steps)
}

#[tauri::command]
pub async fn cmd_run_step(
    step_id: String,
    step_type: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<StepResult, String> {
    {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        db.update_step_status(&step_id, "running")
            .map_err(|e| format!("Gagal update step status running: {}", e))?;
    }

    let profile = state.dataset_profile.lock()
        .map_err(|e| e.to_string())?
        .clone()
        .ok_or("Belum ada dataset yang diupload".to_string())?;

    let csv_path = state.current_csv.lock()
        .map_err(|e| e.to_string())?
        .clone()
        .ok_or("Belum ada CSV yang diload".to_string())?;

    let skill_content = read_skill(&step_type);

    let system_prompt = format!(
"{}\n\n---\nYou are an expert Python ML engineer. Given a dataset profile and task, return a JSON object ONLY.\n\nJSON format:\n{{\n  \"explanation\": \"Penjelasan rinci dalam bahasa Indonesia (3-5 kalimat) tentang mengapa metode/teknik ini dipilih, logika kodenya, dan bagaimana data diolah.\",\n  \"code\": \"Kode Python eksekusi SAJA tanpa tag markdown\"\n}}\n\nRules:\n- Return ONLY valid JSON object\n- Input: variable `df` (pandas DataFrame) already loaded\n- Output: variable `df` (transformed DataFrame)\n- Handle errors gracefully with try/except\n- Use ONLY: pandas, numpy, sklearn, matplotlib, seaborn, scipy, math, json, warnings\n- Do NOT use: os, sys, subprocess, open(), exec(), eval()",
        skill_content
    );

    let profile_json = serde_json::to_string_pretty(&profile)
        .unwrap_or_default();

    let user_prompt = format!(
        "Dataset profile:\n{}\n\nTask: Generate Python code for step: {}\n\nReturn JSON with explanation and code.",
        profile_json, step_type
    );

    let router = {
        let r = state.ai_router.lock().map_err(|e| e.to_string())?;
        r.clone()
    };

    let ai_response = match router.route(TaskType::CodeGeneration, &user_prompt, &system_prompt).await {
        Ok(res) => res,
        Err(e) => {
            let db = state.db.lock().map_err(|err| err.to_string())?;
            let _ = db.update_step_status(&step_id, "failed");
            return Err(format!("AI error: {}", e));
        }
    };

    let content = ai_response.content.trim();
    let json_str = if let (Some(start), Some(end)) = (content.find('{'), content.rfind('}')) {
        &content[start..=end]
    } else {
        content
    };

    let (script, explanation) = if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(json_str) {
        let code = parsed["code"].as_str().unwrap_or(content).to_string();
        let exp = parsed["explanation"].as_str().map(|s| s.to_string());
        (code, exp)
    } else {
        (content.to_string(), Some("Kode ditransformasikan sesuai kebutuhan step ini.".to_string()))
    };

    {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        db.save_step_script(&step_id, &script)
            .map_err(|e| format!("Gagal simpan step script: {}", e))?;
    }

    app.emit("step:script_ready", &script)
        .map_err(|e| e.to_string())?;

    let exec_res = state.python_client
        .execute_step(&script, &csv_path, &step_type)
        .await;

    let exec_raw = match exec_res {
        Ok(raw) => raw,
        Err(e) => {
            let db = state.db.lock().map_err(|err| err.to_string())?;
            let _ = db.update_step_status(&step_id, "failed");
            return Err(format!("Execution error: {}", e));
        }
    };

    let success = exec_raw["success"].as_bool().unwrap_or(false);
    let stdout = exec_raw["stdout"].as_str().unwrap_or("").to_string();
    let stderr = exec_raw["stderr"].as_str().unwrap_or("").to_string();
    let output_csv_path = exec_raw["output_csv_path"].as_str().map(|s| s.to_string());
    let execution_time_ms = exec_raw["execution_time_ms"].as_i64().unwrap_or(0);

    {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        let status = if success { "success" } else { "failed" };
        db.update_step_status(&step_id, status)
            .map_err(|e| format!("Gagal update step final status: {}", e))?;
    }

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
        explanation,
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
