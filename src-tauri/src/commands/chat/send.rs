// filepath: src/commands/chat/send.rs

use tauri::State;
use crate::state::AppState;
use crate::models::{ChatResult, PlannedStep, StepContext};
use crate::ai::router::TaskType;
use crate::ai::parser::extract_json;
use crate::ai::chat_memory::extract_and_save_contexts_async;
use crate::workspace::resolve_optimal_step_position_with_context;
use super::context::{assemble_chat_context, ContextAssemblyInput};

pub use super::context::ChatHistoryTurn;

#[tauri::command]
pub async fn cmd_send_chat(
    app: tauri::AppHandle,
    message: String,
    steps_context: Vec<StepContext>,
    target_columns: Vec<String>,
    goal_mode: String,
    recent_history: Option<Vec<ChatHistoryTurn>>,
    state: State<'_, AppState>,
) -> Result<ChatResult, String> {
    if message.trim().is_empty() {
        return Err("Pesan tidak boleh kosong".to_string());
    }

    let dataset_profile = state.session.get_dataset_profile()?;

    let model_eval_info = if let Ok(Some(tr)) = state.session.get_last_training_result() {
        Some(format!("Hasil Evaluasi Model Terakhir: {}", serde_json::to_string(&tr).unwrap_or_default()))
    } else {
        None
    };

    // Phase 6 / TICK-603: Retrieve relevant chat context memory (Mem0-like)
    let memory_items: Vec<(String, String)> = {
        let db = state.db()?;
        let keywords: Vec<String> = message
            .split_whitespace()
            .map(|w| w.trim_matches(|c: char| !c.is_alphanumeric()).to_lowercase())
            .filter(|w| w.len() > 3)
            .collect();

        match db.get_relevant_chat_contexts(&keywords, 5) {
            Ok(contexts) => contexts.into_iter().map(|c| (c.context_key, c.context_value)).collect(),
            Err(_) => Vec::new(),
        }
    };

    let assembled = assemble_chat_context(&ContextAssemblyInput {
        message: &message,
        steps_context: &steps_context,
        target_columns: &target_columns,
        goal_mode: &goal_mode,
        recent_history: recent_history.as_deref(),
        dataset_profile: dataset_profile.as_ref(),
        model_eval_info: model_eval_info.as_deref(),
        memory_items: &memory_items,
    })?;

    let system_prompt = assembled.system_prompt;
    let user_prompt = assembled.user_prompt;

    let current_session_id = state.session.get_current_session().ok().flatten().map(|s| s.id);

    // Persist user message to SQLite chat_history
    if let Ok(db) = state.db() {
        let _ = db.save_chat_message(
            current_session_id.as_deref(),
            "user",
            &message,
            None,
            None,
        );
    }

    let router = {
        let r = state.ai_router()?;
        r.clone()
    };

    let response = router
        .route(TaskType::ChatQA, &user_prompt, &system_prompt)
        .await
        .map_err(|e| format!("AI routing error: {}", e))?;

    state.session.track_usage_and_emit(&app, response.prompt_tokens, response.completion_tokens);

    let mut chat_result: ChatResult = extract_json(&response.content)?;

    // Persist assistant response to SQLite chat_history
    if let Ok(db) = state.db() {
        let _ = db.save_chat_message(
            current_session_id.as_deref(),
            "assistant",
            &chat_result.message,
            chat_result.step_id.as_deref(),
            Some(&response.provider),
        );
    }

    // AI-Driven Memory Extraction (Mem0-like) in background tokio task (non-blocking)
    {
        let sid_clone = current_session_id.clone();
        let router_clone = router.clone();
        let db_arc = state.db.clone();
        let msg_clone = message.clone();
        let resp_clone = response.content.clone();

        tokio::spawn(async move {
            extract_and_save_contexts_async(
                router_clone,
                db_arc,
                msg_clone,
                resp_clone,
                sid_clone,
            ).await;
        });
    }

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
                memory_used: None,
                columns_affected: None,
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
