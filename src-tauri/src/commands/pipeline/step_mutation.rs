// filepath: src/commands/pipeline/step_mutation.rs

use std::collections::HashMap;

use crate::ai::dataset_access::{profile_json_for_prompt, DatasetAccessMode};
use crate::ai::parser::{extract_json, parse_code_response};
use crate::ai::prompt_engine::{read_preprocessing_guide, render_prompt, render_step_prompt};
use crate::ai::router::TaskType;
use crate::models::{
    CustomStepAnalysisResult, DatasetProfile, PlannedStep, RegenerateResult, SessionInfo,
    StepParameter,
};
use crate::state::AppState;
use crate::workspace::resolve_optimal_step_position_with_catalog;
use tauri::{Emitter, State};

use uuid::Uuid;

fn build_custom_step_user_prompt(
    mode: DatasetAccessMode,
    profile: &DatasetProfile,
    step_name: &str,
    instruction: &str,
) -> Result<String, String> {
    render_prompt(
        "pipeline/custom-step.user.md",
        &[
            ("profile_json", profile_json_for_prompt(mode, profile)),
            ("step_name", step_name.to_string()),
            ("instruction", instruction.to_string()),
        ],
    )
}

fn build_custom_step_review_user_prompt(
    mode: DatasetAccessMode,
    profile: &DatasetProfile,
    step_name: &str,
    user_script: &str,
    guides_context: &str,
) -> Result<String, String> {
    render_prompt(
        "pipeline/custom-step-review.user.md",
        &[
            ("profile_json", profile_json_for_prompt(mode, profile)),
            ("step_name", step_name.to_string()),
            ("user_script", user_script.to_string()),
            ("guides_context", guides_context.to_string()),
        ],
    )
}

fn build_regenerate_user_prompt(
    mode: DatasetAccessMode,
    profile: &DatasetProfile,
    step_type: &str,
    technique: &str,
    existing_script: &str,
    parameters: &str,
    error_context: &str,
    label_transform_instruction: &str,
) -> Result<String, String> {
    render_prompt(
        "pipeline/regenerate-step.user.md",
        &[
            ("profile_json", profile_json_for_prompt(mode, profile)),
            ("step_type", step_type.to_string()),
            ("technique", technique.to_string()),
            ("existing_script", existing_script.to_string()),
            ("parameters", parameters.to_string()),
            ("error_context", error_context.to_string()),
            ("label_transform_instruction", label_transform_instruction.to_string()),
        ],
    )
}

