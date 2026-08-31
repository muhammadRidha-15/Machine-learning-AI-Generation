// filepath: src/ai/chat_memory.rs
//! Chat Context Memory Engine (Mem0-like).
//!
//! Mengabaikan NLP berat — menggunakan keyword matching ringan untuk mengekstrak
//! preferensi dan fakta penting pengguna dari percakapan AI Chat, lalu menyimpannya
//! ke database SQLite `chat_context_memory`.
//!
//! Zero Token Overhead — extraction dan relevance decay dilakukan tanpa memanggil AI Router.

use crate::db::Database;
use crate::models::UpsertChatContextInput;

/// Mengidentifikasi dan mengekstrak konteks penting dari percakapan chat.
pub fn extract_chat_contexts(
    user_msg: &str,
    _ai_response: &str,
    session_id: Option<&str>,
) -> Vec<UpsertChatContextInput> {
    let mut extracted = Vec::new();
    let lower_msg = user_msg.to_lowercase();

    // 1. Ekstraksi Preferensi Algoritma / Metrik
    if lower_msg.contains("lebih suka")
        || lower_msg.contains("prefer")
        || lower_msg.contains("gunakan")
        || lower_msg.contains("pakai")
        || lower_msg.contains("utamakan")
    {
        if lower_msg.contains("random forest") {
            extracted.push(UpsertChatContextInput {
                context_type: "user_preference".to_string(),
                context_key: "preferred_algorithm".to_string(),
                context_value: "Random Forest".to_string(),
                session_id: session_id.map(|s| s.to_string()),
            });
        } else if lower_msg.contains("xgboost") || lower_msg.contains("gradient boosting") {
            extracted.push(UpsertChatContextInput {
                context_type: "user_preference".to_string(),
                context_key: "preferred_algorithm".to_string(),
                context_value: "XGBoost".to_string(),
                session_id: session_id.map(|s| s.to_string()),
            });
        } else if lower_msg.contains("svm") || lower_msg.contains("support vector") {
            extracted.push(UpsertChatContextInput {
                context_type: "user_preference".to_string(),
                context_key: "preferred_algorithm".to_string(),
                context_value: "SVM".to_string(),
                session_id: session_id.map(|s| s.to_string()),
            });
        }

        if lower_msg.contains("f1") || lower_msg.contains("f1-score") || lower_msg.contains("f1_score") {
            extracted.push(UpsertChatContextInput {
                context_type: "user_preference".to_string(),
                context_key: "preferred_metric".to_string(),
                context_value: "f1_score".to_string(),
                session_id: session_id.map(|s| s.to_string()),
            });
        } else if lower_msg.contains("rmse") || lower_msg.contains("root mean square") {
            extracted.push(UpsertChatContextInput {
                context_type: "user_preference".to_string(),
                context_key: "preferred_metric".to_string(),
                context_value: "rmse".to_string(),
                session_id: session_id.map(|s| s.to_string()),
            });
        }
    }

    // 2. Ekstraksi Konteks Kolom Target
    if lower_msg.contains("target") || lower_msg.contains("kolom target") {
        if let Some(pos) = lower_msg.find("target") {
            let after = &lower_msg[pos..];
            let words: Vec<&str> = after.split_whitespace().collect();
            if words.len() >= 2 {
                let candidate = words[1].trim_matches(|c: char| !c.is_alphanumeric() && c != '_');
                if !candidate.is_empty() && candidate != "adalah" && candidate != "kolom" {
                    extracted.push(UpsertChatContextInput {
                        context_type: "dataset_context".to_string(),
                        context_key: "target_column".to_string(),
                        context_value: candidate.to_string(),
                        session_id: session_id.map(|s| s.to_string()),
                    });
                }
            }
        }
    }

    extracted
}

/// Menjalankan pembersihan dan pengurangan skor relevansi memori chat saat startup.
pub fn apply_startup_decay(db: &Database) -> Result<(), String> {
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
    fn test_extract_preferred_algorithm() {
        let contexts = extract_chat_contexts(
            "Saya lebih suka menggunakan Random Forest untuk dataset ini",
            "Baik, Random Forest akan diprioritaskan.",
            Some("sess-1"),
        );

        assert_eq!(contexts.len(), 1);
        assert_eq!(contexts[0].context_key, "preferred_algorithm");
        assert_eq!(contexts[0].context_value, "Random Forest");
    }

    #[test]
    fn test_extract_target_column() {
        let contexts = extract_chat_contexts(
            "Tolong set target churn_status",
            "Target telah diset ke churn_status.",
            None,
        );

        let target_ctx = contexts.iter().find(|c| c.context_key == "target_column");
        assert!(target_ctx.is_some());
        assert_eq!(target_ctx.unwrap().context_value, "churn_status");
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
