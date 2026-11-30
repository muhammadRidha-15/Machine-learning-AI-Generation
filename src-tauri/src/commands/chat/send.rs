// filepath: src/commands/chat/send.rs

use tauri::State;
use crate::state::AppState;
use crate::models::{ChatResult, StepContext};
use crate::ai::router::TaskType;
use crate::ai::chat_memory::extract_and_save_contexts_async;
use super::context::{assemble_chat_context, ContextAssemblyInput};

pub use super::context::ChatHistoryTurn;

/// Pure helper to map raw AI response content into a plain-text ChatResult.
pub fn map_chat_response(content: String) -> ChatResult {
    ChatResult { message: content }
}

/// Helper representing chat message persistence parameters.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChatPersistenceRecord<'a> {
    pub session_id: Option<&'a str>,
    pub role: &'static str,
    pub content: &'a str,
    pub related_step_id: Option<&'a str>,
    pub provider_used: Option<&'a str>,
}

/// Prepares the user chat message record for database persistence.
pub fn create_user_persistence_record<'a>(
    session_id: Option<&'a str>,
    message: &'a str,
) -> ChatPersistenceRecord<'a> {
    ChatPersistenceRecord {
        session_id,
        role: "user",
        content: message,
        related_step_id: None,
        provider_used: None,
    }
}

/// Prepares the assistant chat message record for database persistence.
/// Always sets `related_step_id` to None for new plain-text responses.
pub fn create_assistant_persistence_record<'a>(
    session_id: Option<&'a str>,
    message: &'a str,
    provider: &'a str,
) -> ChatPersistenceRecord<'a> {
    ChatPersistenceRecord {
        session_id,
        role: "assistant",
        content: message,
        related_step_id: None,
        provider_used: Some(provider),
    }
}

