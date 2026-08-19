// filepath: src/commands/chat/actions.rs

use tauri::{Emitter, State};
use crate::state::AppState;
use crate::models::{RegenerateResult, StepParameter};
use crate::ai::prompts::render_prompt;
use crate::ai::router::TaskType;
use crate::ai::skill::read_skill;

#[tauri::command]
pub async fn cmd_apply_chat_action(
    step_id: String,
    step_type: String,
    technique: String,
    parameters: Option<std::collections::HashMap<String, serde_json::Value>>,
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<RegenerateResult, String> {
    let profile = state.dataset_profile.lock()
        .map_err(|e| e.to_string())?
        .clone()
        .ok_or("Belum ada dataset yang diupload".to_string())?;

    let skill_content = read_skill(&step_type);
    let profile_json = serde_json::to_string_pretty(&profile)
        .unwrap_or_default();
    let system_prompt = render_prompt(
        "chat/apply-action.system.md",
        &[("skill_reference", skill_content)],
    )?;

    let params_str = parameters.as_ref().map(|p| serde_json::to_string_pretty(p).unwrap_or_default()).unwrap_or_default();
    let user_prompt = render_prompt(
        "chat/apply-action.user.md",
        &[
            ("profile_json", profile_json),
            ("step_type", step_type),
            ("technique", technique),
            ("parameters", params_str),
        ],
    )?;

    let router = {
        let r = state.ai_router.lock().map_err(|e| e.to_string())?;
        r.clone()
    };

    let ai_response = router
        .route(TaskType::CodeGeneration, &user_prompt, &system_prompt)
        .await
        .map_err(|e| format!("AI error: {}", e))?;

    state.track_usage_and_emit(&app, ai_response.prompt_tokens, ai_response.completion_tokens);

    let content = ai_response.content.trim();
    let json_str = if let (Some(start), Some(end)) = (content.find('{'), content.rfind('}')) {
        &content[start..=end]
    } else {
        content
    };

    let (script, extracted_params) = if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(json_str) {
        let code = parsed["code"].as_str().unwrap_or(content).to_string();
        let params: Option<Vec<StepParameter>> = parsed.get("parameters")
            .and_then(|p| serde_json::from_value(p.clone()).ok());
        (code, params)
    } else {
        (content.to_string(), None)
    };

    {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        db.save_step_script(&step_id, &script)
            .map_err(|e| format!("Gagal simpan step script: {}", e))?;
        db.update_step_status(&step_id, "pending")
            .map_err(|e| format!("Gagal update step status pending: {}", e))?;

        if let Some(ref params) = extracted_params {
            let _ = db.save_step_parameters(&step_id, params);
        }
    }

    let result = RegenerateResult {
        step_id: step_id.clone(),
        script: script.clone(),
        provider_used: ai_response.provider.clone(),
        parameters: extracted_params,
    };

    app.emit("step:regenerated", &result)
        .map_err(|e| e.to_string())?;

    Ok(result)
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
