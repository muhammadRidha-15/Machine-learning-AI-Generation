// filepath: src/commands/pipeline/objective.rs

use tauri::State;
use crate::state::AppState;
use crate::models::{ObjectiveResult, ObjectiveSpec};
use crate::ai::dataset_access::{profile_json_for_prompt, DatasetAccessMode};
use crate::ai::parser::extract_json;
use crate::ai::prompt_engine::{render_prompt, render_step_prompt};
use crate::ai::router::TaskType;

#[tauri::command]
pub async fn cmd_finalize_objective(
    spec: ObjectiveSpec,
    _app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let _operation = state.workspace_operation()?;
    if let Some(session) = state.session.get_current_session()? {
        state.db()?.save_session_objective(&session.id, &spec)?;
    }
    let _ = state.session.set_problem_type(spec.problem_type.clone());
    let _ = state.session.set_target_column(spec.target_column.clone());
    state.session.set_objective_spec(spec)?;
    Ok(())
}

fn build_objective_user_prompt(
    mode: DatasetAccessMode,
    profile: &crate::models::DatasetProfile,
    objective: &str,
) -> Result<String, String> {
    render_prompt(
        "pipeline/interpret-objective.user.md",
        &[
            ("profile_json", profile_json_for_prompt(mode, profile)),
            ("objective", objective.to_string()),
        ],
    )
}

#[tauri::command]
pub async fn cmd_interpret_objective(
    app: tauri::AppHandle,
    objective: String,
    state: State<'_, AppState>,
) -> Result<ObjectiveResult, String> {
    let _operation = state.workspace_operation()?;
    let profile = state.session.require_dataset_profile()?;
    let dataset_access_mode = state.session.require_dataset_access_mode()?;

    let system_prompt = render_step_prompt("pipeline/interpret-objective.system.md", "engineering", &[])?;
    let user_prompt = build_objective_user_prompt(dataset_access_mode, &profile, &objective)?;

    let router = {
        let r = state.ai_router()?;
        r.clone()
    };

    let ai_response = router.route(TaskType::DataAnalysis, &user_prompt, &system_prompt)
        .await
        .map_err(|e| format!("AI error: {}", e))?;

    state.session.track_usage_and_emit(&app, ai_response.prompt_tokens, ai_response.completion_tokens);

    let result: ObjectiveResult = extract_json(&ai_response.content)?;

    let _ = state.session.set_problem_type(result.problem_type.clone());
    if let Some(target_col) = result.target_columns.first() {
        let _ = state.session.set_target_column(target_col.clone());
    } else {
        let _ = state.session.set_target_column(String::new());
    }

    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::dataset_access::test_support::{profile_with_sample_sentinel, SAMPLE_SENTINEL};

    #[test]
    fn structure_only_objective_prompt_omits_sample_rows() {
        let profile = profile_with_sample_sentinel();
        let structure = build_objective_user_prompt(
            DatasetAccessMode::StructureOnly,
            &profile,
            "Prediksi target",
        )
        .expect("structure prompt");
        let sample = build_objective_user_prompt(
            DatasetAccessMode::SampleData,
            &profile,
            "Prediksi target",
        )
        .expect("sample prompt");

        assert!(!structure.contains(SAMPLE_SENTINEL));
        assert!(sample.contains(SAMPLE_SENTINEL));
    }
}
