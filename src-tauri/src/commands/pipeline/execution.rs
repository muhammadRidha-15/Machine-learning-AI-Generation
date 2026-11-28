// filepath: src/commands/pipeline/execution.rs

use tauri::{AppHandle, Emitter, State};
use crate::state::AppState;
use crate::ai::dataset_access::{profile_json_for_prompt, DatasetAccessMode};
use crate::models::{DatasetProfile, StepParameter, StepResult};
use crate::ai::parser::parse_code_response;
use crate::ai::prompt_engine::{render_prompt, render_step_prompt_with_memory, generate_compact_candidate_spec, read_algorithm_guide};
use crate::ai::memory_retriever::{format_memories_for_prompt, retrieve_relevant_memories};
use crate::ai::router::{FailedProviderCalls, TaskType};
use crate::models::pipeline::StepProvenance;

mod generation;
mod parameter_review;
mod rerun;
#[cfg(test)]
mod generation_tests;

/// Helper to extract numeric evaluation metrics from stdout when scripts print evaluation metrics.
fn extract_metrics_from_stdout(stdout: &str) -> Option<serde_json::Value> {
    use regex::Regex;
    let mut map = serde_json::Map::new();

    // Accuracy
    if let Ok(re) = Regex::new(r"(?i)\bAccuracy\s*:\s*([\d\.]+)") {
        if let Some(caps) = re.captures(stdout) {
            if let Ok(val) = caps[1].parse::<f64>() {
                map.insert("accuracy".to_string(), serde_json::json!((val * 10000.0).round() / 10000.0));
            }
        }
    }

    // Precision
    if let Ok(re) = Regex::new(r"(?i)\bPrecision(?:\s*\([^\)]*\))?\s*:\s*([\d\.]+)") {
        if let Some(caps) = re.captures(stdout) {
            if let Ok(val) = caps[1].parse::<f64>() {
                map.insert("precision".to_string(), serde_json::json!((val * 10000.0).round() / 10000.0));
            }
        }
    }

    // Recall
    if let Ok(re) = Regex::new(r"(?i)\bRecall(?:\s*\([^\)]*\))?\s*:\s*([\d\.]+)") {
        if let Some(caps) = re.captures(stdout) {
            if let Ok(val) = caps[1].parse::<f64>() {
                map.insert("recall".to_string(), serde_json::json!((val * 10000.0).round() / 10000.0));
            }
        }
    }

    // F1-Score / F1
    if let Ok(re) = Regex::new(r"(?i)\bF1(?:-Score)?(?:\s*\([^\)]*\))?\s*:\s*([\d\.]+)") {
        if let Some(caps) = re.captures(stdout) {
            if let Ok(val) = caps[1].parse::<f64>() {
                map.insert("f1".to_string(), serde_json::json!((val * 10000.0).round() / 10000.0));
            }
        }
    }

    // R2-Score / R2
    if let Ok(re) = Regex::new(r"(?i)\bR2(?:-Score)?(?:\s*\([^\)]*\))?\s*:\s*([\d\.]+)") {
        if let Some(caps) = re.captures(stdout) {
            if let Ok(val) = caps[1].parse::<f64>() {
                map.insert("r2".to_string(), serde_json::json!((val * 10000.0).round() / 10000.0));
            }
        }
    }

    // MAE
    if let Ok(re) = Regex::new(r"(?i)\bMAE\s*:\s*([\d\.]+)") {
        if let Some(caps) = re.captures(stdout) {
            if let Ok(val) = caps[1].parse::<f64>() {
                map.insert("mae".to_string(), serde_json::json!((val * 10000.0).round() / 10000.0));
            }
        }
    }

    // RMSE
    if let Ok(re) = Regex::new(r"(?i)\bRMSE\s*:\s*([\d\.]+)") {
        if let Some(caps) = re.captures(stdout) {
            if let Ok(val) = caps[1].parse::<f64>() {
                map.insert("rmse".to_string(), serde_json::json!((val * 10000.0).round() / 10000.0));
            }
        }
    }

    // ROC AUC
    if let Ok(re) = Regex::new(r"(?i)\bROC[_\s]*AUC[^\:\n]*:\s*([\d\.]+)") {
        if let Some(caps) = re.captures(stdout) {
            if let Ok(val) = caps[1].parse::<f64>() {
                map.insert("roc_auc".to_string(), serde_json::json!((val * 10000.0).round() / 10000.0));
            }
        }
    }

    // Best Algorithm from CV comparison
    if let Ok(re) = Regex::new(r"(?i)Best\s+Algorithm\s*:\s*([^\n\r,]+)") {
        if let Some(caps) = re.captures(stdout) {
            let algo = caps[1].trim().to_string();
            map.insert("best_algorithm".to_string(), serde_json::json!(algo));
            map.insert("algorithm".to_string(), serde_json::json!(algo));
        }
    }

    // CV Best Score
    if let Ok(re) = Regex::new(r"(?i)CV\s+score\s*[:=]?\s*([\d\.]+)") {
        if let Some(caps) = re.captures(stdout) {
            if let Ok(val) = caps[1].parse::<f64>() {
                map.insert("cv_best_score".to_string(), serde_json::json!((val * 10000.0).round() / 10000.0));
            }
        }
    }

    if map.is_empty() {
        None
    } else {
        Some(serde_json::Value::Object(map))
    }
}

