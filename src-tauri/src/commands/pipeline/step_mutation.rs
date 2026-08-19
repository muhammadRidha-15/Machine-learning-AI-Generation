// filepath: src/commands/pipeline/step_mutation.rs

use tauri::State;
use crate::state::AppState;
use crate::models::{PlannedStep, SessionInfo, CustomStepAnalysisResult, StepParameter};
use crate::ai::preprocessing::read_preprocessing_guide;
use crate::ai::prompts::render_prompt;
use crate::ai::router::TaskType;
use crate::utils::json::extract_json;
use crate::utils::lock::LockExt;
use uuid::Uuid;

fn get_or_create_active_session(state: &State<'_, AppState>) -> Result<SessionInfo, String> {
    let mut session_guard = state.current_session.lock_safe()?;
    if let Some(session) = session_guard.as_ref() {
        return Ok(session.clone());
    }

    let csv_opt = state.current_csv.lock_safe()?.clone();
    let csv_path = csv_opt.ok_or_else(|| "Upload CSV terlebih dahulu sebelum menambah step".to_string())?;

    let session_id = Uuid::new_v4().to_string();
    let dataset_name = std::path::Path::new(&csv_path)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("unknown.csv")
        .to_string();

    let db = state.db.lock_safe()?;
    db.create_session(&session_id, &dataset_name)
        .map_err(|e| format!("Gagal buat session: {}", e))?;

    let session_info = SessionInfo { id: session_id, dataset_name };
    *session_guard = Some(session_info.clone());

    Ok(session_info)
}

#[tauri::command]
pub async fn cmd_insert_step(
    step_type: String,
    step_name: String,
    target_position: i32,
    state: State<'_, AppState>,
) -> Result<PlannedStep, String> {
    if step_name.trim().is_empty() {
        return Err("Nama step tidak boleh kosong".to_string());
    }

    let session = get_or_create_active_session(&state)?;

    let step = PlannedStep {
        id: Uuid::new_v4().to_string(),
        step_type,
        step_name,
        step_order: target_position,
        reason: "Step tambahan user".to_string(),
        recommended_technique: None,
        technique_reason: None,
        generated_script: None,
        parameters: None,
    };

    let db = state.db.lock_safe()?;
    db.insert_step_at_position(&session.id, &step, target_position)
        .map_err(|e| format!("Gagal menyisipkan step: {}", e))?;
    Ok(step)
}

#[tauri::command]
pub async fn cmd_generate_custom_step_script(
    app: tauri::AppHandle,
    step_id: String,
    step_name: String,
    instruction: String,
    state: State<'_, AppState>,
) -> Result<PlannedStep, String> {
    if instruction.trim().is_empty() {
        return Err("Instruksi AI tidak boleh kosong".to_string());
    }

    let profile = state.dataset_profile.lock_safe()?
        .clone()
        .ok_or("Belum ada dataset yang diload".to_string())?;

    let profile_json = serde_json::to_string_pretty(&profile).unwrap_or_default();
    let system_prompt = render_prompt("pipeline/custom-step.system.md", &[])?;
    let user_prompt = render_prompt(
        "pipeline/custom-step.user.md",
        &[
            ("profile_json", profile_json),
            ("step_name", step_name.clone()),
            ("instruction", instruction),
        ],
    )?;

    let router = state.ai_router.lock_safe()?.clone();
    let response = router
        .route(TaskType::CodeGeneration, &user_prompt, &system_prompt)
        .await
        .map_err(|e| format!("AI error: {}", e))?;

    state.track_usage_and_emit(&app, response.prompt_tokens, response.completion_tokens);

    let parsed: serde_json::Value = extract_json(&response.content)?;
    let script = parsed["code"].as_str().unwrap_or(response.content.trim()).to_string();
    let reason = parsed["explanation"].as_str().unwrap_or("Script custom digenerate AI dari instruksi user.").to_string();

    let db = state.db.lock_safe()?;
    db.save_pending_step_script(&step_id, &script)
        .map_err(|e| format!("Gagal simpan script custom: {}", e))?;

    Ok(PlannedStep {
        id: step_id,
        step_type: "custom".to_string(),
        step_name,
        step_order: 0,
        reason,
        recommended_technique: None,
        technique_reason: None,
        generated_script: Some(script),
        parameters: None,
    })
}

#[tauri::command]
pub async fn cmd_delete_step(
    step_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let session = get_or_create_active_session(&state)?;

    let db = state.db.lock_safe()?;
    let status = db.get_step_status(&step_id)
        .map_err(|e| format!("Step tidak ditemukan: {}", e))?;

    if status != "pending" {
        return Err("Step yang sudah dijalankan tidak bisa dihapus".to_string());
    }

    db.delete_step_and_reorder(&session.id, &step_id)
        .map_err(|e| format!("Gagal menghapus step: {}", e))?;
    Ok(())
}

