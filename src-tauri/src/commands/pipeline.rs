use tauri::{State, Emitter, AppHandle};
use crate::state::{AppState, DatasetProfile};
use crate::ai::router::TaskType;
use crate::ai::skill::read_skill;
use crate::utils::json::extract_json;
use crate::utils::lock::LockExt;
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

    // 1. Buat Python session dan ambil profil langsung dari memori kernel
    let (python_sid, profile) = match state.python_client.create_session(&path).await {
        Ok((sid, raw)) => {
            let prof: DatasetProfile = serde_json::from_value(raw)
                .map_err(|e| format!("Parse profil gagal: {}", e))?;
            (Some(sid), prof)
        }
        Err(_) => {
            // Fallback ke profiling standar jika endpoint session belum siap
            let raw = state.python_client
                .profile_dataset(&path)
                .await
                .map_err(|e| format!("Profiling gagal: {}", e))?;
            let prof: DatasetProfile = serde_json::from_value(raw)
                .map_err(|e| format!("Parse profil gagal: {}", e))?;
            (None, prof)
        }
    };

    // Simpan ke state
    *state.current_csv.lock_safe()? = Some(path.clone());
    *state.python_session_id.lock_safe()? = python_sid;
    *state.dataset_profile.lock_safe()? = Some(profile.clone());

    // Buat session baru di SQLite
    let session_id = Uuid::new_v4().to_string();
    let dataset_name = std::path::Path::new(&path)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("unknown.csv")
        .to_string();

    {
        let db = state.db.lock_safe()?;
        db.create_session(&session_id, &dataset_name)
            .map_err(|e| format!("Gagal buat session: {}", e))?;
    }

    *state.current_session.lock_safe()? = Some(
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

    let router = state.ai_router.lock_safe()?.clone();

    let ai_response = router.route(TaskType::DataAnalysis, &user_prompt, &system_prompt)
        .await
        .map_err(|e| format!("AI error: {}", e))?;

    let result: ObjectiveResult = extract_json(&ai_response.content)?;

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
"{}\n\n---\nYou are planning ML pipeline steps. Given the dataset profile and target column, return a JSON array of relevant preprocessing steps.

OUTPUT FORMAT (STRICT):
[
  {{\"step_type\": \"missing_values\", \"step_name\": \"Penanganan Data Kosong\", \"reason\": \"...\"}},
  {{\"step_type\": \"encoding\", \"step_name\": \"Konversi Data Kategorikal\", \"reason\": \"...\"}}
]

RULES:
- MUST start with [ and end with ]
- MUST be valid JSON array (use array syntax, not comma-separated objects)
- NO markdown code blocks (no ```json)
- NO explanatory text before or after JSON
- Each object: {{\"step_type\": \"...\", \"step_name\": \"...\", \"reason\": \"...\"}}
- Available step_types: missing_values, encoding, scaling, outlier_removal, feature_selection, class_balancing
- step_name dan reason dalam bahasa Indonesia
- Only include steps actually needed based on data profile",
        skill_content
    );

    let profile_json = serde_json::to_string_pretty(&profile).unwrap_or_default();
    let user_prompt = format!(
        "Dataset profile:\n{}\n\nUser objective: {}\nTarget columns: {}",
        profile_json,
        objective,
        if target_columns.is_empty() { "none (whole data analysis)".to_string() } else { target_columns.join(", ") }
    );

    let router = state.ai_router.lock_safe()?.clone();

    let ai_response = router.route(TaskType::CodeGeneration, &user_prompt, &system_prompt)
        .await
        .map_err(|e| format!("AI error: {}", e))?;

    let raw_steps: Vec<RawPlannedStep> = extract_json(&ai_response.content)?;

    let planned_steps: Vec<PlannedStep> = raw_steps.into_iter().enumerate().map(|(idx, step)| {
        PlannedStep {
            id: Uuid::new_v4().to_string(),
            step_type: step.step_type,
            step_name: step.step_name,
            step_order: (idx + 1) as i32,
            reason: step.reason,
        }
    }).collect();

    if let Some(session) = state.current_session.lock_safe()?.clone() {
        let db = state.db.lock_safe()?;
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
        let db = state.db.lock_safe()?;
        db.update_step_status(&step_id, "running")
            .map_err(|e| format!("Gagal update step status running: {}", e))?;
    }

    let profile = state.dataset_profile.lock_safe()?
        .clone()
        .ok_or("Belum ada dataset yang diload".to_string())?;

    let csv_path = state.current_csv.lock_safe()?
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

    let router = state.ai_router.lock_safe()?.clone();

    let ai_response = match router.route(TaskType::CodeGeneration, &user_prompt, &system_prompt).await {
        Ok(res) => res,
        Err(e) => {
            let db = state.db.lock_safe()?;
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
        let db = state.db.lock_safe()?;
        db.save_step_script(&step_id, &script)
            .map_err(|e| format!("Gagal simpan step script: {}", e))?;
    }

    app.emit("step:script_ready", &script)
        .map_err(|e| e.to_string())?;

    let session_id_opt = state.python_session_id.lock_safe()?.clone();

    let exec_res = if let Some(ref sid) = session_id_opt {
        state.python_client.execute_in_session(sid, &script).await
    } else {
        state.python_client.execute_step(&script, &csv_path, &step_type).await
    };

    let exec_raw = match exec_res {
        Ok(raw) => raw,
        Err(e) => {
            let db = state.db.lock_safe()?;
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
        let db = state.db.lock_safe()?;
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
        *state.dataset_profile.lock_safe()? = Some(new_prof.clone());
        if let Some(ref out_csv) = output_csv_path {
            *state.current_csv.lock_safe()? = Some(out_csv.clone());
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
