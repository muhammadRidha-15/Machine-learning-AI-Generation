// filepath: src-tauri/src/db/memory/chat.rs
//
// Operasi database untuk Chat Context Memory (Mem0-like) — preferensi & konteks user.

use crate::db::connection::Database;
use crate::models::memory::{ChatContextSnippet, UpsertChatContextInput};
use rusqlite::{params, Result};

impl Database {
    /// Menyimpan atau memperbarui satu fakta/preferensi dari percakapan chat.
    /// Menggunakan UPSERT berdasarkan `context_key` (UNIQUE).
    /// Jika key sudah ada: update value + reset relevance_score ke 1.0.
    pub(crate) fn upsert_chat_context(&self, input: &UpsertChatContextInput) -> Result<()> {
        self.conn.execute(
            "INSERT INTO chat_context_memory
             (context_type, context_key, context_value, relevance_score,
              session_id, updated_at)
             VALUES (?1, ?2, ?3, 1.0, ?4, CURRENT_TIMESTAMP)
             ON CONFLICT(context_key) DO UPDATE SET
                 context_value   = excluded.context_value,
                 context_type    = excluded.context_type,
                 relevance_score = 1.0,
                 updated_at      = CURRENT_TIMESTAMP",
            params![
                input.context_type,
                input.context_key,
                input.context_value,
                input.session_id
            ],
        )?;
        Ok(())
    }

    /// Mengambil konteks chat yang relevan berdasarkan keyword matching.
    /// Hasil diurutkan berdasarkan relevance_score (tertinggi dahulu).
    /// Saat diakses, `relevance_score` dinaikkan sedikit (reinforcement).
    pub(crate) fn get_relevant_chat_contexts(
        &self,
        query_keywords: &[String],
        limit: usize,
    ) -> Result<Vec<ChatContextSnippet>> {
        if query_keywords.is_empty() {
            return self.get_top_chat_contexts(limit);
        }

        let pattern = format!("%{}%", query_keywords.join("%"));
        let mut stmt = self.conn.prepare(
            "SELECT id, context_type, context_key, context_value, relevance_score, updated_at
             FROM chat_context_memory
             WHERE context_key LIKE ?1 OR context_value LIKE ?1
             ORDER BY relevance_score DESC
             LIMIT ?2",
        )?;
        let rows = stmt.query_map(params![pattern, limit as i64], |row| {
            Ok(ChatContextSnippet {
                id: row.get(0)?,
                context_type: row.get(1)?,
                context_key: row.get(2)?,
                context_value: row.get(3)?,
                relevance_score: row.get(4)?,
                updated_at: row.get(5)?,
            })
        })?;
        let results: Vec<ChatContextSnippet> = rows.collect::<Result<_>>()?;

        // Reinforcement: naikkan score untuk entry yang diakses
        for ctx in &results {
            let _ = self.conn.execute(
                "UPDATE chat_context_memory
                 SET relevance_score = MIN(1.0, relevance_score + 0.1)
                 WHERE id = ?1",
                params![ctx.id],
            );
        }

        Ok(results)
    }

    /// Fallback: ambil top-N context berdasarkan relevance_score saja.
    fn get_top_chat_contexts(&self, limit: usize) -> Result<Vec<ChatContextSnippet>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, context_type, context_key, context_value, relevance_score, updated_at
             FROM chat_context_memory
             ORDER BY relevance_score DESC
             LIMIT ?1",
        )?;
        let rows = stmt.query_map(params![limit as i64], |row| {
            Ok(ChatContextSnippet {
                id: row.get(0)?,
                context_type: row.get(1)?,
                context_key: row.get(2)?,
                context_value: row.get(3)?,
                relevance_score: row.get(4)?,
                updated_at: row.get(5)?,
            })
        })?;
        rows.collect()
    }

    /// Relevance Decay: mengurangi skor semua entry yang tidak diakses
    /// dalam N hari terakhir. Dipanggil saat startup aplikasi.
    /// Entry dengan skor < 0.1 di-prune untuk menjaga database ringkas.
    pub(crate) fn apply_chat_context_decay(&self, stale_days: i64) -> Result<()> {
        self.conn.execute(
            "UPDATE chat_context_memory
             SET relevance_score = relevance_score * 0.95
             WHERE julianday('now') - julianday(updated_at) > ?1",
            params![stale_days],
        )?;
        self.conn.execute(
            "DELETE FROM chat_context_memory WHERE relevance_score < 0.1",
            [],
        )?;
        Ok(())
    }

    /// Menghapus satu entry chat context berdasarkan context_key.
    pub(crate) fn delete_chat_context_by_key(&self, context_key: &str) -> Result<()> {
        self.conn.execute(
            "DELETE FROM chat_context_memory WHERE context_key = ?1",
            params![context_key],
        )?;
        Ok(())
    }

    pub(crate) fn count_chat_contexts(&self) -> Result<i64> {
        self.conn
            .query_row("SELECT COUNT(*) FROM chat_context_memory", [], |r| r.get(0))
    }
}