fn build_run_step_user_prompt(
    mode: DatasetAccessMode,
    profile: &DatasetProfile,
    step_type: &str,
    target_column: &str,
    step_history: &str,
    candidate_spec: &str,
) -> Result<String, String> {
    render_prompt(
        "pipeline/run-step.user.md",
        &[
            ("profile_json", profile_json_for_prompt(mode, profile)),
            ("step_type", step_type.to_string()),
            ("technique", step_type.to_string()),
            ("target_column", target_column.to_string()),
            ("step_history", step_history.to_string()),
            ("candidate_spec", candidate_spec.to_string()),
        ],
    )
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum ScriptOrigin { Template, Ai, System, User }

struct PreparedStep {
    script: String,
    explanation: Option<String>,
    provider_used: String,
    origin: ScriptOrigin,
    parameters: Option<Vec<StepParameter>>,
}

async fn prepare_step_code(
    track_usage: impl FnOnce(u64, u64),
    state: &AppState,
    step_id: &str,
    step_type: &str,
    profile: &DatasetProfile,
) -> Result<PreparedStep, String> {
    let persisted = {
        let db = state.db()?;
        let script = db.get_step_script(step_id).map_err(|error| error.to_string())?;
        let origin = db.step_generation_origin(step_id).map_err(|error| error.to_string())?;
        (script, origin)
    };
    let (script, crate::models::pipeline::StoredStepOrigin { mode, template, fallback }) = persisted;
    if let Some(script) = script.filter(|script| !script.trim().is_empty()) {
        let (origin, provider) = match mode.as_deref() {
            Some("template") => (ScriptOrigin::Template, "template"),
            Some("ai") => (ScriptOrigin::Ai, "ai"),
            None if step_type == "load_data" => (ScriptOrigin::System, "system"),
            _ => (ScriptOrigin::User, "user"),
        };
        if origin == ScriptOrigin::Template && validate_generated_script(state, &script).await.is_err() {
            return generate_step_code(track_usage, state, step_id, step_type, profile, Some(StepProvenance {
                mode: Some("ai"), template, fallback: Some("validation_failed"), ..Default::default()
            })).await;
        }
        if origin == ScriptOrigin::Ai {
            validate_generated_script(state, &script).await?;
        }
        return Ok(PreparedStep { script, explanation: None, provider_used: provider.into(), origin, parameters: None });
    }

    let rejected = (mode.as_deref() == Some("ai") && fallback.as_deref() == Some("validation_failed"))
        .then_some(StepProvenance { mode: Some("ai"), template, fallback: Some("validation_failed"), ..Default::default() });
    generate_step_code(track_usage, state, step_id, step_type, profile, rejected).await
}

async fn generate_step_code(
    track_usage: impl FnOnce(u64, u64),
    state: &AppState,
    step_id: &str,
    step_type: &str,
    profile: &DatasetProfile,
    rejected: Option<StepProvenance>,
) -> Result<PreparedStep, String> {
    let mut provenance = if let Some(rejected) = rejected {
        // Invalidate the rejected version even if AI prompt preparation fails.
        state.db()?.save_generated_step(step_id, None, &rejected).map_err(|error| error.to_string())?;
        rejected
    } else {
        let objective = state.session.get_objective_spec()?;
        let problem_type = objective.as_ref().map(|spec| spec.problem_type.as_str())
            .or(profile.problem_type.as_deref());
        let (template, mut provenance) = generation::try_template(state, step_id, step_type, problem_type).await?;
        if let Some(script) = template {
            state.db()?.save_generated_step(step_id, Some(&script), &provenance).map_err(|error| error.to_string())?;
            return Ok(PreparedStep { script, explanation: None, provider_used: "template".into(), origin: ScriptOrigin::Template, parameters: None });
        }
        // Local loader needs the filesystem path. Never send it for AI generation.
        if step_type == "load_data" {
            let script = state.session.build_load_data_script()?;
            provenance.mode = None;
            state.db()?.save_generated_step(step_id, Some(&script), &provenance).map_err(|error| error.to_string())?;
            return Ok(PreparedStep { script, explanation: Some("Memuat dataset ke memory kernel.".into()), provider_used: "system".into(), origin: ScriptOrigin::System, parameters: None });
        }
        provenance
    };
    let dataset_access_mode = state.session.require_dataset_access_mode()?;

    let target_col_name = state.session.get_target_column()
        .ok()
        .flatten()
        .or_else(|| profile.target_candidates.first().cloned())
        .unwrap_or_else(|| profile.columns.last().cloned().unwrap_or_default());

    let step_history_text = {
        let db = state.db()?;
        if let Some(session) = state.session.get_current_session()? {
            if let Ok(order) = db.get_step_order(step_id) {
                if let Ok(history) = db.get_executed_steps_history(&session.id, order) {
                    history.iter().enumerate().map(|(i, (name, stype, _status, script))| {
                        let script_text = script.as_ref().map(|s| s.trim()).filter(|s| !s.is_empty()).unwrap_or("# (no script generated)");
                        format!("# STEP {}: {} ({})\n{}", i + 1, name, stype, script_text)
                    }).collect::<Vec<_>>().join("\n\n")
                } else {
                    "Belum ada step sebelumnya.".to_string()
                }
            } else {
                "Belum ada step sebelumnya.".to_string()
            }
        } else {
            "Belum ada step sebelumnya.".to_string()
        }
    };

    let memory_text = if let Ok(db) = state.db() {
        let problem_type = profile.problem_type.as_deref().unwrap_or("classification");
        let memories = retrieve_relevant_memories(
            &db, problem_type, Some(step_type), Some(profile), &[]
        );
        format_memories_for_prompt(&memories)
    } else {
        String::new()
    };

    // Context spesifik algoritma: Compact Spec untuk multi-model comparison, single MD untuk training/tuning
    let (algorithm_context, candidate_spec_for_user) = if step_type == "model_comparison" {
        let candidates = {
            let db = state.db()?;
            db.get_step_parameters(step_id).ok().and_then(|params| {
                params.into_iter().find(|p| p.key == "candidates").and_then(|p| {
                    if let serde_json::Value::Array(arr) = p.value {
                        let c: Vec<String> = arr.into_iter().filter_map(|v| v.as_str().map(String::from)).collect();
                        if !c.is_empty() { Some(c) } else { None }
                    } else if let serde_json::Value::String(s) = p.value {
                        let c: Vec<String> = s.split(',').map(|x| x.trim().to_string()).filter(|x| !x.is_empty()).collect();
                        if !c.is_empty() { Some(c) } else { None }
                    } else {
                        None
                    }
                })
            })
        };

        let candidates = candidates.unwrap_or_else(|| {
            if profile.problem_type.as_deref() == Some("regression") {
                vec![
                    "Random Forest Regressor".to_string(),
                    "Ridge Regression".to_string(),
                    "Gradient Boosting Regressor".to_string(),
                ]
            } else {
                vec![
                    "Random Forest Classifier".to_string(),
                    "Logistic Regression".to_string(),
                    "Gradient Boosting Classifier".to_string(),
                ]
            }
        });

        let compact_spec = generate_compact_candidate_spec(&candidates, profile.problem_type.as_deref());
        (compact_spec.clone(), compact_spec)
    } else if step_type == "training" {
        let algo_name = {
            let db = state.db()?;
            if let Some(session) = state.session.get_current_session()? {
                db.get_session_info(&session.id).ok().flatten().and_then(|(_, _, algo)| algo)
            } else {
                None
            }
        }.unwrap_or_else(|| "Random Forest".to_string());

        let guide = read_algorithm_guide(&algo_name, profile.problem_type.as_deref());
        (guide, String::new())
    } else {
        (String::new(), String::new())
    };

    let system_prompt = render_step_prompt_with_memory(
        "pipeline/run-step.system.md",
        step_type,
        &[("algorithm_context", algorithm_context)],
        &memory_text,
    )?;
    let user_prompt = build_run_step_user_prompt(
        dataset_access_mode,
        profile,
        step_type,
        &target_col_name,
        &step_history_text,
        &candidate_spec_for_user,
    )?;

    let router = {
        let r = state.ai_router()?;
        r.clone()
    };

    let ai_response = match router.route(TaskType::CodeGeneration, &user_prompt, &system_prompt).await {
        Ok(res) => {
            track_usage(res.prompt_tokens, res.completion_tokens);
            res
        },
        Err(error) => {
            provenance.usage.calls = error.downcast_ref::<FailedProviderCalls>().map_or(0, |calls| calls.0);
            state.db()?.save_generated_step(step_id, None, &provenance).map_err(|error| error.to_string())?;
            return Err(format!("AI error: {error:#}"));
        }
    };

    provenance.usage = ai_response.usage;
    let parsed = parse_code_response(&ai_response.content);
    let code = parsed.code;
    let exp = parsed.explanation.or_else(|| Some("Kode ditransformasikan sesuai kebutuhan step ini.".to_string()));
    let validated = validate_generated_script(state, &code).await.and_then(|()|
        run_parameter_candidates(step_type, parsed.parameters, parsed.parameter_error)
    );
    state.db()?.save_generated_step(step_id, validated.as_ref().ok().map(|_| code.as_str()), &provenance).map_err(|error| error.to_string())?;
    Ok(PreparedStep { script: code, explanation: exp, provider_used: ai_response.provider, origin: ScriptOrigin::Ai, parameters: validated? })
}

async fn validate_generated_script(state: &AppState, code: &str) -> Result<(), String> {
    if code.trim().is_empty() { return Err("Skrip AI kosong.".into()); }
    state.python_client.validate_script("", code).await
        .map(|_| ()).map_err(|_| "Validasi skrip AI gagal.".into())
}

fn run_parameter_candidates(
    step_type: &str,
    parameters: Option<Vec<StepParameter>>,
    parse_error: Option<String>,
) -> Result<Option<Vec<StepParameter>>, String> {
    use crate::models::step_parameters::{parameter_policy, validate_parameters, ParameterPolicy};
    if parameter_policy(step_type) == ParameterPolicy::None {
        return Ok(None);
    }
    if let Some(error) = parse_error {
        return Err(error);
    }
    let candidates = parameters.filter(|items| !items.is_empty());
    if let Some(parameters) = &candidates {
        validate_parameters(parameters)?;
    }
    Ok(candidates)
}

async fn execute_step_script(
    state: &AppState,
    step_type: &str,
    script: &str,
    csv_path: &str,
    context: &crate::sidecar::client::SidecarContext,
) -> Result<serde_json::Value, String> {
    let session_id_opt = state.session.get_python_session_id()?;

    if let Some(ref sid) = session_id_opt {
        if step_type != "load_data" {
            let needs_load = if let Some(session) = state.session.get_current_session()? {
                let db = state.db()?;
                db.get_step_status_by_type(&session.id, "load_data")
                    .ok()
                    .flatten()
                    .map(|st| st != "success")
                    .unwrap_or(false)
            } else {
                false
            };

            if needs_load {
                let load_info = if let Some(session) = state.session.get_current_session()? {
                    let db = state.db()?;
                    db.get_session_steps(&session.id)
                        .ok()
                        .and_then(|steps| steps.into_iter().find(|s| s.step_type == "load_data").map(|s| (s.id, s.generated_script)))
                } else {
                    None
                };

                let (load_id, load_code) = match load_info {
                    Some((id, Some(code))) if !code.trim().is_empty() => {
                        let template = state.db()?.step_render_mode(&id).map_err(|error| error.to_string())?.as_deref() == Some("template");
                        let code = if template {
                            if validate_generated_script(state, &code).await.is_ok() {
                                code
                            } else {
                                // Bootstrap remains local; never run the rejected script.
                                state.session.build_load_data_script()?
                            }
                        } else {
                            crate::ai::parser::sanitize_generated_code(&code)
                        };
                        (Some(id), code)
                    },
                    Some((id, _)) => (Some(id), state.session.build_load_data_script().unwrap_or_default()),
                    None => (None, String::new()),
                };

                if !load_code.is_empty() {
                    let load_context = crate::sidecar::client::SidecarContext {
                        request_id: context.request_id,
                        execution_id: uuid::Uuid::new_v4(),
                    };
                    if let Err(load_err) = state.python_client.execute_in_session(sid, &load_code, Some(&load_context)).await {
                        eprintln!("[execution] Warning: Failed to execute load_data step: {}", load_err);
                    }
                    if let Some(lid) = load_id {
                        let db = state.db()?;
                        if let Err(db_err) = db.update_step_status(&lid, "success") {
                            eprintln!("[execution] Warning: Failed to update load_data step status: {}", db_err);
                        }
                    }
                }
            }
        }

        state.python_client.execute_in_session(sid, script, Some(context)).await.map_err(|e| e.to_string())
    } else {
        state.python_client.execute_step(script, csv_path, step_type, Some(context)).await.map_err(|e| e.to_string())
    }
}

fn step_execution_succeeded(result: &serde_json::Value) -> bool {
    result["success"].as_bool().unwrap_or_else(|| result["status"].as_str() == Some("success"))
}

async fn reconcile_executed_parameters(
    state: &AppState, step_id: &str, script: &str, success: bool, exec_raw: &serde_json::Value,
    pending: Option<parameter_review::PendingParameters>,
) -> Result<Option<Vec<StepParameter>>, String> {
    let Some(pending) = pending.filter(|_| success) else { return Ok(None); };
    Ok(match pending.verified(state, step_id, script).await {
        Some(parameters) => match { let db = state.db()?; db.save_parameters_for_executed_script(step_id, script, &parameters) } {
            Ok(saved) => saved,
            Err(error) => {
                // The sidecar already ran; do not leave the workspace marked as running.
                if let Err(update_error) = state.db()?.update_step_status(step_id, "failed") {
                    eprintln!("[execution] Failed to update step status: {update_error}");
                }
                state.session.update_after_step(
                    exec_raw.get("new_profile").and_then(|profile| serde_json::from_value(profile.clone()).ok()),
                    exec_raw["output_csv_path"].as_str().map(str::to_owned),
                )?;
                return Err(format!("Skrip berhasil, tetapi gagal menyimpan parameter: {error}"));
            }
        },
        None => None,
    })
}

fn process_execution_metrics(
    state: &AppState,
    exec_raw: &mut serde_json::Value,
    step_type: &str,
    success: bool,
) {
    if exec_raw.get("metrics").is_none() || exec_raw["metrics"].is_null() {
        if let Some(stdout_str) = exec_raw["stdout"].as_str() {
            if let Some(parsed_metrics) = extract_metrics_from_stdout(stdout_str) {
                if let Some(obj) = exec_raw.as_object_mut() {
                    obj.insert("metrics".to_string(), parsed_metrics);
                }
            }
        }
    }

    if step_type == "training" || step_type == "evaluation" {
        if let Err(sess_err) = state.session.set_last_training_result(exec_raw.clone()) {
            eprintln!("[execution] Warning: Failed to cache last training result in session: {}", sess_err);
        }
    }

    if (step_type == "training" || step_type == "evaluation") && success {
        if let Some(metrics) = exec_raw.get("metrics") {
            let score = metrics.get("accuracy")
                .or_else(|| metrics.get("r2"))
                .or_else(|| metrics.get("f1"))
                .or_else(|| metrics.get("val_accuracy"))
                .or_else(|| metrics.get("roc_auc"))
                .and_then(|v| v.as_f64());

            if let Some(acc) = score {
                if let Ok(Some(session)) = state.session.get_current_session() {
                    if let Ok(db) = state.db() {
                        if let Err(db_err) = db.update_session_accuracy(&session.id, acc) {
                            eprintln!("[execution] Warning: Failed to update session accuracy: {}", db_err);
                        }
                    }
                }
            }
        }
    }
}

fn map_sidecar_execution_result(
    exec_raw: &serde_json::Value,
    success: bool,
    generated_script: String,
    provider_used: String,
    origin: ScriptOrigin,
    explanation: Option<String>,
    parameters: Option<Vec<StepParameter>>,
) -> StepResult {
    let stdout = exec_raw["stdout"].as_str().unwrap_or("").to_string();
    let mut stderr = exec_raw["stderr"].as_str().unwrap_or("").to_string();
    if stderr.trim().is_empty() && !success {
        stderr = exec_raw["detail"]
            .as_str()
            .or_else(|| exec_raw["message"].as_str())
            .or_else(|| exec_raw["error"].as_str())
            .map(str::to_owned)
            .unwrap_or_else(|| format!("Eksekusi step gagal tanpa pesan error spesifik: {exec_raw}"));
    }

    let new_profile = success.then(|| {
        exec_raw["new_profile"]
            .as_object()
            .and_then(|_| serde_json::from_value(exec_raw["new_profile"].clone()).ok())
    }).flatten();

    StepResult {
        success,
        stdout,
        stderr,
        output_csv_path: exec_raw["output_csv_path"].as_str().map(str::to_owned),
        new_profile,
        execution_time_ms: exec_raw["execution_time_ms"]
            .as_i64()
            .or_else(|| exec_raw["duration_ms"].as_i64())
            .unwrap_or(0),
        generated_script,
        provider_used,
        allow_automatic_repair: origin != ScriptOrigin::Template,
        downstream_invalidated: false,
        explanation,
        parameters,
        metrics: exec_raw.get("metrics").cloned(),
        plots: exec_raw.get("plots").cloned(),
        execution_output: exec_raw.get("execution_output").cloned(),
        rollback: exec_raw.get("rollback").cloned(),
        error_code: exec_raw.get("error_code").and_then(serde_json::Value::as_str).map(str::to_owned),
        recovery_action: exec_raw.get("recovery_action").and_then(serde_json::Value::as_str).map(str::to_owned),
        model_comparison: exec_raw.get("model_comparison").cloned(),
    }
}

async fn record_step_outcomes_and_memory(
    app: &AppHandle,
    state: &AppState,
    step_id: &str,
    step_type: &str,
    script: &str,
    explanation: Option<&str>,
    stderr: &str,
    success: bool,
    local_only: bool,
) {
    if let Ok(db) = state.db() {
        let status = if success { "success" } else { "failed" };
        if let Err(db_err) = db.update_step_status(step_id, status) {
            eprintln!("[execution] Warning: Failed to update step final status: {}", db_err);
        }
    }

    if local_only && (!success || step_type == "evaluation") {
        // Template runs and saved-script reruns must not call legacy AI diagnosis or promotion.
        return;
    }
    if !success {
        let current_session_id = state.session.get_current_session().ok().flatten().map(|s| s.id);
        if let Err(diag_err) = crate::ai::self_learning::diagnose_execution_failure(
            app,
            state,
            step_type,
            script,
            stderr,
            current_session_id.as_deref(),
        ).await {
            eprintln!("[execution] Warning: Failure diagnosis error: {}", diag_err);
        }
    } else {
        let excluded = matches!(
            step_type,
            "load_data" | "training" | "evaluation"
        );

        if !excluded && !script.trim().is_empty() {
            if let Ok(Some(current_session)) = state.session.get_current_session() {
                if let Ok(db) = state.db() {
                    if let Err(db_err) = db.update_step_decision(step_id, "approved") {
                        eprintln!("[execution] Warning: Failed to update step decision to approved: {}", db_err);
                    }
                    let session_steps = db.get_session_steps(&current_session.id).ok();
                    let current_step = session_steps.as_ref()
                        .and_then(|steps| steps.into_iter().find(|s| s.id == step_id));

                    let is_library_step = current_step
                        .and_then(|s| s.memory_used.as_deref()) == Some("library");

                    if is_library_step {
                        if let Err(db_err) = db.increment_library_step_usage(step_type, script) {
                            eprintln!("[execution] Warning: Failed to increment library step usage: {}", db_err);
                        }
                    } else {
                        let step_name = current_step
                            .map(|s| s.step_name.clone())
                            .unwrap_or_else(|| step_type.to_string());

                        let is_user_created = step_type == "custom" || step_type == "custom_transformation";
                        let input = crate::models::SaveCustomStepInput {
                            step_type: step_type.to_string(),
                            step_name,
                            python_script: script.to_string(),
                            trigger_condition: explanation.map(|s| s.to_string()).unwrap_or_else(|| "Auto-saved on successful execution".into()),
                            dataset_pattern: None,
                            score_improvement: 0.01,
                            session_id: current_session.id,
                            is_user_created,
                            is_library_validated: false,
                            validation_reasoning: None,
                        };
                        if let Err(db_err) = db.upsert_procedural_memory(&input) {
                            eprintln!("[execution] Warning: Failed to upsert procedural memory: {}", db_err);
                        }
                    }
                }
            }
        }

        if step_type == "evaluation" {
            if let Ok(Some(current_session)) = state.session.get_current_session() {
                let app_handle = app.clone();
                let state_handle = state.clone();
                let sess_id = current_session.id;

                tauri::async_runtime::spawn(async move {
                    if let Err(val_err) = crate::ai::self_learning::validate_custom_steps_after_evaluation(
                        &app_handle,
                        &state_handle,
                        &sess_id,
                    ).await {
                        eprintln!("[execution] Warning: Custom step validation error: {}", val_err);
                    }
                });
            }
        }
    }
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct StepDiagnosticsContext {
    request_id: String,
}

#[tauri::command]
pub async fn cmd_run_step(
    step_id: String,
    step_type: String,
    app: AppHandle,
    state: State<'_, AppState>,
    diagnostics_context: Option<StepDiagnosticsContext>,
) -> Result<StepResult, String> {
    let _operation = state.workspace_operation()?;
    let session = state.session.get_current_session()?.ok_or("Tidak ada sesi aktif.")?;
    let steps = state.db()?.get_project_steps(&session.id).map_err(|e| e.to_string())?;
    let step = steps.iter().find(|step| step.id == step_id).ok_or("Step tidak ditemukan dalam sesi aktif.")?;
    if step.step_type != step_type { return Err("Tipe step tidak sesuai dengan pipeline aktif.".into()); }
    let restore_input = matches!(step.status.as_str(), "success" | "failed")
        && step.generated_script.as_deref().is_some_and(|script| !script.trim().is_empty());
    if matches!(step_type.as_str(), "training" | "model_training" | "model_comparison") {
        state.db()?.mark_training_started(&session.id)?;
    }
    let request_id = match diagnostics_context {
        Some(context) => uuid::Uuid::parse_str(&context.request_id)
            .ok()
            .filter(|id| id.get_version_num() == 4 && id.hyphenated().to_string() == context.request_id)
            .ok_or_else(|| "invalid_diagnostics_context".to_string())?,
        None => uuid::Uuid::new_v4(),
    };
    let context = crate::sidecar::client::SidecarContext {
        request_id,
        execution_id: uuid::Uuid::new_v4(),
    };
    {
        let db = state.db()?;
        db.update_step_status(&step_id, "running")
            .map_err(|e| format!("Gagal update step status running: {}", e))?;
    }

    let profile = state.session.ensure_secondary_profiles(&state.python_client).await?;
    let csv_path = state.session.require_csv_path()?;

    let track_usage = |input, output| { state.session.track_usage_and_emit(&app, input, output); };
    let prepared = if restore_input {
        let origin = match state.db()?.step_render_mode(&step_id).map_err(|error| error.to_string())?.as_deref() {
            Some("template") => ScriptOrigin::Template,
            Some("ai") => ScriptOrigin::Ai,
            _ if step_type == "load_data" => ScriptOrigin::System,
            _ => ScriptOrigin::User,
        };
        let provider_used = match origin {
            ScriptOrigin::Template => "template",
            ScriptOrigin::Ai => "ai",
            ScriptOrigin::System => "system",
            ScriptOrigin::User => "user",
        };
        Ok(PreparedStep { script: step.generated_script.clone().unwrap_or_default(), explanation: None, provider_used: provider_used.into(), origin, parameters: None })
    } else {
        prepare_step_code(track_usage, &state, &step_id, &step_type, &profile).await
    };
    let PreparedStep { script, explanation, provider_used, origin, parameters: step_params } =
        match prepared {
            Ok(prepared) => prepared,
            Err(error) => {
                if let Err(db_error) = state.db()?.update_step_status(&step_id, "failed") {
                    eprintln!("[execution] Warning: Failed to update step status to failed: {db_error}");
                }
                return Err(error);
            }
        };

    let has_cached_review = restore_input && state.db()?.completed_parameter_review(&step_id, &script)
        .ok().flatten().is_some();
    let step_params = if !restore_input || has_cached_review {
        parameter_review::review(track_usage, &state, &step_id, &step_type, &script, step_params).await
    } else {
        None
    };

    app.emit("step:script_ready", &serde_json::json!({
        "step_id": step_id,
        "script": script,
    })).map_err(|e| e.to_string())?;

    let exec_res = if restore_input {
        rerun::execute(&state, &session.id, &steps, step.step_order, &script, &context).await
    } else {
        execute_step_script(&state, &step_type, &script, &csv_path, &context).await
    };
    let mut exec_raw = match exec_res {
        Ok(raw) => raw,
        Err(e) => {
            crate::diagnostics::record_failure(crate::diagnostics::models::Operation::StepExecution, crate::diagnostics::models::Stage::Transport, Some(context.request_id), Some(context.execution_id));
            let terminal_event = crate::diagnostics::models::DiagnosticsUiEvent {
                schema_version: 1,
                event_id: uuid::Uuid::new_v4().to_string(),
                request_id: context.request_id.to_string(),
                execution_id: Some(context.execution_id.to_string()),
                origin_window_id: "main".to_string(),
                operation: crate::diagnostics::models::Operation::StepExecution,
                phase: crate::diagnostics::models::UiPhase::Terminal,
                outcome: crate::diagnostics::models::Outcome::Failed,
                error_code: Some(crate::diagnostics::models::ErrorCode::Unknown),
                provider: None,
                incident_key: None,
                fallback_used: None,
                cause_category: Some(crate::diagnostics::models::CauseCategory::Unknown),
            };
            crate::diagnostics::ui_event::emit_diagnostics_ui(&app, &terminal_event);
            let db = state.db()?;
            if let Err(db_err) = db.update_step_status(&step_id, "failed") {
                eprintln!("[execution] Warning: Failed to update step status to failed: {}", db_err);
            }
            return Ok(StepResult {
                success: false,
                stdout: String::new(),
                stderr: format!("Eksekusi step/training gagal: {}", e),
                output_csv_path: None,
                new_profile: None,
                execution_time_ms: 0,
                generated_script: script,
                provider_used,
                allow_automatic_repair: !restore_input && origin != ScriptOrigin::Template,
                downstream_invalidated: false,
                explanation,
                parameters: None,
                metrics: None,
                plots: None,
                execution_output: None,
                rollback: None,
                error_code: None,
                recovery_action: None,
                model_comparison: None,
            });
        }
    };

    let success = step_execution_succeeded(&exec_raw);
    let step_params = reconcile_executed_parameters(&state, &step_id, &script, success, &exec_raw, step_params).await?;

    if !success {
        crate::diagnostics::record_failure(crate::diagnostics::models::Operation::StepExecution, crate::diagnostics::models::Stage::Execution, Some(context.request_id), Some(context.execution_id));
    }
    process_execution_metrics(&state, &mut exec_raw, &step_type, success);

    let mut result = map_sidecar_execution_result(
        &exec_raw,
        success,
        script,
        provider_used,
        origin,
        explanation,
        step_params,
    );
    result.downstream_invalidated = restore_input && success;
    if restore_input {
        result.allow_automatic_repair = false;
    }

    let terminal_event = crate::diagnostics::models::DiagnosticsUiEvent {
        schema_version: 1,
        event_id: uuid::Uuid::new_v4().to_string(),
        request_id: context.request_id.to_string(),
        execution_id: Some(context.execution_id.to_string()),
        origin_window_id: "main".to_string(),
        operation: crate::diagnostics::models::Operation::StepExecution,
        phase: crate::diagnostics::models::UiPhase::Terminal,
        outcome: if success {
            crate::diagnostics::models::Outcome::Success
        } else {
            crate::diagnostics::models::Outcome::Failed
        },
        error_code: if success {
            None
        } else if result.error_code.as_deref() == Some("EXECUTION_TIMEOUT") {
            Some(crate::diagnostics::models::ErrorCode::Timeout)
        } else {
            Some(crate::diagnostics::models::ErrorCode::Unknown)
        },
        provider: None,
        incident_key: None,
        fallback_used: None,
        cause_category: if success {
            None
        } else if result.error_code.as_deref() == Some("EXECUTION_TIMEOUT") {
            Some(crate::diagnostics::models::CauseCategory::Timeout)
        } else {
            Some(crate::diagnostics::models::CauseCategory::Unknown)
        },
    };
    crate::diagnostics::ui_event::emit_diagnostics_ui(&app, &terminal_event);

    record_step_outcomes_and_memory(
        &app,
        &state,
        &step_id,
        &step_type,
        &result.generated_script,
        result.explanation.as_deref(),
        &result.stderr,
        success,
        restore_input || origin == ScriptOrigin::Template,
    ).await;

    state.session.update_after_step(result.new_profile.clone(), result.output_csv_path.clone())?;

    Ok(result)
}

#[tauri::command]
pub async fn cmd_get_session_preview(
    limit: Option<usize>,
    offset: Option<usize>,
    df_name: Option<String>,
    file_path: Option<String>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let df_name_str = df_name.as_deref().unwrap_or("df");

    let csv_path_resolved: Option<String> = if let Some(ref path) = file_path {
        Some(path.clone())
    } else if df_name_str == "df" {
        state.session.get_csv_path().ok().flatten()
    } else {
        let sec_files = state.session.get_secondary_csvs().unwrap_or_default();
        if let Some(num_str) = df_name_str.strip_prefix("df") {
            if let Ok(idx) = num_str.parse::<usize>() {
                if idx >= 2 && idx - 2 < sec_files.len() {
                    Some(sec_files[idx - 2].clone())
                } else {
                    None
                }
            } else {
                sec_files.first().cloned()
            }
        } else {
            sec_files.first().cloned()
        }
    };

    // 1. Try active Python kernel session first if available
    if let Ok(Some(session_id)) = state.session.get_python_session_id() {
        if let Ok(res) = state.python_client.get_session_preview(&session_id, limit, offset, Some(df_name_str)).await {
            if res.get("data").and_then(|d| d.as_array()).map_or(false, |a| !a.is_empty()) {
                return Ok(res);
            }
        }
        if let Some(ref path) = csv_path_resolved {
            if let Ok(res) = state.python_client.get_session_preview(&session_id, limit, offset, Some(path.as_str())).await {
                if res.get("data").and_then(|d| d.as_array()).map_or(false, |a| !a.is_empty()) {
                    return Ok(res);
                }
            }
        }
    }

    // 2. Fallback: resolve CSV file path on disk and read preview directly
    if let Some(csv_path) = csv_path_resolved {
        state.python_client
            .preview_file(&csv_path, limit, offset)
            .await
            .map_err(|e| format!("Gagal membaca preview file: {}", e))
    } else {
        Err(format!("Dataset preview untuk '{}' belum tersedia", df_name_str))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn run_rejects_invalid_candidates_but_allows_missing_candidates() {
        let parsed = parse_code_response(r#"{"code":"pass","parameters":[{"key":"max_depth","label":"Depth","description":"","param_type":"number","value":"6","default":6}]}"#);
        let error = run_parameter_candidates("training", parsed.parameters.clone(), parsed.parameter_error.clone()).unwrap_err();
        assert!(error.contains("max_depth"));
        assert!(run_parameter_candidates("plot_residuals", parsed.parameters, parsed.parameter_error).unwrap().is_none());

        let malformed = parse_code_response(r#"{"code":"pass","parameters":[{"key":"max_depth"}]}"#);
        assert!(run_parameter_candidates("training", malformed.parameters, malformed.parameter_error).unwrap_err().contains("max_depth"));
        assert!(run_parameter_candidates("training", None, None).unwrap().is_none());
        assert!(run_parameter_candidates("training", Some(vec![]), None).unwrap().is_none());
    }

    #[test]
    fn metrics_alone_do_not_confirm_execution() {
        assert!(!step_execution_succeeded(&serde_json::json!({"metrics": {}})));
        assert!(!step_execution_succeeded(&serde_json::json!({"success": false, "metrics": {}})));
        assert!(step_execution_succeeded(&serde_json::json!({"success": true})));
    }
    use crate::ai::dataset_access::test_support::{profile_with_sample_sentinel, SAMPLE_SENTINEL};

    #[test]
    fn structure_only_run_step_prompt_omits_sample_rows() {
        let profile = profile_with_sample_sentinel();
        let structure = build_run_step_user_prompt(
            DatasetAccessMode::StructureOnly,
            &profile,
            "training",
            "target",
            "Belum ada step sebelumnya.",
            "",
        )
        .expect("structure prompt");
        let sample = build_run_step_user_prompt(
            DatasetAccessMode::SampleData,
            &profile,
            "training",
            "target",
            "Belum ada step sebelumnya.",
            "",
        )
        .expect("sample prompt");

        assert!(!structure.contains(SAMPLE_SENTINEL));
        assert!(sample.contains(SAMPLE_SENTINEL));
    }

    #[test]
    fn test_extract_metrics_from_stdout() {
        let stdout = "Accuracy: 0.9200\nPrecision (weighted): 0.9100\nRecall (weighted): 0.9200\nF1-Score (weighted): 0.9500\n";
        let metrics = extract_metrics_from_stdout(stdout).unwrap();
        assert_eq!(metrics["accuracy"], 0.92);
        assert_eq!(metrics["precision"], 0.91);
        assert_eq!(metrics["recall"], 0.92);
        assert_eq!(metrics["f1"], 0.95);
    }

    #[test]
    fn maps_structured_jupyter_failure_for_stepcard_recovery() {
        let raw = serde_json::json!({
            "success": false,
            "stderr": "Step exceeded its execution limit.",
            "execution_time_ms": 90000,
            "execution_output": {"diagnostics": {"states": ["busy", "idle"]}},
            "rollback": {"df_restored": true, "artifacts_restored": true},
            "error_code": "EXECUTION_TIMEOUT",
            "recovery_action": "retry"
        });

        let result = map_sidecar_execution_result(
            &raw,
            false,
            "df['x'] = 1".to_string(),
            "system".to_string(),
            ScriptOrigin::System,
            None,
            None,
        );

        assert!(!result.success);
        assert_eq!(result.error_code.as_deref(), Some("EXECUTION_TIMEOUT"));
        assert_eq!(result.recovery_action.as_deref(), Some("retry"));
        assert_eq!(result.rollback, Some(serde_json::json!({"df_restored": true, "artifacts_restored": true})));
        assert_eq!(result.execution_output, Some(serde_json::json!({"diagnostics": {"states": ["busy", "idle"]}})));
    }
}

#[tauri::command]
pub async fn cmd_reset_session_kernel(
    state: State<'_, AppState>,
) -> Result<(), String> {
    let _operation = state.workspace_operation()?;
    if let Ok(Some(sid)) = state.session.get_python_session_id() {
        state
            .python_client
            .reset_session_kernel(&sid)
            .await
            .map_err(|error| format!("Gagal reset kernel session: {error}"))?;
    }
    Ok(())
}
