// filepath: src/commands/pipeline/execution.rs

use tauri::{AppHandle, Emitter, State};
use crate::state::AppState;
use crate::models::{DatasetProfile, StepResult};
use crate::ai::parser::parse_code_response;
use crate::ai::prompt_engine::{render_prompt, render_step_prompt_with_memory};
use crate::ai::memory_retriever::{format_memories_for_prompt, retrieve_relevant_memories};
use crate::ai::router::TaskType;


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

    if map.is_empty() {
        None
    } else {
        Some(serde_json::Value::Object(map))
    }
}

#[tauri::command]
pub async fn cmd_run_step(
    step_id: String,
    step_type: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<StepResult, String> {
    {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        db.update_step_status(&step_id, "running")
            .map_err(|e| format!("Gagal update step status running: {}", e))?;
    }

    let mut profile = state.session.require_dataset_profile()?;

    let sec_files = state.session.get_secondary_csvs().unwrap_or_default();
    if !sec_files.is_empty() {
        let mut sec_map: serde_json::Map<String, serde_json::Value> = match profile.secondary_profiles {
            Some(serde_json::Value::Object(map)) => map,
            _ => serde_json::Map::new(),
        };

        for (idx, sec_path) in sec_files.iter().enumerate() {
            let var_name = format!("df{}", idx + 2);
            if !sec_map.contains_key(&var_name) {
                if let Ok(raw_prof) = state.python_client.profile_dataset(sec_path).await {
                    sec_map.insert(var_name, raw_prof);
                }
            }
        }
        profile.secondary_profiles = Some(serde_json::Value::Object(sec_map));
        let _ = state.session.set_dataset_profile(Some(profile.clone()));
    }

    let csv_path = state.session.require_csv_path()?;

    let db_script = {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        db.get_step_script(&step_id).ok().flatten()
    };

    let (script, explanation, provider_used, step_params) = if db_script.as_ref().map(|s| !s.trim().is_empty()).unwrap_or(false) {
        let clean_script = crate::ai::parser::sanitize_generated_code(&db_script.unwrap());
        (clean_script, Some("Eksekusi script pilihan user.".to_string()), "user".to_string(), None)
    } else if step_type == "load_data" {
        let sec_files = state.session.get_secondary_csvs().unwrap_or_default();
        let clean_primary = csv_path.replace('\\', "/");
        let mut load_script = format!(
            "import pandas as pd\n\ndf = pd.read_csv(r\"{}\")\nprint(f\"Dataset utama (df) berhasil di-load: {{df.shape[0]}} baris, {{df.shape[1]}} kolom\")",
            clean_primary
        );
        for (idx, sec_path) in sec_files.iter().enumerate() {
            let var_name = format!("df{}", idx + 2);
            let clean_sec = sec_path.replace('\\', "/");
            load_script.push_str(&format!(
                "\n\n# Load {}\n{} = pd.read_csv(r\"{}\")\nprint(f\"Dataset sekunder ({}) berhasil di-load: {{{}.shape[0]}} baris, {{{}.shape[1]}} kolom\")",
                var_name, var_name, clean_sec, var_name, var_name, var_name
            ));
        }
        (load_script, Some("Memuat dataset ke memory kernel.".to_string()), "system".to_string(), None)
    } else {
        let profile_json = serde_json::to_string_pretty(&profile)
            .unwrap_or_default();

        let target_col_name = state.session.get_target_column()
            .ok()
            .flatten()
            .or_else(|| profile.target_candidates.first().cloned())
            .unwrap_or_else(|| profile.columns.last().cloned().unwrap_or_default());

        let step_history_text = {
            let db = state.db.lock().map_err(|e| e.to_string())?;
            if let Some(session) = state.session.get_current_session()? {
                if let Ok(order) = db.get_step_order(&step_id) {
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

        // Phase 5: Retrieval memori relevan sebelum penulisan kode step
        let memory_text = if let Ok(db) = state.db.lock() {
            let problem_type = profile.problem_type.as_deref().unwrap_or("classification");
            let memories = retrieve_relevant_memories(
                &db, problem_type, Some(&step_type), Some(&profile), &[]
            );
            format_memories_for_prompt(&memories)
        } else {
            String::new()
        };

        let system_prompt = render_step_prompt_with_memory("pipeline/run-step.system.md", &step_type, &[], &memory_text)?;
        let user_prompt = render_prompt(
            "pipeline/run-step.user.md",
            &[
                ("profile_json", profile_json),
                ("step_type", step_type.clone()),
                ("technique", step_type.clone()),
                ("target_column", target_col_name),
                ("step_history", step_history_text),
            ],
        )?;

        let router = state.ai_router.lock().map_err(|e| e.to_string())?.clone();

        let ai_response = match router.route(TaskType::CodeGeneration, &user_prompt, &system_prompt).await {
            Ok(res) => {
                state.session.track_usage_and_emit(&app, res.prompt_tokens, res.completion_tokens);
                res
            },
            Err(e) => {
                let db = state.db.lock().map_err(|e| e.to_string())?;
                let _ = db.update_step_status(&step_id, "failed");
                return Err(format!("AI error: {}", e));
            }
        };

        let parsed = parse_code_response(&ai_response.content);
        let code = parsed.code;
        let exp = parsed.explanation.or_else(|| Some("Kode ditransformasikan sesuai kebutuhan step ini.".to_string()));
        let params = parsed.parameters;
        (code, exp, ai_response.provider, params)
    };

    {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        db.save_step_script(&step_id, &script)
            .map_err(|e| format!("Gagal simpan step script: {}", e))?;

        if let Some(ref params) = step_params {
            let _ = db.save_step_parameters(&step_id, params);
        }
    }

    app.emit("step:script_ready", &serde_json::json!({
        "step_id": step_id,
        "script": script,
        "parameters": step_params
    })).map_err(|e| e.to_string())?;

    let session_id_opt = state.session.get_python_session_id()?;

    let exec_res = if let Some(ref sid) = session_id_opt {
        if step_type != "load_data" {
            let needs_load = if let Some(session) = state.session.get_current_session()? {
                let db = state.db.lock().map_err(|e| e.to_string())?;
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
                    let db = state.db.lock().map_err(|e| e.to_string())?;
                    db.get_session_steps(&session.id)
                        .ok()
                        .and_then(|steps| steps.into_iter().find(|s| s.step_type == "load_data").map(|s| (s.id, s.generated_script)))
                } else {
                    None
                };

                let (load_id, load_code) = match load_info {
                    Some((id, Some(code))) if !code.trim().is_empty() => (Some(id), crate::ai::parser::sanitize_generated_code(&code)),
                    Some((id, _)) => {
                        let sec_files = state.session.get_secondary_csvs().unwrap_or_default();
                        let clean_primary = csv_path.replace('\\', "/");
                        let mut code = format!(
                            "import pandas as pd\n\ndf = pd.read_csv(r\"{}\")\nprint(f\"Dataset berhasil di-load: {{df.shape[0]}} baris, {{df.shape[1]}} kolom\")",
                            clean_primary
                        );
                        for (idx, sec_path) in sec_files.iter().enumerate() {
                            let var_name = format!("df{}", idx + 2);
                            let clean_sec = sec_path.replace('\\', "/");
                            code.push_str(&format!(
                                "\n{} = pd.read_csv(r\"{}\")\nprint(f\"Dataset sekunder ({}) berhasil di-load: {{{}.shape[0]}} baris, {{{}.shape[1]}} kolom\")",
                                var_name, clean_sec, var_name, var_name, var_name
                            ));
                        }
                        (Some(id), code)
                    }
                    None => (None, String::new()),
                };

                if !load_code.is_empty() {
                    let _ = state.python_client.execute_in_session(sid, &load_code).await;
                    if let Some(lid) = load_id {
                        let db = state.db.lock().map_err(|e| e.to_string())?;
                        let _ = db.update_step_status(&lid, "success");
                    }
                }
            }
        }

        state.python_client.execute_in_session(sid, &script).await.map_err(|e| e.to_string())
    } else {
        state.python_client.execute_step(&script, &csv_path, &step_type).await.map_err(|e| e.to_string())
    };

    let mut exec_raw = match exec_res {
        Ok(raw) => raw,
        Err(e) => {
            let db = state.db.lock().map_err(|e| e.to_string())?;
            let _ = db.update_step_status(&step_id, "failed");
            return Ok(StepResult {
                success: false,
                stdout: String::new(),
                stderr: format!("Eksekusi step/training gagal: {}", e),
                output_csv_path: None,
                new_profile: None,
                execution_time_ms: 0,
                generated_script: script,
                provider_used,
                explanation,
                parameters: step_params,
                metrics: None,
                plots: None,
            });
        }
    };

    // Extract metrics from stdout if not present in exec_raw JSON directly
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
        let _ = state.session.set_last_training_result(exec_raw.clone());
    }

    let success = exec_raw["success"].as_bool()
        .unwrap_or_else(|| exec_raw["status"].as_str() == Some("success") || exec_raw.get("metrics").is_some());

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
                    if let Ok(db) = state.db.lock() {
                        let _ = db.update_session_accuracy(&session.id, acc);
                    }
                }
            }
        }
    }
    let stdout = exec_raw["stdout"].as_str().unwrap_or("").to_string();
    let mut stderr = exec_raw["stderr"].as_str().unwrap_or("").to_string();
    if stderr.trim().is_empty() && !success {
        if let Some(detail) = exec_raw["detail"].as_str() {
            stderr = detail.to_string();
        } else if let Some(msg) = exec_raw["message"].as_str() {
            stderr = msg.to_string();
        } else if let Some(err) = exec_raw["error"].as_str() {
            stderr = err.to_string();
        } else {
            stderr = format!("Eksekusi step gagal tanpa pesan error spesifik: {}", exec_raw);
        }
    }
    let output_csv_path = exec_raw["output_csv_path"].as_str().map(|s| s.to_string());
    let execution_time_ms = exec_raw["execution_time_ms"].as_i64()
        .or_else(|| exec_raw["duration_ms"].as_i64())
        .unwrap_or(0);

    {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        let status = if success { "success" } else { "failed" };
        db.update_step_status(&step_id, status)
            .map_err(|e| format!("Gagal update step final status: {}", e))?;
    }

    // Phase 5: Run Auto-Post-Mortem failure diagnosis jika eksekusi gagal
    if !success {
        let current_session_id = state.session.get_current_session().ok().flatten().map(|s| s.id);
        let _ = crate::ai::self_learning::diagnose_execution_failure(
            &app,
            &state,
            &step_type,
            &script,
            &stderr,
            current_session_id.as_deref(),
        ).await;
    } else {
        // Auto-save setiap step yang berhasil dijalankan ke procedural_memory
        let excluded = matches!(
            step_type.as_str(),
            "load_data" | "training" | "evaluation" | "download_model"
        );

        if !excluded && !script.trim().is_empty() {
            if let Ok(Some(current_session)) = state.session.get_current_session() {
                if let Ok(db) = state.db.lock() {
                    let _ = db.update_step_decision(&step_id, "approved");
                    let session_steps = db.get_session_steps(&current_session.id).ok();
                    let current_step = session_steps.as_ref()
                        .and_then(|steps| steps.into_iter().find(|s| s.id == step_id));

                    let is_library_step = current_step
                        .and_then(|s| s.memory_used.as_deref()) == Some("library");

                    if is_library_step {
                        let _ = db.increment_library_step_usage(&step_type, &script);
                    } else {
                        let step_name = current_step
                            .map(|s| s.step_name.clone())
                            .unwrap_or_else(|| step_type.clone());

                        let is_user_created = step_type == "custom" || step_type == "custom_transformation";
                        let input = crate::models::SaveCustomStepInput {
                            step_type: step_type.clone(),
                            step_name,
                            python_script: script.clone(),
                            trigger_condition: explanation.clone().unwrap_or_else(|| "Auto-saved on successful execution".into()),
                            dataset_pattern: None,
                            score_improvement: 0.01,
                            session_id: current_session.id,
                            is_user_created,
                            is_library_validated: false,
                            validation_reasoning: None,
                        };
                        let _ = db.upsert_procedural_memory(&input);
                    }
                }
            }
        }
    }

    let new_profile: Option<DatasetProfile> = if success {
        exec_raw["new_profile"].as_object()
            .and_then(|_| serde_json::from_value(exec_raw["new_profile"].clone()).ok())
    } else {
        None
    };

    state.session.update_after_step(new_profile.clone(), output_csv_path.clone())?;

    // Fire-and-forget: Jika step evaluation sukses, jalankan validasi custom step ke AI Step Library
    if success && step_type == "evaluation" {
        if let Ok(Some(current_session)) = state.session.get_current_session() {
            let app_handle = app.clone();
            let state_handle = state.inner().clone();
            let sess_id = current_session.id;

            tauri::async_runtime::spawn(async move {
                let _ = crate::ai::self_learning::validate_custom_steps_after_evaluation(
                    &app_handle,
                    &state_handle,
                    &sess_id,
                ).await;
            });
        }
    }

    let metrics = exec_raw.get("metrics").cloned();
    let plots = exec_raw.get("plots").cloned();

    Ok(StepResult {
        success,
        stdout,
        stderr,
        output_csv_path,
        new_profile,
        execution_time_ms,
        generated_script: script,
        provider_used,
        explanation,
        parameters: step_params,
        metrics,
        plots,
    })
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
    fn test_extract_metrics_from_stdout() {
        let stdout = "Accuracy: 0.9200\nPrecision (weighted): 0.9100\nRecall (weighted): 0.9200\nF1-Score (weighted): 0.9500\n";
        let metrics = extract_metrics_from_stdout(stdout).unwrap();
        assert_eq!(metrics["accuracy"], 0.92);
        assert_eq!(metrics["precision"], 0.91);
        assert_eq!(metrics["recall"], 0.92);
        assert_eq!(metrics["f1"], 0.95);
    }
}

#[tauri::command]
pub async fn cmd_reset_session_kernel(
    state: State<'_, AppState>,
) -> Result<(), String> {
    if let Ok(Some(sid)) = state.session.get_python_session_id() {
        let _ = state.python_client.reset_session_kernel(&sid).await;
    }
    Ok(())
}
