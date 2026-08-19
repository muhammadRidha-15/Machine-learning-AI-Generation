// filepath: src/commands/pipeline/algorithm.rs

use tauri::State;
use crate::state::AppState;
use crate::models::RecommendedAlgorithm;
use crate::ai::prompts::render_prompt;
use crate::ai::skill::read_skill;
use crate::ai::router::TaskType;
use crate::utils::json::extract_json;

#[tauri::command]
pub async fn cmd_recommend_algorithm(
    app: tauri::AppHandle,
    objective: String,
    state: State<'_, AppState>,
) -> Result<RecommendedAlgorithm, String> {
    let profile = {
        let p = state.dataset_profile.lock().map_err(|e| e.to_string())?;
        p.clone().ok_or("Dataset belum diprofiling")?
    };

    let skill_content = read_skill("engineering");
    let system_prompt = render_prompt(
        "algorithm/recommend.system.md",
        &[("skill_reference", skill_content.clone())],
    )?;
    let user_prompt = render_prompt(
        "algorithm/recommend.user.md",
        &[
            ("objective", objective),
            ("profile_debug", format!("{:?}", profile)),
        ],
    )?;

    let router = state.ai_router.lock().map_err(|e| e.to_string())?.clone();
    let resp = router.route(TaskType::CodeGeneration, &user_prompt, &system_prompt).await
        .map_err(|e| e.to_string())?;

    state.track_usage_and_emit(&app, resp.prompt_tokens, resp.completion_tokens);

    extract_json::<RecommendedAlgorithm>(&resp.content)
        .map_err(|e| format!("Gagal parse rekomendasi: {}", e))
}

#[tauri::command]
pub async fn cmd_validate_algorithm(
    app: tauri::AppHandle,
    algorithm: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let profile = {
        let p = state.dataset_profile.lock().map_err(|e| e.to_string())?;
        p.clone().ok_or("Dataset belum diprofiling")?
    };

    let skill_content = read_skill("engineering");
    let system_prompt = render_prompt(
        "algorithm/validate.system.md",
        &[("skill_reference", skill_content)],
    )?;
    let user_prompt = render_prompt(
        "algorithm/validate.user.md",
        &[
            ("algorithm", algorithm),
            ("profile_debug", format!("{:?}", profile)),
        ],
    )?;

    let router = state.ai_router.lock().map_err(|e| e.to_string())?.clone();
    let resp = router.route(TaskType::CodeGeneration, &user_prompt, &system_prompt).await
        .map_err(|e| e.to_string())?;

    state.track_usage_and_emit(&app, resp.prompt_tokens, resp.completion_tokens);

    Ok(resp.content.trim().to_string())
}