#[tauri::command]
pub async fn cmd_analyze_custom_step(
    app: tauri::AppHandle,
    _step_id: String,
    step_name: String,
    script: String,
    instruction: Option<String>,
    state: State<'_, AppState>,
) -> Result<CustomStepAnalysisResult, String> {
    let profile = state.dataset_profile.lock_safe()?
        .clone()
        .ok_or("Belum ada dataset yang diload".to_string())?;

    let profile_json = serde_json::to_string_pretty(&profile).unwrap_or_default();
    let safe_guide = read_preprocessing_guide("safe_execution");
    let general_guide = read_preprocessing_guide("preprocessing");
    let combined_guides = format!("{}\n\n---\n\n{}", safe_guide, general_guide);

    let user_input = if script.trim().is_empty() {
        instruction.clone().unwrap_or_else(|| step_name.clone())
    } else {
        script.clone()
    };

    let system_prompt = render_prompt("pipeline/custom-step-review.system.md", &[])?;
    let user_prompt = render_prompt(
        "pipeline/custom-step-review.user.md",
        &[
            ("profile_json", profile_json),
            ("step_name", step_name),
            ("user_script", user_input.clone()),
            ("guides_context", combined_guides),
        ],
    )?;

    let router = state.ai_router.lock_safe()?.clone();
    let response = router
        .route(TaskType::CodeGeneration, &user_prompt, &system_prompt)
        .await
        .map_err(|e| format!("AI error: {}", e))?;

    state.track_usage_and_emit(&app, response.prompt_tokens, response.completion_tokens);

    if let Ok(parsed) = extract_json::<serde_json::Value>(&response.content) {
        let has_recommendation = parsed["has_recommendation"].as_bool().unwrap_or(false);
        let detected_technique = parsed["detected_technique"].as_str().unwrap_or("Custom Processing").to_string();
        let explanation = parsed["explanation"].as_str().unwrap_or("Kode custom sudah diperiksa AI.").to_string();
        let recommended_code = parsed["recommended_code"].as_str().unwrap_or(&user_input).to_string();
        let improvements = parsed["improvements"]
            .as_array()
            .map(|arr| arr.iter().filter_map(|v| v.as_str().map(|s| s.to_string())).collect())
            .unwrap_or_default();

        Ok(CustomStepAnalysisResult {
            has_recommendation,
            detected_technique,
            explanation,
            original_code: script,
            recommended_code,
            improvements,
        })
    } else {
        Ok(CustomStepAnalysisResult {
            has_recommendation: false,
            detected_technique: "Custom Processing".to_string(),
            explanation: "Kode custom yang Anda berikan sudah dapat dijalankan.".to_string(),
            original_code: script.clone(),
            recommended_code: script,
            improvements: vec![],
        })
    }
}

#[tauri::command]
pub async fn cmd_save_step_script(
    step_id: String,
    script: String,
    state: State<'_, AppState>,
) -> Result<Option<Vec<StepParameter>>, String> {
    let db = state.db.lock_safe()?;
    db.save_pending_step_script(&step_id, &script)
        .map_err(|e| format!("Gagal menyimpan script step: {}", e))?;

    let mut parameters = db.get_step_parameters(&step_id).unwrap_or_default();
    if !parameters.is_empty() {
        for p in parameters.iter_mut() {
            let pattern = format!(r#"\b{}\s*=\s*(['"]?[^,\n\)\s]+['"]?)"#, regex::escape(&p.key));
            if let Ok(re) = regex::Regex::new(&pattern) {
                if let Some(caps) = re.captures(&script) {
                    if let Some(m) = caps.get(1) {
                        let raw_val = m.as_str().trim();
                        match p.param_type.as_str() {
                            "number" => {
                                if let Ok(num) = raw_val.parse::<f64>() {
                                    p.value = serde_json::json!(num);
                                }
                            }
                            "boolean" => {
                                if raw_val.eq_ignore_ascii_case("true") {
                                    p.value = serde_json::json!(true);
                                } else if raw_val.eq_ignore_ascii_case("false") {
                                    p.value = serde_json::json!(false);
                                }
                            }
                            "select" | "string" => {
                                let unquoted = raw_val.trim_matches('\'').trim_matches('"');
                                p.value = serde_json::json!(unquoted);
                            }
                            _ => {}
                        }
                    }
                }
            }
        }
        let _ = db.save_step_parameters(&step_id, &parameters);
        Ok(Some(parameters))
    } else {
        Ok(None)
    }
}
