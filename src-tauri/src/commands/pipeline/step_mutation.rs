// filepath: src/commands/pipeline/step_mutation.rs

use crate::ai::parser::{extract_json, parse_code_response};
use crate::ai::prompt_engine::{read_preprocessing_guide, render_prompt};
use crate::ai::router::TaskType;
use crate::models::{CustomStepAnalysisResult, PlannedStep, SessionInfo, StepParameter};
use crate::state::AppState;
use crate::workspace::resolve_optimal_step_position_with_context;
use tauri::{Emitter, State};

use uuid::Uuid;

fn get_or_create_active_session(state: &State<'_, AppState>) -> Result<SessionInfo, String> {
    state.session.get_or_create_session(|csv_path| {
        let session_id = Uuid::new_v4().to_string();
        let dataset_name = std::path::Path::new(csv_path)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("unknown.csv")
            .to_string();

        let db = state.db.lock().map_err(|e| e.to_string())?;
        db.create_session(&session_id, &dataset_name)
            .map_err(|e| format!("Gagal buat session: {}", e))?;

        Ok(SessionInfo {
            id: session_id,
            dataset_name,
        })
    })
}

#[tauri::command]
pub async fn cmd_insert_step(
    step_type: String,
    step_name: String,
    target_position: i32,
    reason: Option<String>,
    state: State<'_, AppState>,
) -> Result<PlannedStep, String> {
    if step_name.trim().is_empty() {
        return Err("Nama step tidak boleh kosong".to_string());
    }

    let session = get_or_create_active_session(&state)?;

    let db = state.db.lock().map_err(|e| e.to_string())?;
    let existing_steps = db.get_session_steps(&session.id).unwrap_or_default();

    let is_load_or_merge = step_type == "load_data" || step_type == "merge_data";
    let safe_target_position = if !is_load_or_merge {
        let optimal = resolve_optimal_step_position_with_context(
            &existing_steps,
            &step_type,
            Some(&step_name),
            reason.as_deref(),
        ) as i32;
        let min_pos = if existing_steps.iter().any(|s| s.step_type == "merge_data") {
            2
        } else if existing_steps.iter().any(|s| s.step_type == "load_data") {
            1
        } else {
            0
        };

        if target_position < min_pos {
            optimal
        } else {
            target_position
        }
    } else if step_type == "load_data" {
        0
    } else {
        target_position
    };

    let step_reason = reason.filter(|r| !r.trim().is_empty()).unwrap_or_else(|| match step_type.as_str() {
        "merge_data" => "Menggabungkan dataset utama (df) dan dataset sekunder menjadi satu dataset utuh.".to_string(),
        "load_data" => "Memuat file dataset ke dalam memory untuk diproses.".to_string(),
        _ => "Langkah tambahan untuk penyesuaian data.".to_string(),
    });

    let step = PlannedStep {
        id: Uuid::new_v4().to_string(),
        step_type,
        step_name,
        step_order: safe_target_position,
        reason: step_reason,
        user_decision: None,
        recommended_technique: None,
        technique_reason: None,
        generated_script: None,
        parameters: None,
        memory_used: None,
    };

    db.insert_step_at_position(&session.id, &step, safe_target_position)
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

    let mut profile = state.session.require_dataset_profile()?;

    let sec_files = state.session.get_secondary_csvs().unwrap_or_default();
    if !sec_files.is_empty() {
        let mut sec_map: serde_json::Map<String, serde_json::Value> = match profile.secondary_profiles {
            Some(serde_json::Value::Object(map)) => map,
            _ => serde_json::Map::new(),
        };

        for (idx, sec_path) in sec_files.iter().enumerate() {
            let var_name = format!("df{}", idx + 2);
            if !sec_map.contains_key(&var_name) {
                if let Ok(raw_prof) = state.python_client.profile_dataset(sec_path).await {
                    sec_map.insert(var_name, raw_prof);
                }
            }
        }
        profile.secondary_profiles = Some(serde_json::Value::Object(sec_map));
        let _ = state.session.set_dataset_profile(Some(profile.clone()));
    }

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

    let router = state.ai_router.lock().map_err(|e| e.to_string())?.clone();
    let response = router
        .route(TaskType::CodeGeneration, &user_prompt, &system_prompt)
        .await
        .map_err(|e| format!("AI error: {}", e))?;

    state
        .session
        .track_usage_and_emit(&app, response.prompt_tokens, response.completion_tokens);

    let parsed = parse_code_response(&response.content);
    let script = parsed.code;
    let reason = parsed
        .explanation
        .unwrap_or_else(|| "Script custom digenerate AI dari instruksi user.".to_string());

    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.save_pending_step_script(&step_id, &script)
        .map_err(|e| format!("Gagal simpan script custom: {}", e))?;

    Ok(PlannedStep {
        id: step_id,
        step_type: "custom".to_string(),
        step_name,
        step_order: 0,
        reason,
        user_decision: None,
        recommended_technique: None,
        technique_reason: None,
        generated_script: Some(script),
        parameters: None,
        memory_used: None,
    })
}

