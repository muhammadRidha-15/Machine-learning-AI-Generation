// filepath: src-tauri/src/db/chat.rs

use rusqlite::{params, Result};
use super::connection::Database;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatMessageRecord {
    pub id: i64,
    pub session_id: Option<String>,
    pub created_at: String,
    pub role: String,
    pub content: String,
    pub related_step_id: Option<String>,
    pub provider_used: Option<String>,
}

impl Database {
    pub(crate) fn save_chat_message(
        &self,
        session_id: Option<&str>,
        role: &str,
        content: &str,
        related_step_id: Option<&str>,
        provider_used: Option<&str>,
    ) -> Result<i64> {
        self.conn.execute(
            "INSERT INTO chat_history (session_id, role, content, related_step_id, provider_used)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![session_id, role, content, related_step_id, provider_used],
        )?;
        Ok(self.conn.last_insert_rowid())
    }

    pub(crate) fn get_session_chat_history(
        &self,
        session_id: &str,
        limit: usize,
    ) -> Result<Vec<ChatMessageRecord>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, session_id, created_at, role, content, related_step_id, provider_used
             FROM chat_history
             WHERE session_id = ?1
             ORDER BY id ASC
             LIMIT ?2",
        )?;

        let rows = stmt.query_map(params![session_id, limit as i64], |row| {
            Ok(ChatMessageRecord {
                id: row.get(0)?,
                session_id: row.get(1)?,
                created_at: row.get::<_, Option<String>>(2)?.unwrap_or_default(),
                role: row.get(3)?,
                content: row.get(4)?,
                related_step_id: row.get(5)?,
                provider_used: row.get(6)?,
            })
        })?;

        let mut list = Vec::new();
        for r in rows {
            list.push(r?);
        }
        Ok(list)
    }
}
