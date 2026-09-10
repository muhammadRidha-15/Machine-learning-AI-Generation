// filepath: src/commands/pipeline/interview.rs

use crate::ai::parser::extract_json;
use crate::ai::prompt_engine::{render_prompt, render_step_prompt};
use crate::ai::router::TaskType;
use crate::models::{InterviewChatMessage, InterviewResponse};
use crate::state::AppState;
use tauri::State;

#[tauri::command]
pub async fn cmd_interview_chat(
    app: tauri::AppHandle,
    message: String,
    history: Vec<InterviewChatMessage>,
    state: State<'_, AppState>,
) -> Result<InterviewResponse, String> {
    let profile = state.session.require_dataset_profile()?;
    let profile_json = serde_json::to_string_pretty(&profile).unwrap_or_default();
    let history_json = serde_json::to_string_pretty(&history).unwrap_or_default();

    let system_prompt = render_step_prompt("pipeline/interview.system.md", "engineering", &[])?;
    let user_prompt = render_prompt(
        "pipeline/interview.user.md",
        &[
            ("profile_json", profile_json),
            ("history_json", history_json),
            ("message", message),
        ],
    )?;

    let router = state.ai_router.lock().map_err(|e| e.to_string())?.clone();

    let ai_response = router
        .route(TaskType::DataAnalysis, &user_prompt, &system_prompt)
        .await
        .map_err(|e| format!("AI error: {}", e))?;

    state.session.track_usage_and_emit(
        &app,
        ai_response.prompt_tokens,
        ai_response.completion_tokens,
    );

    let result: InterviewResponse = extract_json(&ai_response.content)?;

    Ok(result)
}