fn get_or_create_active_session(state: &State<'_, AppState>) -> Result<SessionInfo, String> {
    state.session.get_or_create_session(|csv_path| {
        let session_id = Uuid::new_v4().to_string();
        let dataset_name = std::path::Path::new(csv_path)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("unknown.csv")
            .to_string();

        let db = state.db()?;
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
    let _operation = state.workspace_operation()?;
    if step_name.trim().is_empty() {
        return Err("Nama step tidak boleh kosong".to_string());
    }
    if !super::planning::is_supported_pipeline_step(&step_type) {
        return Err(format!("Jenis langkah tidak didukung: {step_type}"));
    }
    let step_type = crate::workspace::step_catalog::canonicalize_step_type(&step_type);

    let session = get_or_create_active_session(&state)?;

    let db = state.db()?;
    let existing_steps = db.get_session_steps(&session.id).unwrap_or_default();
    let catalog_entries = db
        .list_visible_step_catalog(Some(&session.id), state.catalog_mode)
        .unwrap_or_default();

    let min_pos = i32::from(existing_steps.iter().any(|s| s.step_type == "load_data"));
    let safe_target_position = if step_type == "load_data" {
        0
    } else if target_position < min_pos {
        resolve_optimal_step_position_with_catalog(
            &existing_steps,
            &step_type,
            Some(&step_name),
            reason.as_deref(),
            &catalog_entries,
        ) as i32
    } else {
        target_position
    };

    let step_reason = reason.filter(|r| !r.trim().is_empty()).unwrap_or_else(|| match step_type.as_str() {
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
        columns_affected: None,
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
    let _operation = state.workspace_operation()?;
    if instruction.trim().is_empty() {
        return Err("Instruksi AI tidak boleh kosong".to_string());
    }

    let profile = state.session.require_dataset_profile()?;
    let dataset_access_mode = state.session.require_dataset_access_mode()?;
    let system_prompt = render_prompt("pipeline/custom-step.system.md", &[])?;
    let user_prompt = build_custom_step_user_prompt(
        dataset_access_mode,
        &profile,
        &step_name,
        &instruction,
    )?;

    let router = {
        let r = state.ai_router()?;
        r.clone()
    };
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

    let db = state.db()?;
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
        columns_affected: None,
    })
}

const MANDATORY_DELETE_ANCHORS: &[&str] = &[
    "load_data",
    "split_data",
    "train_test_data",
    "training",
    "model_comparison",
    "evaluation",
];

pub(crate) fn validate_step_deletable(status: &str, step_type: &str) -> Result<(), String> {
    let canonical = crate::workspace::step_catalog::canonicalize_step_type(step_type);
    if MANDATORY_DELETE_ANCHORS.contains(&canonical.as_str()) {
        return Err(format!(
            "Step jangkar wajib '{canonical}' tidak bisa dihapus dari pipeline"
        ));
    }
    if status != "pending" && status != "failed" {
        return Err("Step yang sudah dijalankan tidak bisa dihapus".to_string());
    }
    Ok(())
}

#[tauri::command]
pub async fn cmd_delete_step(step_id: String, state: State<'_, AppState>) -> Result<(), String> {
    let _operation = state.workspace_operation()?;
    let session = get_or_create_active_session(&state)?;

    let db = state.db()?;
    let (status, step_type) = db
        .get_step_status_and_type(&step_id)
        .map_err(|e| format!("Step tidak ditemukan: {}", e))?;
    validate_step_deletable(&status, &step_type)?;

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
    let profile = state.session.require_dataset_profile()?;
    let dataset_access_mode = state.session.require_dataset_access_mode()?;
    let safe_guide = read_preprocessing_guide("safe_execution");
    let general_guide = read_preprocessing_guide("preprocessing");
    let combined_guides = format!("{}\n\n---\n\n{}", safe_guide, general_guide);

    let user_input = if script.trim().is_empty() {
        instruction.clone().unwrap_or_else(|| step_name.clone())
    } else {
        script.clone()
    };

    let system_prompt = render_prompt("pipeline/custom-step-review.system.md", &[])?;
    let user_prompt = build_custom_step_review_user_prompt(
        dataset_access_mode,
        &profile,
        &step_name,
        &user_input,
        &combined_guides,
    )?;

    let router = {
        let r = state.ai_router()?;
        r.clone()
    };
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
    let _operation = state.workspace_operation()?;
    let db = state.db()?;
    db.save_user_step_script(&step_id, &script)
        .map_err(|e| format!("Gagal menyimpan script step: {}", e))?;

    app.emit("step:script_ready", serde_json::json!({
        "step_id": step_id,
        "script": script,
    })).ok();
    Ok(None)
}

pub(crate) fn validate_regenerate_step_input(
    step_id: &str,
    step_type: &str,
    technique: &str,
) -> Result<(), String> {
    if step_id.trim().is_empty() {
        return Err("Step ID tidak boleh kosong".to_string());
    }
    if step_type.trim().is_empty() {
        return Err("Step type tidak boleh kosong".to_string());
    }
    if technique.trim().is_empty() {
        return Err("Teknik tidak boleh kosong".to_string());
    }
    Ok(())
}

fn create_default_step_parameter(key: &str, val: &serde_json::Value) -> StepParameter {
    StepParameter {
        key: key.to_string(),
        label: key.to_string(),
        description: String::new(),
        param_type: match val {
            serde_json::Value::Number(_) => "number".to_string(),
            serde_json::Value::Bool(_) => "boolean".to_string(),
            serde_json::Value::Array(_) => "list".to_string(),
            _ => "string".to_string(),
        },
        value: val.clone(),
        default: val.clone(),
        options: None,
        min: None,
        max: None,
        step: None,
        unit: None,
        source: Default::default(),
        ignored: false,
    }
}

pub(crate) fn merge_regenerate_parameters(
    stored: &[StepParameter],
    input_params: Option<&HashMap<String, serde_json::Value>>,
    parsed_params: Option<&[StepParameter]>,
) -> (Option<Vec<StepParameter>>, bool) {
    let has_input = input_params.is_some();
    let has_parsed = parsed_params.is_some();

    if !has_input && !has_parsed {
        let preserved = if stored.is_empty() {
            None
        } else {
            Some(stored.to_vec())
        };
        return (preserved, false);
    }

    let mut result = parsed_params.unwrap_or(stored).to_vec();
    if let Some(inputs) = input_params {
        for existing in stored {
            if !result.iter().any(|p| p.key == existing.key) {
                result.push(existing.clone());
            }
        }
        let mut input_keys: Vec<_> = inputs.keys().collect();
        input_keys.sort();
        for key in input_keys {
            let value = &inputs[key];
            let index = result.iter().position(|p| p.key == *key);
            let mut updated = stored.iter().find(|p| p.key == *key)
                .or_else(|| index.map(|i| &result[i]))
                .cloned()
                .unwrap_or_else(|| create_default_step_parameter(key, value));
            updated.value = value.clone();
            updated.source = crate::models::step_parameters::ParameterSource::User;
            if let Some(i) = index {
                result[i] = updated;
            } else {
                result.push(updated);
            }
        }
    }
    (Some(result), true)
}

async fn regenerate_step_core(
    state: &AppState,
    step_id: &str,
    step_type: &str,
    technique: &str,
    parameters: Option<HashMap<String, serde_json::Value>>,
    track_usage: impl Fn(u64, u64),
) -> Result<RegenerateResult, String> {
    let _operation = state.workspace_operation()?;
    validate_regenerate_step_input(step_id, step_type, technique)?;

    let profile = state.session.require_dataset_profile()?;
    let dataset_access_mode = state.session.require_dataset_access_mode()?;

    use crate::models::step_parameters::ParameterPolicy;
    let (existing_script, stored_parameters, policy, last_error) = {
        let db = state.db()?;
        let policy = db.get_parameter_policy(step_id)
            .map_err(|e| format!("Step tidak ditemukan: {e}"))?;
        let script = db.get_step_script(step_id).map_err(|e| e.to_string())?.unwrap_or_default();
        let params = db.get_step_parameters(step_id).map_err(|e| e.to_string())?;
        let last_error = db.get_step_last_error(step_id).ok().flatten();
        (script, params, policy, last_error)
    };

    let system_prompt = render_step_prompt("pipeline/regenerate-step.system.md", step_type, &[])?;

    let params_str = parameters
        .as_ref()
        .map(|p| serde_json::to_string_pretty(p).unwrap_or_default())
        .unwrap_or_default();

    let error_context = last_error
        .as_deref()
        .map(|error| format!("Kegagalan eksekusi terakhir (stderr ringkas):\n{error}"))
        .unwrap_or_default();

    let is_data_labeling = crate::workspace::step_catalog::canonicalize_step_type(step_type)
        == "data_labeling";
    let label_transform_instruction = if is_data_labeling {
        let target_column = state
            .session
            .get_target_column()
            .ok()
            .flatten()
            .unwrap_or_default();
        let transform = state
            .session
            .get_objective_spec()
            .ok()
            .flatten()
            .and_then(|spec| spec.target_label_transform);
        transform.map_or_else(String::new, |transform| {
            super::planning_prompts::build_label_transform_instruction(
                &profile,
                std::slice::from_ref(&target_column),
                Some(&transform),
            )
        })
    } else {
        String::new()
    };

    let user_prompt = build_regenerate_user_prompt(
        dataset_access_mode,
        &profile,
        step_type,
        technique,
        &existing_script,
        &params_str,
        &error_context,
        &label_transform_instruction,
    )?;

    let router = {
        let r = state.ai_router()?;
        r.clone()
    };
    let mut cancel_guard = state.register_step_cancel(step_id);
    let ai_response = match cancel_guard
        .run_cancellable(router.route(TaskType::CodeGeneration, &user_prompt, &system_prompt))
        .await
    {
        None => return Err("EXECUTION_CANCELLED: Regenerasi dibatalkan oleh pengguna.".to_string()),
        Some(Ok(response)) => response,
        Some(Err(error)) => return Err(format!("AI error: {}", error)),
    };

    track_usage(ai_response.prompt_tokens, ai_response.completion_tokens);

    let parsed = parse_code_response(&ai_response.content);
    let script = parsed.code.trim().to_string();
    if script.is_empty() {
        return Err("AI gagal generate script yang valid".to_string());
    }

    let (merged_params, should_persist_params) = if policy == ParameterPolicy::None {
        (None, false)
    } else {
        if let Some(error) = parsed.parameter_error {
            return Err(error);
        }
        merge_regenerate_parameters(&stored_parameters, parameters.as_ref(), parsed.parameters.as_deref())
    };
    let candidate = should_persist_params.then_some(merged_params.as_deref()).flatten();
    let saved = state.db()?.save_regenerated_step(step_id, &script, candidate)
        .map_err(|e| format!("Gagal simpan hasil regenerasi: {e}"))?;
    let merged_params = saved.or(merged_params);

    Ok(RegenerateResult {
        step_id: step_id.to_string(),
        script,
        provider_used: ai_response.provider,
        parameters: merged_params,
    })
}

#[tauri::command]
pub async fn cmd_regenerate_step(
    step_id: String,
    step_type: String,
    technique: String,
    parameters: Option<HashMap<String, serde_json::Value>>,
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<RegenerateResult, String> {
    let result = regenerate_step_core(
        &state,
        &step_id,
        &step_type,
        &technique,
        parameters,
        |input, output| { state.session.track_usage_and_emit(&app, input, output); },
    )
    .await?;
    app.emit("step:regenerated", &result)
        .map_err(|e| e.to_string())?;
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::path::Path;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;
    use std::time::Duration;
    use crate::db::Database;
    use crate::ai::router9_client::NineRouterClient;
    use crate::models::SessionInfo;
    use crate::workspace::session::WorkspaceSession;
    use crate::ai::dataset_access::test_support::{profile_with_sample_sentinel, SAMPLE_SENTINEL};

    fn hanging_provider() -> (String, Arc<AtomicUsize>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let hits = Arc::new(AtomicUsize::new(0));
        let hits_for_thread = hits.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut stream) = stream else { break };
                hits_for_thread.fetch_add(1, Ordering::SeqCst);
                let mut buffer = [0u8; 4096];
                let _ = stream.read(&mut buffer);
                std::thread::sleep(Duration::from_secs(5));
                let body = "{}";
                let _ = write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", body.len(), body);
            }
        });
        (url, hits)
    }

    #[tokio::test]
    async fn regenerate_cancel_drops_ai_future_releases_lock_and_keeps_old_state() {
        let (provider, hits) = hanging_provider();
        let db = Database::open(Path::new(":memory:")).unwrap();
        db.conn.execute(
            "INSERT INTO pipeline_steps (id, step_type, status, generated_script) VALUES ('step-1', 'scaling', 'completed', 'ORIGINAL_SCRIPT')",
            [],
        ).unwrap();
        let original_params = vec![StepParameter {
            key: "with_mean".to_string(),
            label: "With Mean".to_string(),
            description: String::new(),
            param_type: "boolean".to_string(),
            value: serde_json::json!(true),
            default: serde_json::json!(false),
            options: None,
            min: None,
            max: None,
            step: None,
            unit: None,
            source: Default::default(),
            ignored: false,
        }];
        db.save_executed_step_parameters("step-1", &original_params).unwrap();

        let state = AppState::test_state(db).unwrap();
        state.session.store_upload(
            "source.csv".into(),
            None,
            profile_with_sample_sentinel(),
            SessionInfo { id: "s".into(), dataset_name: "source.csv".into() },
        ).unwrap();
        state.session.set_dataset_access_mode(Some(DatasetAccessMode::StructureOnly)).unwrap();
        let mut client = NineRouterClient::new("local-test".into());
        client.base_url = provider;
        state.ai_router().unwrap().nine_router = Some(client);
        let state = Arc::new(state);

        let handle = tokio::spawn({
            let state = Arc::clone(&state);
            async move {
                regenerate_step_core(&state, "step-1", "scaling", "StandardScaler", None, |_, _| {}).await
            }
        });
        for _ in 0..200 {
            if hits.load(Ordering::SeqCst) > 0 { break; }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        assert!(hits.load(Ordering::SeqCst) > 0, "AI request never reached provider");
        assert_eq!(state.cancel_step("step-1"), (true, false, None));
        let result = handle.await.unwrap();
        assert!(
            result.as_ref().err().is_some_and(|error| error.contains("EXECUTION_CANCELLED")),
            "unexpected result: {result:?}"
        );
        assert!(!state.has_step_cancel("step-1"));
        assert!(state.workspace_operation().is_ok(), "workspace_operation lock leaked");

        let db = state.db().unwrap();
        assert_eq!(db.get_step_status("step-1").unwrap(), "completed");
        assert_eq!(db.get_step_script("step-1").unwrap().as_deref(), Some("ORIGINAL_SCRIPT"));
        let params = db.get_step_parameters("step-1").unwrap();
        assert_eq!(params.len(), 1);
        assert_eq!(params[0].value, serde_json::json!(true));
    }

    #[test]
    fn structure_only_step_mutation_prompts_omit_sample_rows() {
        let profile = profile_with_sample_sentinel();
        let structure_prompts = [
            build_custom_step_user_prompt(
                DatasetAccessMode::StructureOnly,
                &profile,
                "Normalisasi",
                "Skalakan umur",
            )
            .expect("custom step"),
            build_custom_step_review_user_prompt(
                DatasetAccessMode::StructureOnly,
                &profile,
                "Normalisasi",
                "df['umur'] = 0",
                "guide",
            )
            .expect("custom review"),
            build_regenerate_user_prompt(
                DatasetAccessMode::StructureOnly,
                &profile,
                "scaling",
                "StandardScaler",
                "df['umur'] = 0",
                "{}",
                "",
                "",
            )
            .expect("regenerate"),
        ];
        let sample_prompt = build_custom_step_user_prompt(
            DatasetAccessMode::SampleData,
            &profile,
            "Normalisasi",
            "Skalakan umur",
        )
        .expect("sample prompt");

        assert!(structure_prompts
            .iter()
            .all(|prompt| !prompt.contains(SAMPLE_SENTINEL)));
        assert!(sample_prompt.contains(SAMPLE_SENTINEL));
    }

    #[test]
    fn regenerate_prompt_includes_error_context_only_when_present() {
        let profile = profile_with_sample_sentinel();
        let error = "Kegagalan eksekusi terakhir (stderr ringkas):\nline2\nValueError: boom";
        let with_error = build_regenerate_user_prompt(
            DatasetAccessMode::SampleData,
            &profile,
            "scaling",
            "StandardScaler",
            "df['x'] = 1",
            "{}",
            error,
            "",
        )
        .expect("prompt with error");
        assert!(with_error.contains("ValueError: boom"), "{with_error}");
        assert!(!with_error.contains("{{error_context}}"));
        assert!(!with_error.contains("Transformasi label target AKTIF"), "{with_error}");

        let without_error = build_regenerate_user_prompt(
            DatasetAccessMode::SampleData,
            &profile,
            "scaling",
            "StandardScaler",
            "df['x'] = 1",
            "{}",
            "",
            "",
        )
        .expect("prompt without error");
        assert!(!without_error.contains("{{error_context}}"));
        assert!(!without_error.contains("Kegagalan eksekusi terakhir"));
        assert!(without_error.contains("Dataset profile:"));
    }

    #[test]
    fn test_validate_regenerate_step_input_valid() {
        assert!(validate_regenerate_step_input("step-1", "scaling", "StandardScaler").is_ok());
    }

    #[test]
    fn test_validate_regenerate_step_input_empty_step_id() {
        let res = validate_regenerate_step_input("", "scaling", "StandardScaler");
        assert!(res.is_err());
        assert_eq!(res.unwrap_err(), "Step ID tidak boleh kosong");

        let res_ws = validate_regenerate_step_input("   ", "scaling", "StandardScaler");
        assert!(res_ws.is_err());
    }

    #[test]
    fn test_validate_regenerate_step_input_empty_step_type() {
        let res = validate_regenerate_step_input("step-1", "", "StandardScaler");
        assert!(res.is_err());
        assert_eq!(res.unwrap_err(), "Step type tidak boleh kosong");

        let res_ws = validate_regenerate_step_input("step-1", " \t ", "StandardScaler");
        assert!(res_ws.is_err());
    }

    #[test]
    fn test_validate_regenerate_step_input_empty_technique() {
        let res = validate_regenerate_step_input("step-1", "scaling", "");
        assert!(res.is_err());
        assert_eq!(res.unwrap_err(), "Teknik tidak boleh kosong");

        let res_ws = validate_regenerate_step_input("step-1", "scaling", "   ");
        assert!(res_ws.is_err());
    }

    #[test]
    fn test_merge_parameters_both_none_preserves_stored() {
        let stored = vec![
            StepParameter {
                key: "k1".to_string(),
                label: "Key 1".to_string(),
                description: "Desc 1".to_string(),
                param_type: "number".to_string(),
                value: serde_json::json!(10),
                default: serde_json::json!(10),
                options: None,
                min: Some(0.0),
                max: Some(100.0),
                step: Some(1.0),
                unit: None,
                source: Default::default(),
                ignored: false,
            },
        ];

        let (result, should_persist) = merge_regenerate_parameters(&stored, None, None);
        assert!(!should_persist, "Should not rewrite DB when both are None");
        assert_eq!(result.as_ref().map(|v| v.len()), Some(1));
        assert_eq!(result.unwrap()[0].key, "k1");
    }

    #[test]
    fn test_merge_parameters_both_none_empty_stored() {
        let stored: Vec<StepParameter> = vec![];
        let (result, should_persist) = merge_regenerate_parameters(&stored, None, None);
        assert!(!should_persist);
        assert!(result.is_none());
    }

    #[test]
    fn test_merge_parameters_user_edits_win_and_keep_provenance() {
        let stored = vec![
            StepParameter {
                key: "k1".to_string(),
                label: "Key 1".to_string(),
                description: "Stored description".to_string(),
                param_type: "number".to_string(),
                value: serde_json::json!(10),
                default: serde_json::json!(10),
                options: None,
                min: None,
                max: None,
                step: None,
                unit: None,
                source: Default::default(),
                ignored: false,
            },
            StepParameter {
                key: "k2".to_string(),
                label: "Key 2".to_string(),
                description: "Stored k2".to_string(),
                param_type: "string".to_string(),
                value: serde_json::json!("stored_val"),
                default: serde_json::json!("def"),
                options: None,
                min: None,
                max: None,
                step: None,
                unit: None,
                source: Default::default(),
                ignored: false,
            },
        ];

        let mut inputs = HashMap::new();
        inputs.insert("k1".to_string(), serde_json::json!(15));
        inputs.insert("k2".to_string(), serde_json::json!("user_val"));
        inputs.insert("k3".to_string(), serde_json::json!(true));

        let parsed = vec![
            StepParameter {
                key: "k1".to_string(),
                label: "Key 1 AI".to_string(),
                description: "AI desc".to_string(),
                param_type: "number".to_string(),
                value: serde_json::json!(99),
                default: serde_json::json!(0),
                options: None,
                min: None,
                max: None,
                step: None,
                unit: None,
                source: Default::default(),
                ignored: false,
            },
            StepParameter {
                key: "k4".to_string(),
                label: "Key 4".to_string(),
                description: "Parsed only".to_string(),
                param_type: "number".to_string(),
                value: serde_json::json!(40),
                default: serde_json::json!(40),
                options: None,
                min: None,
                max: None,
                step: None,
                unit: None,
                source: Default::default(),
                ignored: false,
            },
        ];

        let (result, should_persist) = merge_regenerate_parameters(&stored, Some(&inputs), Some(&parsed));
        assert!(should_persist);
        let merged = result.expect("Should have merged parameters");

        let k1 = merged.iter().find(|p| p.key == "k1").expect("k1 must exist");
        assert_eq!(k1.value, serde_json::json!(15));
        assert_eq!(k1.source, crate::models::step_parameters::ParameterSource::User);

        let k4 = merged.iter().find(|p| p.key == "k4").expect("k4 must exist");
        assert_eq!(k4.value, serde_json::json!(40));

        let k2 = merged.iter().find(|p| p.key == "k2").expect("k2 must be retained");
        assert_eq!(k2.value, serde_json::json!("user_val"));
        assert_eq!(k2.description, "Stored k2");

        let k3 = merged.iter().find(|p| p.key == "k3").expect("k3 must be retained");
        assert_eq!(k3.value, serde_json::json!(true));
        assert_eq!(k3.param_type, "boolean");
    }

    #[test]
    fn test_merge_parameters_input_preserved_when_parsed_absent() {
        let stored = vec![
            StepParameter {
                key: "strategy".to_string(),
                label: "Strategy".to_string(),
                description: "Imputation strategy".to_string(),
                param_type: "select".to_string(),
                value: serde_json::json!("mean"),
                default: serde_json::json!("mean"),
                options: Some(vec!["mean".to_string(), "median".to_string()]),
                min: None,
                max: None,
                step: None,
                unit: None,
                source: Default::default(),
                ignored: false,
            },
        ];

        let mut inputs = HashMap::new();
        inputs.insert("strategy".to_string(), serde_json::json!("median"));
        inputs.insert("fill_value".to_string(), serde_json::json!(0));

        let (result, should_persist) = merge_regenerate_parameters(&stored, Some(&inputs), None);
        assert!(should_persist);
        let merged = result.expect("Should have parameters");

        let strategy = merged.iter().find(|p| p.key == "strategy").unwrap();
        assert_eq!(strategy.value, serde_json::json!("median"));
        assert_eq!(strategy.options, Some(vec!["mean".to_string(), "median".to_string()]));

        let fill_val = merged.iter().find(|p| p.key == "fill_value").unwrap();
        assert_eq!(fill_val.value, serde_json::json!(0));
        assert_eq!(fill_val.param_type, "number");
    }

    #[test]
    fn test_merge_parameters_parsed_only_no_input() {
        let stored = vec![];
        let parsed = vec![
            StepParameter {
                key: "n_neighbors".to_string(),
                label: "N Neighbors".to_string(),
                description: "".to_string(),
                param_type: "number".to_string(),
                value: serde_json::json!(5),
                default: serde_json::json!(5),
                options: None,
                min: None,
                max: None,
                step: None,
                unit: None,
                source: Default::default(),
                ignored: false,
            },
        ];

        let (result, should_persist) = merge_regenerate_parameters(&stored, None, Some(&parsed));
        assert!(should_persist);
        let merged = result.expect("Should have parameters");
        assert_eq!(merged.len(), 1);
        assert_eq!(merged[0].key, "n_neighbors");
    }

    #[test]
    fn test_reject_empty_parsed_code() {
        let empty_responses = vec![
            "",
            "   \n  \t ",
            "```python\n\n```",
            "```python\n   \n```",
        ];

        for resp in empty_responses {
            let parsed = parse_code_response(resp);
            let script = parsed.code.trim().to_string();
            let err = if script.is_empty() {
                Err("AI gagal generate script yang valid".to_string())
            } else {
                Ok(script)
            };
            assert!(err.is_err());
            assert_eq!(err.unwrap_err(), "AI gagal generate script yang valid");
        }
    }

    #[test]
    fn test_code_parsing_markdown_and_parameters() {
        let ai_content = r#"{
    "code": "scaler = StandardScaler()\ndf[cols] = scaler.fit_transform(df[cols])",
    "parameters": [
        {
            "key": "with_mean",
            "label": "With Mean",
            "description": "Center data before scaling",
            "param_type": "boolean",
            "value": true,
            "default": true
        }
    ]
}"#;
        let parsed = parse_code_response(ai_content);
        assert!(parsed.code.contains("scaler = StandardScaler()"));
        assert!(parsed.parameters.is_some());
        let params = parsed.parameters.unwrap();
        assert_eq!(params.len(), 1);
        assert_eq!(params[0].key, "with_mean");
        assert_eq!(params[0].value, serde_json::json!(true));

        let raw_md = "```python\nscaler = StandardScaler()\ndf[cols] = scaler.fit_transform(df[cols])\n```";
        let parsed_raw = parse_code_response(raw_md);
        assert_eq!(parsed_raw.code, "scaler = StandardScaler()\ndf[cols] = scaler.fit_transform(df[cols])");
    }

    #[test]
    fn test_missing_profile_fails_before_mutation() {
        let session = WorkspaceSession::new();
        let res = session.require_dataset_profile();
        assert!(res.is_err());
        assert!(res.unwrap_err().contains("Belum ada dataset yang diupload"));
    }

    #[test]
    fn test_missing_step_in_db_fails() {
        let db = Database::open(Path::new(":memory:")).expect("Failed to open test DB");
        let res = db.get_step_status("nonexistent-step");
        assert!(res.is_err());
    }

    #[test]
    fn delete_allows_pending_and_failed_non_anchor_steps_only() {
        assert!(validate_step_deletable("pending", "drop_columns").is_ok());
        assert!(validate_step_deletable("failed", "drop_columns").is_ok());
        assert!(validate_step_deletable("failed", "custom").is_ok());

        for status in ["success", "running", "skipped"] {
            let error = validate_step_deletable(status, "drop_columns").unwrap_err();
            assert!(error.contains("tidak bisa dihapus"), "{status}: {error}");
        }

        for anchor in [
            "load_data",
            "split_data",
            "train_test_data",
            "training",
            "model_comparison",
            "evaluation",
        ] {
            for status in ["pending", "failed"] {
                let error = validate_step_deletable(status, anchor).unwrap_err();
                assert!(error.contains("jangkar wajib"), "{anchor}: {error}");
                assert!(error.contains(anchor), "{anchor}: {error}");
            }
        }
    }

    #[test]
    fn test_persistence_and_pending_status() {
        let db = Database::open(Path::new(":memory:")).expect("Failed to open test DB");
        db.conn.execute_batch("PRAGMA foreign_keys = OFF;").unwrap();

        let session_id = "sess-test";
        let step_id = "step-test";

        db.create_session(session_id, "data.csv").unwrap();
        let initial_step = PlannedStep {
            id: step_id.to_string(),
            step_type: "scaling".to_string(),
            step_name: "Feature Scaling".to_string(),
            step_order: 1,
            reason: "Scale features".to_string(),
            user_decision: None,
            recommended_technique: Some("StandardScaler".to_string()),
            technique_reason: None,
            generated_script: Some("old_script()".to_string()),
            parameters: None,
            memory_used: None,
            columns_affected: None,
        };
        db.insert_step_at_position(session_id, &initial_step, 1).unwrap();
        db.update_step_status(step_id, "completed").unwrap();

        let new_script = "scaler = StandardScaler()\ndf[cols] = scaler.fit_transform(df[cols])";
        db.save_pending_step_script(step_id, new_script).unwrap();
        db.update_step_status(step_id, "pending").unwrap();

        let params = vec![
            StepParameter {
                key: "with_mean".to_string(),
                label: "With Mean".to_string(),
                description: "".to_string(),
                param_type: "boolean".to_string(),
                value: serde_json::json!(true),
                default: serde_json::json!(true),
                options: None,
                min: None,
                max: None,
                step: None,
                unit: None,
                source: Default::default(),
                ignored: false,
            },
        ];
        db.save_executed_step_parameters(step_id, &params).unwrap();

        let status = db.get_step_status(step_id).unwrap();
        assert_eq!(status, "pending");

        let stored_script = db.get_step_script(step_id).unwrap().unwrap();
        assert_eq!(stored_script, new_script);

        let stored_params = db.get_step_parameters(step_id).unwrap();
        assert_eq!(stored_params.len(), 1);
        assert_eq!(stored_params[0].key, "with_mean");
    }

    #[test]
    fn test_failures_leave_stored_values_unchanged() {
        let db = Database::open(Path::new(":memory:")).expect("Failed to open test DB");
        db.conn.execute_batch("PRAGMA foreign_keys = OFF;").unwrap();

        let session_id = "sess-fail-test";
        let step_id = "step-fail-test";

        db.create_session(session_id, "data.csv").unwrap();
        let orig_script = "original_unmodified_script()";
        let initial_step = PlannedStep {
            id: step_id.to_string(),
            step_type: "encoding".to_string(),
            step_name: "Categorical Encoding".to_string(),
            step_order: 1,
            reason: "Encode categories".to_string(),
            user_decision: None,
            recommended_technique: Some("OneHotEncoder".to_string()),
            technique_reason: None,
            generated_script: Some(orig_script.to_string()),
            parameters: None,
            memory_used: None,
            columns_affected: None,
        };
        db.insert_step_at_position(session_id, &initial_step, 1).unwrap();
        db.save_step_script(step_id, orig_script).unwrap();
        db.update_step_status(step_id, "completed").unwrap();

        let orig_params = vec![
            StepParameter {
                key: "handle_unknown".to_string(),
                label: "Handle Unknown".to_string(),
                description: "".to_string(),
                param_type: "string".to_string(),
                value: serde_json::json!("ignore"),
                default: serde_json::json!("error"),
                options: None,
                min: None,
                max: None,
                step: None,
                unit: None,
                source: Default::default(),
                ignored: false,
            },
        ];
        db.save_executed_step_parameters(step_id, &orig_params).unwrap();

        assert!(validate_regenerate_step_input("", "encoding", "OneHotEncoder").is_err());
        assert_eq!(db.get_step_status(step_id).unwrap(), "completed");
        assert_eq!(db.get_step_script(step_id).unwrap().unwrap(), orig_script);
        assert_eq!(db.get_step_parameters(step_id).unwrap().len(), 1);

        let ai_raw = "";
        let parsed = parse_code_response(ai_raw);
        let script = parsed.code.trim();
        let code_check: Result<&str, String> = if script.is_empty() {
            Err("AI gagal generate script yang valid".to_string())
        } else {
            Ok(script)
        };
        assert!(code_check.is_err());

        assert_eq!(db.get_step_status(step_id).unwrap(), "completed");
        assert_eq!(db.get_step_script(step_id).unwrap().unwrap(), orig_script);
        let current_params = db.get_step_parameters(step_id).unwrap();
        assert_eq!(current_params.len(), 1);
        assert_eq!(current_params[0].key, "handle_unknown");
        assert_eq!(current_params[0].value, serde_json::json!("ignore"));
    }

    #[test]
    fn test_event_payload_structure() {
        let result = RegenerateResult {
            step_id: "step-123".to_string(),
            script: "import pandas as pd".to_string(),
            provider_used: "claude".to_string(),
            parameters: Some(vec![
                StepParameter {
                    key: "k1".to_string(),
                    label: "Key 1".to_string(),
                    description: "".to_string(),
                    param_type: "number".to_string(),
                    value: serde_json::json!(42),
                    default: serde_json::json!(0),
                    options: None,
                    min: None,
                    max: None,
                    step: None,
                    unit: None,
                    source: Default::default(),
                    ignored: false,
                },
            ]),
        };

        let json = serde_json::to_string(&result).expect("Serialization failed");
        let val: serde_json::Value = serde_json::from_str(&json).expect("Deserialization failed");

        assert_eq!(val["step_id"], "step-123");
        assert_eq!(val["script"], "import pandas as pd");
        assert_eq!(val["provider_used"], "claude");
        assert_eq!(val["parameters"][0]["key"], "k1");
        assert_eq!(val["parameters"][0]["value"], 42);
    }
}
