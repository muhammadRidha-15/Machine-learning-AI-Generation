// filepath: src/ai/memory/chat_memory.rs
//! Chat Context Memory Engine (Mem0-like).
//!
//! AI-driven contextual memory extraction & asynchronous persistence to SQLite `chat_context_memory`.
//! Automatically extracts meaningful facts (user name, problem goal, dataset constraints, preferences)
//! without blocking chat UI latency.

use std::sync::{Arc, Mutex};
use serde::{Deserialize, Serialize};
use crate::db::Database;
use crate::models::UpsertChatContextInput;
use crate::ai::providers::router::{Router9, TaskType};
use crate::ai::engine::prompt_engine::render_prompt;
use crate::ai::engine::parser::extract_json;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExtractedContext {
    pub context_type: String,
    pub context_key: String,
    pub context_value: String,
}

/// Menjalankan ekstraksi fakta penting secara AI-driven (Mem0-like) di background.
pub(crate) async fn extract_and_save_contexts_async(
    router: Router9,
    db: Arc<Mutex<Database>>,
    user_msg: String,
    ai_response: String,
    session_id: Option<String>,
) {
    // Skip pesan yang terlalu pendek / tanpa informasi substansial
    let trimmed = user_msg.trim();
    if trimmed.len() < 4 {
        return;
    }

    let system_prompt = match render_prompt("chat/extract-memory.system.md", &[]) {
        Ok(p) => p,
        Err(_) => {
            // Fallback system prompt jika file belum ter-cache
            "Extract important long-term facts (user_name, user_goal, dataset_context, user_preference) from user message into JSON array [{context_type, context_key, context_value}]. Return [] if nothing important.".to_string()
        }
    };

    let user_prompt = format!(
        "USER MESSAGE:\n{}\n\nASSISTANT RESPONSE:\n{}",
        trimmed, ai_response
    );

    let mut extracted_items: Vec<ExtractedContext> = Vec::new();

    if let Ok(resp) = router.route(TaskType::DataAnalysis, &user_prompt, &system_prompt).await {
        if let Ok(items) = extract_json::<Vec<ExtractedContext>>(&resp.content) {
            extracted_items = items;
        }
    }

    // Heuristic fallback: jika AI tidak menangkap tapi ada frasa nama eksplisit
    if extracted_items.is_empty() {
        let lower = trimmed.to_lowercase();
        if lower.contains("nama saya") || lower.contains("panggil saya") {
            let parts: Vec<&str> = trimmed.split_whitespace().collect();
            for (i, &w) in parts.iter().enumerate() {
                let clean_w = w.trim_matches(|c: char| !c.is_alphanumeric()).to_lowercase();
                if (clean_w == "saya" || clean_w == "nama") && i + 1 < parts.len() {
                    let next_word = parts[i + 1].trim_matches(|c: char| !c.is_alphanumeric());
                    if !next_word.is_empty() && next_word.to_lowercase() != "adalah" && next_word.to_lowercase() != "saya" {
                        extracted_items.push(ExtractedContext {
                            context_type: "user_preference".to_string(),
                            context_key: "user_name".to_string(),
                            context_value: next_word.to_string(),
                        });
                        break;
                    }
                }
            }
        }
    }

    if !extracted_items.is_empty() {
        if let Ok(db_guard) = db.lock() {
            for item in extracted_items {
                let key = item.context_key.trim().to_lowercase().replace(' ', "_");
                let val = item.context_value.trim();
                if !key.is_empty() && !val.is_empty() {
                    let _ = db_guard.upsert_chat_context(&UpsertChatContextInput {
                        context_type: item.context_type,
                        context_key: key,
                        context_value: val.to_string(),
                        session_id: session_id.clone(),
                    });
                }
            }
        }
    }
}

/// Menjalankan pembersihan dan pengurangan skor relevansi memori chat saat startup.
pub(crate) fn apply_startup_decay(db: &Database) -> Result<(), String> {
    db.apply_chat_context_decay(3)
        .map_err(|e| format!("Gagal memproses decay chat context: {}", e))
}

// ─── Unit Tests ───────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    fn open_test_db() -> Database {
        let db = Database::open(Path::new(":memory:")).unwrap();
        db.conn.execute_batch("PRAGMA foreign_keys = OFF;").unwrap();
        db
    }

    #[test]
    fn test_apply_startup_decay() {
        let db = open_test_db();
        db.upsert_chat_context(&UpsertChatContextInput {
            context_type: "user_preference".into(),
            context_key: "algo".into(),
            context_value: "SVM".into(),
            session_id: None,
        }).unwrap();

        let res = apply_startup_decay(&db);
        assert!(res.is_ok());
    }
}
