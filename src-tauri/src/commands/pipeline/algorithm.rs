// filepath: src-tauri/src/commands/pipeline/algorithm.rs

use tauri::State;
use crate::state::AppState;
use crate::models::{DatasetAlgorithmCandidate, RecommendedAlgorithm};
use crate::ai::parser::extract_json;
use crate::ai::prompt_engine::{render_prompt, render_step_prompt};
use crate::ai::router::TaskType;
use super::algorithm_service::AlgorithmDomainService;

#[tauri::command]
pub async fn cmd_get_dataset_algorithms(
    state: State<'_, AppState>,
) -> Result<Vec<DatasetAlgorithmCandidate>, String> {
    let profile = state.session.require_dataset_profile()?;
    let spec = state.session.get_objective_spec().ok().flatten();
    let preferred_algo = spec.as_ref().and_then(|s| s.algorithm.as_deref());

    Ok(AlgorithmDomainService::evaluate_candidates(&profile, preferred_algo))
}

#[tauri::command]
pub async fn cmd_recommend_algorithm(
    app: tauri::AppHandle,
    objective: String,
    state: State<'_, AppState>,
) -> Result<RecommendedAlgorithm, String> {
    let profile = state.session.require_dataset_profile()?;
    let profile_json = serde_json::to_string_pretty(&profile).unwrap_or_default();

    let system_prompt = render_step_prompt("algorithm/recommend.system.md", "engineering", &[])?;
    let user_prompt = render_prompt(
        "algorithm/recommend.user.md",
        &[
            ("objective", objective),
            ("profile_debug", profile_json),
        ],
    )?;

    let router = {
        let r = state.ai_router()?;
        r.clone()
    };
    let resp = router.route(TaskType::CodeGeneration, &user_prompt, &system_prompt).await
        .map_err(|e| e.to_string())?;

    state.session.track_usage_and_emit(&app, resp.prompt_tokens, resp.completion_tokens);

    extract_json::<RecommendedAlgorithm>(&resp.content)
        .map_err(|e| format!("Gagal parse rekomendasi: {}", e))
}

#[tauri::command]
pub async fn cmd_validate_algorithm(
    app: tauri::AppHandle,
    algorithm: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let profile = state.session.require_dataset_profile()?;
    let profile_json = serde_json::to_string_pretty(&profile).unwrap_or_default();

    let system_prompt = render_step_prompt("algorithm/validate.system.md", "engineering", &[])?;
    let user_prompt = render_prompt(
        "algorithm/validate.user.md",
        &[
            ("algorithm", algorithm),
            ("profile_debug", profile_json),
        ],
    )?;

    let router = {
        let r = state.ai_router()?;
        r.clone()
    };
    let resp = router.route(TaskType::CodeGeneration, &user_prompt, &system_prompt).await
        .map_err(|e| e.to_string())?;

    state.session.track_usage_and_emit(&app, resp.prompt_tokens, resp.completion_tokens);

    Ok(resp.content.trim().to_string())
}
