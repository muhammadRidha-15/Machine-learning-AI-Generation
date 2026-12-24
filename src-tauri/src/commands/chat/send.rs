// filepath: src/commands/chat/send.rs

use tauri::State;
use crate::state::AppState;
use crate::db::Database;
use crate::models::{ChatResult, StepContext};
use crate::ai::router::TaskType;
use crate::ai::chat_memory::extract_and_save_contexts_async;
use super::context::{assemble_chat_context, cap_step_error_context, ContextAssemblyInput};

pub use super::context::ChatHistoryTurn;

/// Pure helper to map raw AI response content into a plain-text ChatResult.
pub fn map_chat_response(content: String, related_step_id: Option<String>) -> ChatResult {
    ChatResult { message: content, related_step_id }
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
    related_step_id: Option<&'a str>,
) -> ChatPersistenceRecord<'a> {
    ChatPersistenceRecord {
        session_id,
        role: "user",
        content: message,
        related_step_id,
        provider_used: None,
    }
}

/// Prepares the assistant chat message record for database persistence.
pub fn create_assistant_persistence_record<'a>(
    session_id: Option<&'a str>,
    message: &'a str,
    provider: &'a str,
    related_step_id: Option<&'a str>,
) -> ChatPersistenceRecord<'a> {
    ChatPersistenceRecord {
        session_id,
        role: "assistant",
        content: message,
        related_step_id,
        provider_used: Some(provider),
    }
}

/// Step layak jadi target tombol "Terapkan ke StepCard" dari chat manual.
pub fn is_eligible_chat_target(step_type: &str, render_mode: Option<&str>, status: &str) -> bool {
    step_type != "load_data"
        && render_mode != Some("template")
        && matches!(status, "failed" | "pending")
}

