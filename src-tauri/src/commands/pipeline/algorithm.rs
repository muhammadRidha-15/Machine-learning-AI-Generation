// filepath: src-tauri/src/commands/pipeline/algorithm.rs

use tauri::State;
use crate::state::AppState;
use crate::models::{DatasetAlgorithmCandidate, RecommendedAlgorithm};
use crate::ai::dataset_access::{profile_json_for_prompt, DatasetAccessMode};
use crate::ai::parser::extract_json;
use crate::ai::prompt_engine::{render_prompt, render_step_prompt};
use crate::ai::router::TaskType;
use crate::models::DatasetProfile;
use crate::workspace::task_registry;
use super::algorithm_service::AlgorithmDomainService;

fn build_algorithm_system_prompt(prompt_path: &str) -> Result<String, String> {
    render_step_prompt(
        prompt_path,
        "engineering",
        &[(
            "supported_algorithms",
            task_registry::supported_algorithms_prompt_block(),
        )],
    )
}

fn build_recommend_user_prompt(
    mode: DatasetAccessMode,
    profile: &DatasetProfile,
    objective: &str,
) -> Result<String, String> {
    render_prompt(
        "algorithm/recommend.user.md",
        &[
            ("objective", objective.to_string()),
            ("profile_debug", profile_json_for_prompt(mode, profile)),
        ],
    )
}

fn build_validate_user_prompt(
    mode: DatasetAccessMode,
    profile: &DatasetProfile,
    algorithm: &str,
) -> Result<String, String> {
    render_prompt(
        "algorithm/validate.user.md",
        &[
            ("algorithm", algorithm.to_string()),
            ("profile_debug", profile_json_for_prompt(mode, profile)),
        ],
    )
}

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
    let dataset_access_mode = state.session.require_dataset_access_mode()?;

    let system_prompt = build_algorithm_system_prompt("algorithm/recommend.system.md")?;
    let user_prompt = build_recommend_user_prompt(dataset_access_mode, &profile, &objective)?;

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
    let dataset_access_mode = state.session.require_dataset_access_mode()?;

    let system_prompt = build_algorithm_system_prompt("algorithm/validate.system.md")?;
    let user_prompt = build_validate_user_prompt(dataset_access_mode, &profile, &algorithm)?;

    let router = {
        let r = state.ai_router()?;
        r.clone()
    };
    let resp = router.route(TaskType::CodeGeneration, &user_prompt, &system_prompt).await
        .map_err(|e| e.to_string())?;

    state.session.track_usage_and_emit(&app, resp.prompt_tokens, resp.completion_tokens);

    Ok(resp.content.trim().to_string())
}

#[cfg(test)]
mod tests {
    use super::{build_recommend_user_prompt, build_validate_user_prompt};
    use crate::ai::dataset_access::test_support::{profile_with_sample_sentinel, SAMPLE_SENTINEL};
    use crate::ai::dataset_access::DatasetAccessMode;

    #[test]
    fn structure_only_algorithm_prompts_omit_sample_rows() {
        let profile = profile_with_sample_sentinel();
        let recommend_structure = build_recommend_user_prompt(
            DatasetAccessMode::StructureOnly,
            &profile,
            "Prediksi target",
        )
        .expect("recommend structure");
        let validate_structure =
            build_validate_user_prompt(DatasetAccessMode::StructureOnly, &profile, "Random Forest")
                .expect("validate structure");
        let recommend_sample = build_recommend_user_prompt(
            DatasetAccessMode::SampleData,
            &profile,
            "Prediksi target",
        )
        .expect("recommend sample");

        assert!(!recommend_structure.contains(SAMPLE_SENTINEL));
        assert!(!validate_structure.contains(SAMPLE_SENTINEL));
        assert!(recommend_sample.contains(SAMPLE_SENTINEL));
    }
}
