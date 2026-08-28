// filepath: src/commands/chat/actions.rs

use tauri::{Emitter, State};
use crate::state::AppState;
use crate::models::RegenerateResult;
use crate::ai::parser::parse_code_response;
use crate::ai::prompt_engine::{render_prompt, render_step_prompt};
use crate::ai::router::TaskType;

#[tauri::command]
pub async fn cmd_apply_chat_action(
    step_id: String,
    step_type: String,
    technique: String,
    instruction: Option<String>,
    parameters: Option<std::collections::HashMap<String, serde_json::Value>>,
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<RegenerateResult, String> {
    let profile = state.session.require_dataset_profile()?;

    let existing_script = {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        db.get_step_script(&step_id)
            .unwrap_or(None)
            .unwrap_or_default()
    };

    let profile_json = serde_json::to_string_pretty(&profile)
        .unwrap_or_default();
    let system_prompt = render_step_prompt("chat/apply-action.system.md", &step_type, &[])?;

    let params_str = parameters.as_ref().map(|p| serde_json::to_string_pretty(p).unwrap_or_default()).unwrap_or_default();
    let user_prompt = render_prompt(
        "chat/apply-action.user.md",
        &[
            ("profile_json", profile_json),
            ("step_type", step_type),
            ("technique", technique),
            ("instruction", instruction.unwrap_or_default()),
            ("existing_script", existing_script),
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

    state.session.track_usage_and_emit(&app, ai_response.prompt_tokens, ai_response.completion_tokens);

    let parsed = parse_code_response(&ai_response.content);
    let script = parsed.code;
    let extracted_params = parsed.parameters;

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