/// `automatic_step_id` menang tanpa validasi (perilaku auto-repair lama).
/// Bila hanya `target_step_id` manual, step harus milik sesi aktif dan eligible; selain itu `None`.
pub fn resolve_related_step_id(
    db: &Database,
    automatic_step_id: Option<&str>,
    target_step_id: Option<&str>,
    active_session_id: Option<&str>,
) -> Option<String> {
    if let Some(id) = automatic_step_id {
        return Some(id.to_string());
    }
    let active_session_id = active_session_id?;
    let target_step_id = target_step_id?;
    let (step_type, render_mode, session_id, status) =
        db.get_step_chat_target(target_step_id).ok().flatten()?;
    (session_id.as_deref() == Some(active_session_id)
        && is_eligible_chat_target(&step_type, render_mode.as_deref(), &status))
        .then(|| target_step_id.to_string())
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
    target_step_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<ChatResult, String> {
    if message.trim().is_empty() {
        return Err("Pesan tidak boleh kosong".to_string());
    }

    let mut step_last_error: Option<String> = None;
    if let Some(id) = automatic_step_id.as_deref() {
        let db = state.db()?;
        if db.step_render_mode(id).map_err(|error| error.to_string())?.as_deref() == Some("template") {
            return Err("Automatic repair is disabled for template steps".into());
        }
        step_last_error = db
            .get_step_last_error(id)
            .ok()
            .flatten()
            .and_then(|error| cap_step_error_context(&error));
        // Auto-chat gets no scripts, including templates from earlier steps.
        for step in &mut steps_context {
            step.generated_script = None;
        }
    }

    let current_session_id = state.session.get_current_session().ok().flatten().map(|s| s.id);
    let related_step_id = match state.db() {
        Ok(db) => resolve_related_step_id(
            &db,
            automatic_step_id.as_deref(),
            target_step_id.as_deref(),
            current_session_id.as_deref(),
        ),
        Err(_) => automatic_step_id.clone(),
    };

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
        step_error_info: step_last_error.as_deref(),
    })?;

    let system_prompt = assembled.system_prompt;
    let user_prompt = assembled.user_prompt;

    // Persist user message to SQLite chat_history
    let user_record = create_user_persistence_record(
        current_session_id.as_deref(),
        &message,
        related_step_id.as_deref(),
    );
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

    let chat_result = map_chat_response(response.content.clone(), related_step_id.clone());

    // Persist assistant response to SQLite chat_history
    let assistant_record = create_assistant_persistence_record(
        current_session_id.as_deref(),
        &chat_result.message,
        &response.provider,
        related_step_id.as_deref(),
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
        let result = map_chat_response(content.to_string(), None);
        assert_eq!(result.message, content);
        assert_eq!(result.related_step_id, None);
    }

    #[test]
    fn test_map_chat_response_with_markdown_and_newlines() {
        let content = "Berikut 3 rekomendasi scaling:\n\n1. **StandardScaler** — untuk normal distribution.\n\n2. **RobustScaler** — tahan outlier.";
        let result = map_chat_response(content.to_string(), None);
        assert_eq!(result.message, content);
    }

    #[test]
    fn test_map_chat_response_records_related_step_id_for_auto_repair() {
        let content = "```python\ndf['umur'] = df['umur'].fillna(0)\n```";
        let result = map_chat_response(content.to_string(), Some("step-42".to_string()));
        assert_eq!(result.message, content);
        assert_eq!(result.related_step_id.as_deref(), Some("step-42"));
    }

    #[test]
    fn test_chat_result_serialization_contains_only_message() {
        let result = ChatResult {
            message: "Penjelasan lengkap tentang feature selection.".to_string(),
            related_step_id: None,
        };
        let json_val = serde_json::to_value(&result).expect("Serialize to json value");
        assert_eq!(json_val, serde_json::json!({
            "message": "Penjelasan lengkap tentang feature selection."
        }));
    }

    #[test]
    fn test_chat_result_serializes_and_deserializes_related_step_id() {
        let result = ChatResult {
            message: "Perbaiki error ini.".to_string(),
            related_step_id: Some("step-9".to_string()),
        };
        let json_val = serde_json::to_value(&result).expect("Serialize to json value");
        assert_eq!(json_val, serde_json::json!({
            "message": "Perbaiki error ini.",
            "related_step_id": "step-9"
        }));
        let back: ChatResult = serde_json::from_value(json_val).expect("Deserialize ChatResult");
        assert_eq!(back, result);
    }

    #[test]
    fn test_chat_result_deserialization_from_plain_message() {
        let json_str = r#"{"message": "Halo, ini jawaban plain text."}"#;
        let deserialized: ChatResult = serde_json::from_str(json_str).expect("Deserialize ChatResult");
        assert_eq!(deserialized.message, "Halo, ini jawaban plain text.");
        assert_eq!(deserialized.related_step_id, None);
    }

    #[test]
    fn test_create_user_persistence_record_has_none_related_step_id() {
        let record = create_user_persistence_record(
            Some("session-123"),
            "Bagaimana cara mengatasi overfitting?",
            None,
        );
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
            None,
        );
        assert_eq!(record.session_id, Some("session-123"));
        assert_eq!(record.role, "assistant");
        assert_eq!(record.content, "Gunakan regularisasi atau dropout.");
        assert_eq!(record.related_step_id, None);
        assert_eq!(record.provider_used, Some("openai:gpt-4o"));
    }

    #[test]
    fn test_persistence_records_carry_related_step_id_for_auto_repair() {
        let user_record = create_user_persistence_record(
            Some("session-123"),
            "Tolong perbaiki error step ini",
            Some("step-7"),
        );
        assert_eq!(user_record.related_step_id, Some("step-7"));
        let assistant_record = create_assistant_persistence_record(
            Some("session-123"),
            "Coba kode ini.",
            "openai:gpt-4o",
            Some("step-7"),
        );
        assert_eq!(assistant_record.related_step_id, Some("step-7"));
    }

    #[test]
    fn test_persistence_records_saved_to_sqlite_with_none_related_step_id() {
        let db = Database::open(Path::new(":memory:")).expect("Failed to open in-memory DB");
        let session_id = "test-session-456";
        db.create_session(session_id, "dataset.csv").expect("Create session");

        let user_rec = create_user_persistence_record(Some(session_id), "Apa itu XGBoost?", None);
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
            None,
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
    fn test_persistence_records_saved_to_sqlite_with_related_step_id() {
        let db = Database::open(Path::new(":memory:")).expect("Failed to open in-memory DB");
        let session_id = "test-session-789";
        db.create_session(session_id, "dataset.csv").expect("Create session");

        let user_rec = create_user_persistence_record(
            Some(session_id),
            "Perbaiki error step ini",
            Some("step-11"),
        );
        db.save_chat_message(
            user_rec.session_id,
            user_rec.role,
            user_rec.content,
            user_rec.related_step_id,
            user_rec.provider_used,
        ).expect("Save user message");

        let assistant_rec = create_assistant_persistence_record(
            Some(session_id),
            "Gunakan df['umur'].fillna(0).",
            "9router:gpt",
            Some("step-11"),
        );
        db.save_chat_message(
            assistant_rec.session_id,
            assistant_rec.role,
            assistant_rec.content,
            assistant_rec.related_step_id,
            assistant_rec.provider_used,
        ).expect("Save assistant message");

        let history = db.get_session_chat_history(session_id, 10).expect("Get chat history");
        assert_eq!(history.len(), 2);
        assert_eq!(history[0].related_step_id.as_deref(), Some("step-11"));
        assert_eq!(history[1].related_step_id.as_deref(), Some("step-11"));
    }

    #[test]
    fn test_error_formatting_prefixes_ai_routing_error() {
        let raw_err = "Connection timed out to provider";
        let formatted = format!("AI routing error: {}", raw_err);
        assert_eq!(formatted, "AI routing error: Connection timed out to provider");
    }

    fn db_with_step(session_id: &str, step_type: &str, render_mode: Option<&str>, status: &str) -> Database {
        let db = Database::open(Path::new(":memory:")).expect("Failed to open in-memory DB");
        db.create_session("active-session", "dataset.csv").expect("Create active session");
        if session_id != "active-session" {
            db.create_session(session_id, "other.csv").expect("Create foreign session");
        }
        db.conn
            .execute(
                "INSERT INTO pipeline_steps (id, session_id, step_order, step_type, step_name, status, render_mode)
                 VALUES ('step-target', ?1, 1, ?2, 'Step', ?3, ?4)",
                rusqlite::params![session_id, step_type, status, render_mode],
            )
            .expect("Insert step");
        db
    }

    #[test]
    fn test_is_eligible_chat_target_rules() {
        assert!(is_eligible_chat_target("scaling", None, "failed"));
        assert!(is_eligible_chat_target("preprocessing", Some("ai"), "pending"));
        assert!(!is_eligible_chat_target("load_data", None, "failed"));
        assert!(!is_eligible_chat_target("scaling", Some("template"), "failed"));
        assert!(!is_eligible_chat_target("scaling", None, "success"));
        assert!(!is_eligible_chat_target("scaling", None, "running"));
        assert!(!is_eligible_chat_target("scaling", None, "skipped"));
    }

    #[test]
    fn test_resolve_related_step_id_manual_target_valid_failed_and_pending() {
        for status in ["failed", "pending"] {
            let db = db_with_step("active-session", "scaling", Some("ai"), status);
            assert_eq!(
                resolve_related_step_id(&db, None, Some("step-target"), Some("active-session")),
                Some("step-target".to_string())
            );
        }
    }

    #[test]
    fn test_resolve_related_step_id_rejects_ineligible_foreign_and_missing_targets() {
        let load_data = db_with_step("active-session", "load_data", None, "failed");
        assert_eq!(
            resolve_related_step_id(&load_data, None, Some("step-target"), Some("active-session")),
            None
        );
        let template = db_with_step("active-session", "scaling", Some("template"), "failed");
        assert_eq!(
            resolve_related_step_id(&template, None, Some("step-target"), Some("active-session")),
            None
        );
        let success = db_with_step("active-session", "scaling", None, "success");
        assert_eq!(
            resolve_related_step_id(&success, None, Some("step-target"), Some("active-session")),
            None
        );
        let foreign = db_with_step("other-session", "scaling", None, "failed");
        assert_eq!(
            resolve_related_step_id(&foreign, None, Some("step-target"), Some("active-session")),
            None
        );
        let active = db_with_step("active-session", "scaling", None, "failed");
        assert_eq!(
            resolve_related_step_id(&active, None, Some("step-target"), None),
            None
        );
        assert_eq!(
            resolve_related_step_id(&active, None, Some("missing-step"), Some("active-session")),
            None
        );
    }

    #[test]
    fn test_resolve_related_step_id_automatic_takes_priority() {
        let db = db_with_step("active-session", "scaling", None, "failed");
        assert_eq!(
            resolve_related_step_id(&db, Some("step-auto"), Some("step-target"), Some("active-session")),
            Some("step-auto".to_string())
        );
    }
}
