// filepath: src/commands/pipeline/execution.rs

use tauri::{AppHandle, Emitter, State};
use crate::state::AppState;
use crate::models::{DatasetProfile, StepResult};
use crate::ai::parser::parse_code_response;
use crate::ai::prompt_engine::{render_prompt, render_step_prompt};
use crate::ai::router::TaskType;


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

    let profile = state.session.require_dataset_profile()?;

    let csv_path = state.session.require_csv_path()?;

    let db_script = {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        db.get_step_script(&step_id).ok().flatten()
    };

    let (script, explanation, provider_used, step_params) = if db_script.as_ref().map(|s| !s.trim().is_empty()).unwrap_or(false) {
        (db_script.unwrap(), Some("Eksekusi script pilihan user.".to_string()), "user".to_string(), None)
    } else {
        let profile_json = serde_json::to_string_pretty(&profile)
            .unwrap_or_default();
        let system_prompt = render_step_prompt("pipeline/run-step.system.md", &step_type, &[])?;
        let user_prompt = render_prompt(
            "pipeline/run-step.user.md",
            &[
                ("profile_json", profile_json),
                ("step_type", step_type.clone()),
                ("technique", step_type.clone()),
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
        state.python_client.execute_in_session(sid, &script).await
    } else {
        state.python_client.execute_step(&script, &csv_path, &step_type).await
    };

    let exec_raw = match exec_res {
        Ok(raw) => raw,
        Err(e) => {
            let db = state.db.lock().map_err(|e| e.to_string())?;
            let _ = db.update_step_status(&step_id, "failed");
            return Err(format!("Execution error: {}", e));
        }
    };

    let success = exec_raw["success"].as_bool().unwrap_or(false);
    let stdout = exec_raw["stdout"].as_str().unwrap_or("").to_string();
    let stderr = exec_raw["stderr"].as_str().unwrap_or("").to_string();
    let output_csv_path = exec_raw["output_csv_path"].as_str().map(|s| s.to_string());
    let execution_time_ms = exec_raw["execution_time_ms"].as_i64().unwrap_or(0);

    {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        let status = if success { "success" } else { "failed" };
        db.update_step_status(&step_id, status)
            .map_err(|e| format!("Gagal update step final status: {}", e))?;
    }

    let new_profile: Option<DatasetProfile> = if success {
        exec_raw["new_profile"].as_object()
            .and_then(|_| serde_json::from_value(exec_raw["new_profile"].clone()).ok())
    } else {
        None
    };

    state.session.update_after_step(new_profile.clone(), output_csv_path.clone())?;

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
    })
}
