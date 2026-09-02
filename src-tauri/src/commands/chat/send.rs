// filepath: src/commands/chat/send.rs

use tauri::State;
use crate::state::AppState;
use crate::models::{ChatResult, PlannedStep, StepContext};
use crate::ai::prompt_engine::render_prompt;
use crate::ai::router::TaskType;
use crate::ai::parser::extract_json;
use crate::workspace::resolve_optimal_step_position_with_context;


#[tauri::command]
pub async fn cmd_send_chat(
    app: tauri::AppHandle,
    message: String,
    steps_context: Vec<StepContext>,
    target_columns: Vec<String>,
    goal_mode: String,
    state: State<'_, AppState>,
) -> Result<ChatResult, String> {
    if message.trim().is_empty() {
        return Err("Pesan tidak boleh kosong".to_string());
    }

    let dataset_info = if let Some(prof) = state.session.get_dataset_profile()? {
        format!(
            "Dataset aktif: {} baris, {} kolom. Kolom: {:?}. Tipe masalah: {:?}.",
            prof.shape.first().unwrap_or(&0),
            prof.shape.get(1).unwrap_or(&0),
            prof.columns,
            prof.problem_type
        )
    } else {
        "Belum ada dataset yang diupload.".to_string()
    };

    let steps_str = steps_context.iter().enumerate().map(|(i, s)| {
        let decision = s.user_decision.as_deref().unwrap_or("-");
        let technique = s.technique.as_deref().unwrap_or("default");
        let script_snippet = match &s.generated_script {
            Some(sc) if !sc.trim().is_empty() => {
                format!("\n      Existing Script:\n```python\n{}\n```", sc)
            }
            _ => String::from(" (no script generated yet)"),
        };
        format!("  {}. [step_id: \"{}\"] [{}] {} ({}) — teknik: {}, keputusan: {}{}",
            i+1, s.step_id, s.status, s.step_name, s.step_type, technique, decision, script_snippet)
    }).collect::<Vec<_>>().join("\n");

    let target_cols_str = target_columns.join(", ");

    let model_eval_info = if let Ok(Some(tr)) = state.session.get_last_training_result() {
        format!("Hasil Evaluasi Model Terakhir: {}", serde_json::to_string(&tr).unwrap_or_default())
    } else {
        "Belum ada model yang dilatih.".to_string()
    };

    let system_prompt = render_prompt(
        "chat/send-chat.system.md",
        &[
            ("dataset_info", dataset_info),
            ("target_columns", target_cols_str),
            ("goal_mode", goal_mode),
            ("steps_context", steps_str),
            ("model_evaluation_info", model_eval_info),
        ],
    )?;
    let user_prompt = render_prompt(
        "chat/send-chat.user.md",
        &[("message", message)],
    )?;

    let router = state.ai_router.lock().map_err(|e| e.to_string())?.clone();

    let response = router
        .route(TaskType::ChatQA, &user_prompt, &system_prompt)
        .await
        .map_err(|e| format!("AI routing error: {}", e))?;

    state.session.track_usage_and_emit(&app, response.prompt_tokens, response.completion_tokens);

    let mut chat_result: ChatResult = extract_json(&response.content)?;

    if chat_result.intent == "add_step" {
        let step_type_str = chat_result.step_type.as_deref().unwrap_or("custom");

        let current_steps: Vec<PlannedStep> = steps_context
            .iter()
            .enumerate()
            .map(|(i, s)| PlannedStep {
                id: s.step_id.clone(),
                step_type: s.step_type.clone(),
                step_name: s.step_name.clone(),
                step_order: i as i32,
                reason: String::new(),
                user_decision: None,
                recommended_technique: None,
                technique_reason: None,
                generated_script: None,
                parameters: None,
            })
            .collect();

        let has_load = current_steps.iter().any(|s| s.step_type == "load_data");
        let has_merge = current_steps.iter().any(|s| s.step_type == "merge_data");

        let min_pos = if has_load && has_merge {
            2
        } else if has_load {
            1
        } else {
            0
        };

        let optimal_pos = resolve_optimal_step_position_with_context(
            &current_steps,
            step_type_str,
            chat_result.step_name.as_deref(),
            chat_result.instruction.as_deref(),
        );

        let resolved_pos = match chat_result.target_position {
            Some(pos) if pos >= min_pos && pos <= current_steps.len() as i32 => pos,
            _ => optimal_pos as i32,
        };

        chat_result.target_position = Some(resolved_pos);
    }

    Ok(chat_result)
}
