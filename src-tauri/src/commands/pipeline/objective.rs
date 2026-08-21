// filepath: src/commands/pipeline/objective.rs

use tauri::State;
use crate::state::AppState;
use crate::models::ObjectiveResult;
use crate::ai::parser::extract_json;
use crate::ai::prompt_engine::{render_prompt, render_step_prompt};
use crate::ai::router::TaskType;


#[tauri::command]
pub async fn cmd_interpret_objective(
    app: tauri::AppHandle,
    objective: String,
    state: State<'_, AppState>,
) -> Result<ObjectiveResult, String> {
    let profile = state.session.require_dataset_profile()?;

    let profile_json = serde_json::to_string_pretty(&profile).unwrap_or_default();
    let system_prompt = render_step_prompt("pipeline/interpret-objective.system.md", "engineering", &[])?;
    let user_prompt = render_prompt(
        "pipeline/interpret-objective.user.md",
        &[
            ("profile_json", profile_json),
            ("objective", objective),
        ],
    )?;

    let router = state.ai_router.lock().map_err(|e| e.to_string())?.clone();

    let ai_response = router.route(TaskType::DataAnalysis, &user_prompt, &system_prompt)
        .await
        .map_err(|e| format!("AI error: {}", e))?;

    state.session.track_usage_and_emit(&app, ai_response.prompt_tokens, ai_response.completion_tokens);

    let result: ObjectiveResult = extract_json(&ai_response.content)?;

    Ok(result)
}
