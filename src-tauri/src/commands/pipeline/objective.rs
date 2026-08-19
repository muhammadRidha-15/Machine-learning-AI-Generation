// filepath: src/commands/pipeline/objective.rs

use tauri::State;
use crate::state::AppState;
use crate::models::ObjectiveResult;
use crate::ai::prompts::render_prompt;
use crate::ai::router::TaskType;
use crate::ai::skill::read_skill;
use crate::utils::json::extract_json;
use crate::utils::lock::LockExt;

#[tauri::command]
pub async fn cmd_interpret_objective(
    app: tauri::AppHandle,
    objective: String,
    state: State<'_, AppState>,
) -> Result<ObjectiveResult, String> {
    let profile = state.dataset_profile.lock()
        .map_err(|e| e.to_string())?
        .clone()
        .ok_or("Belum ada dataset yang diupload".to_string())?;

    let skill_content = read_skill("engineering");
    let profile_json = serde_json::to_string_pretty(&profile).unwrap_or_default();
    let system_prompt = render_prompt(
        "pipeline/interpret-objective.system.md",
        &[("skill_reference", skill_content)],
    )?;
    let user_prompt = render_prompt(
        "pipeline/interpret-objective.user.md",
        &[
            ("profile_json", profile_json),
            ("objective", objective),
        ],
    )?;

    let router = state.ai_router.lock_safe()?.clone();

    let ai_response = router.route(TaskType::DataAnalysis, &user_prompt, &system_prompt)
        .await
        .map_err(|e| format!("AI error: {}", e))?;

    state.track_usage_and_emit(&app, ai_response.prompt_tokens, ai_response.completion_tokens);

    let result: ObjectiveResult = extract_json(&ai_response.content)?;

    Ok(result)
}