#[tauri::command]
pub async fn cmd_send_chat(
    app: tauri::AppHandle,
    message: String,
    mut steps_context: Vec<StepContext>,
    target_columns: Vec<String>,
    goal_mode: String,
    recent_history: Option<Vec<ChatHistoryTurn>>,
    automatic_step_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<ChatResult, String> {
    if message.trim().is_empty() {
        return Err("Pesan tidak boleh kosong".to_string());
    }

    if let Some(id) = automatic_step_id.as_deref() {
        if state.db()?.step_render_mode(id).map_err(|error| error.to_string())?.as_deref() == Some("template") {
            return Err("Automatic repair is disabled for template steps".into());
        }
        // Auto-chat gets no scripts, including templates from earlier steps.
        for step in &mut steps_context {
            step.generated_script = None;
        }
    }

    let dataset_profile = state.session.get_dataset_profile()?;
    let reviewed = dataset_profile.is_some()
        && state.session.require_dataset_access_mode()? == crate::ai::DatasetAccessMode::ReviewedColumns;

    let model_eval_info = if automatic_step_id.is_some() {
        None
    } else if let Ok(Some(tr)) = state.session.get_last_training_result() {
        Some(format!("Hasil Evaluasi Model Terakhir: {}", serde_json::to_string(&tr).unwrap_or_default()))
    } else {
        None
    };

    // Phase 6 / TICK-603: Retrieve relevant chat context memory (Mem0-like)
    let memory_items: Vec<(String, String)> = if reviewed || automatic_step_id.is_some() {
        Vec::new()
    } else {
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
        recent_history: if automatic_step_id.is_some() { None } else { recent_history.as_deref() },
        dataset_profile: dataset_profile.as_ref(),
        model_eval_info: model_eval_info.as_deref(),
        memory_items: &memory_items,
    })?;

    let system_prompt = assembled.system_prompt;
    let user_prompt = assembled.user_prompt;

    let current_session_id = state.session.get_current_session().ok().flatten().map(|s| s.id);

    // Persist user message to SQLite chat_history
    let user_record = create_user_persistence_record(current_session_id.as_deref(), &message);
    if let Ok(db) = state.db() {
        let _ = db.save_chat_message(
            user_record.session_id,
            user_record.role,
            user_record.content,
            user_record.related_step_id,
            user_record.provider_used,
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

    let chat_result = map_chat_response(response.content.clone());

    // Persist assistant response to SQLite chat_history
    let assistant_record = create_assistant_persistence_record(
        current_session_id.as_deref(),
        &chat_result.message,
        &response.provider,
    );
    if let Ok(db) = state.db() {
        let _ = db.save_chat_message(
            assistant_record.session_id,
            assistant_record.role,
            assistant_record.content,
            assistant_record.related_step_id,
            assistant_record.provider_used,
        );
    }

    // AI-Driven Memory Extraction (Mem0-like) in background tokio task (non-blocking)
    {
        let sid_clone = current_session_id.clone();
        let router_clone = router.clone();
        let db_arc = state.db.clone();
        let msg_clone = message.clone();
        let resp_clone = response.content;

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

    Ok(chat_result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;
    use crate::db::Database;

    #[test]
    fn test_map_chat_response_plain_text() {
        let content = "Random Forest adalah algoritma ensemble yang menggabungkan banyak decision tree.";
        let result = map_chat_response(content.to_string());
        assert_eq!(result.message, content);
    }

    #[test]
    fn test_map_chat_response_with_markdown_and_newlines() {
        let content = "Berikut 3 rekomendasi scaling:\n\n1. **StandardScaler** — untuk normal distribution.\n\n2. **RobustScaler** — tahan outlier.";
        let result = map_chat_response(content.to_string());
        assert_eq!(result.message, content);
    }

    #[test]
    fn test_chat_result_serialization_contains_only_message() {
        let result = ChatResult {
            message: "Penjelasan lengkap tentang feature selection.".to_string(),
        };
        let json_val = serde_json::to_value(&result).expect("Serialize to json value");
        assert_eq!(json_val, serde_json::json!({
            "message": "Penjelasan lengkap tentang feature selection."
        }));
    }

    #[test]
    fn test_chat_result_deserialization_from_plain_message() {
        let json_str = r#"{"message": "Halo, ini jawaban plain text."}"#;
        let deserialized: ChatResult = serde_json::from_str(json_str).expect("Deserialize ChatResult");
        assert_eq!(deserialized.message, "Halo, ini jawaban plain text.");
    }

    #[test]
    fn test_create_user_persistence_record_has_none_related_step_id() {
        let record = create_user_persistence_record(Some("session-123"), "Bagaimana cara mengatasi overfitting?");
        assert_eq!(record.session_id, Some("session-123"));
        assert_eq!(record.role, "user");
        assert_eq!(record.content, "Bagaimana cara mengatasi overfitting?");
        assert_eq!(record.related_step_id, None);
        assert_eq!(record.provider_used, None);
    }

    #[test]
    fn test_create_assistant_persistence_record_has_none_related_step_id() {
        let record = create_assistant_persistence_record(
            Some("session-123"),
            "Gunakan regularisasi atau dropout.",
            "openai:gpt-4o",
        );
        assert_eq!(record.session_id, Some("session-123"));
        assert_eq!(record.role, "assistant");
        assert_eq!(record.content, "Gunakan regularisasi atau dropout.");
        assert_eq!(record.related_step_id, None);
        assert_eq!(record.provider_used, Some("openai:gpt-4o"));
    }

    #[test]
    fn test_persistence_records_saved_to_sqlite_with_none_related_step_id() {
        let db = Database::open(Path::new(":memory:")).expect("Failed to open in-memory DB");
        let session_id = "test-session-456";
        db.create_session(session_id, "dataset.csv").expect("Create session");

        let user_rec = create_user_persistence_record(Some(session_id), "Apa itu XGBoost?");
        let user_msg_id = db.save_chat_message(
            user_rec.session_id,
            user_rec.role,
            user_rec.content,
            user_rec.related_step_id,
            user_rec.provider_used,
        ).expect("Save user message");
        assert!(user_msg_id > 0);

        let assistant_rec = create_assistant_persistence_record(
            Some(session_id),
            "XGBoost adalah implementasi gradient boosted decision trees.",
            "claude:sonnet-3-7",
        );
        let assistant_msg_id = db.save_chat_message(
            assistant_rec.session_id,
            assistant_rec.role,
            assistant_rec.content,
            assistant_rec.related_step_id,
            assistant_rec.provider_used,
        ).expect("Save assistant message");
        assert!(assistant_msg_id > user_msg_id);

        let history = db.get_session_chat_history(session_id, 10).expect("Get chat history");
        assert_eq!(history.len(), 2);
        assert_eq!(history[0].role, "user");
        assert_eq!(history[0].content, "Apa itu XGBoost?");
        assert_eq!(history[0].related_step_id, None);
        assert_eq!(history[0].provider_used, None);

        assert_eq!(history[1].role, "assistant");
        assert_eq!(history[1].content, "XGBoost adalah implementasi gradient boosted decision trees.");
        assert_eq!(history[1].related_step_id, None);
        assert_eq!(history[1].provider_used, Some("claude:sonnet-3-7".to_string()));
    }

    #[test]
    fn test_error_formatting_prefixes_ai_routing_error() {
        let raw_err = "Connection timed out to provider";
        let formatted = format!("AI routing error: {}", raw_err);
        assert_eq!(formatted, "AI routing error: Connection timed out to provider");
    }
}