#[tauri::command]
pub async fn cmd_delete_step(step_id: String, state: State<'_, AppState>) -> Result<(), String> {
    let session = get_or_create_active_session(&state)?;

    let db = state.db.lock().map_err(|e| e.to_string())?;
    let status = db
        .get_step_status(&step_id)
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
    let mut profile = state.session.require_dataset_profile()?;

    let sec_files = state.session.get_secondary_csvs().unwrap_or_default();
    if !sec_files.is_empty() {
        let mut sec_map: serde_json::Map<String, serde_json::Value> = match profile.secondary_profiles {
            Some(serde_json::Value::Object(map)) => map,
            _ => serde_json::Map::new(),
        };

        for (idx, sec_path) in sec_files.iter().enumerate() {
            let var_name = format!("df{}", idx + 2);
            if !sec_map.contains_key(&var_name) {
                if let Ok(raw_prof) = state.python_client.profile_dataset(sec_path).await {
                    sec_map.insert(var_name, raw_prof);
                }
            }
        }
        profile.secondary_profiles = Some(serde_json::Value::Object(sec_map));
        let _ = state.session.set_dataset_profile(Some(profile.clone()));
    }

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

    let router = state.ai_router.lock().map_err(|e| e.to_string())?.clone();
    let response = router
        .route(TaskType::CodeGeneration, &user_prompt, &system_prompt)
        .await
        .map_err(|e| format!("AI error: {}", e))?;

    state
        .session
        .track_usage_and_emit(&app, response.prompt_tokens, response.completion_tokens);

    if let Ok(parsed) = extract_json::<serde_json::Value>(&response.content) {
        let has_recommendation = parsed["has_recommendation"].as_bool().unwrap_or(false);
        let detected_technique = parsed["detected_technique"]
            .as_str()
            .unwrap_or("Custom Processing")
            .to_string();
        let explanation = parsed["explanation"]
            .as_str()
            .unwrap_or("Kode custom sudah diperiksa AI.")
            .to_string();
        let recommended_code = parsed["recommended_code"]
            .as_str()
            .unwrap_or(&user_input)
            .to_string();
        let improvements = parsed["improvements"]
            .as_array()
            .map(|arr| {
                arr.iter()
                    .filter_map(|v| v.as_str().map(|s| s.to_string()))
                    .collect()
            })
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
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<Vec<StepParameter>>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.save_pending_step_script(&step_id, &script)
        .map_err(|e| format!("Gagal menyimpan script step: {}", e))?;

    let mut parameters = db.get_step_parameters(&step_id).unwrap_or_default();
    if !parameters.is_empty() {
        for p in parameters.iter_mut() {
            let pattern = format!(
                r#"\b{}\s*=\s*(['"]?[^,\n\)\s]+['"]?)"#,
                regex::escape(&p.key)
            );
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
        app.emit("step:script_ready", serde_json::json!({
            "step_id": step_id,
            "script": script,
            "parameters": parameters,
        })).ok();
        Ok(Some(parameters))
    } else {
        app.emit("step:script_ready", serde_json::json!({
            "step_id": step_id,
            "script": script,
        })).ok();
        Ok(None)
    }
}
