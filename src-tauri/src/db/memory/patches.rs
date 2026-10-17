// filepath: src-tauri/src/db/memory/patches.rs
//
// Operasi database untuk Prompt Patches — draf usulan perubahan system prompt.

use crate::db::connection::Database;
use crate::models::memory::{CreatePromptPatchInput, PromptPatch};
use rusqlite::{params, Result};

impl Database {
    /// Membuat draf usulan perubahan system prompt.
    /// Hanya dibuat jika belum ada patch dengan target_file + patch_type yang sama
    /// dalam status 'pending' (mencegah duplikasi).
    pub(crate) fn create_prompt_patch_if_not_pending(
        &self,
        input: &CreatePromptPatchInput,
    ) -> Result<Option<i64>> {
        let already_pending: bool = self.conn.query_row(
            "SELECT COUNT(*) > 0 FROM prompt_patches
             WHERE target_file = ?1 AND patch_type = ?2 AND status = 'pending'",
            params![input.target_file, input.patch_type],
            |r| r.get(0),
        )?;

        if already_pending {
            return Ok(None);
        }

        self.conn.execute(
            "INSERT INTO prompt_patches
             (target_file, patch_type, reasoning, original_snippet, proposed_snippet, status)
             VALUES (?1, ?2, ?3, ?4, ?5, 'pending')",
            params![
                input.target_file,
                input.patch_type,
                input.reasoning,
                input.original_snippet,
                input.proposed_snippet
            ],
        )?;
        Ok(Some(self.conn.last_insert_rowid()))
    }

    /// Mengambil semua draf patch yang menunggu persetujuan user.
    pub(crate) fn get_pending_prompt_patches(&self) -> Result<Vec<PromptPatch>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, created_at, target_file, patch_type, reasoning,
                    original_snippet, proposed_snippet, status, reviewed_at
             FROM prompt_patches
             WHERE status = 'pending'
             ORDER BY created_at ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(PromptPatch {
                id: row.get(0)?,
                created_at: row.get(1)?,
                target_file: row.get(2)?,
                patch_type: row.get(3)?,
                reasoning: row.get(4)?,
                original_snippet: row.get(5)?,
                proposed_snippet: row.get(6)?,
                status: row.get(7)?,
                reviewed_at: row.get(8)?,
            })
        })?;
        rows.collect()
    }

    /// Memperbarui status patch setelah user menyetujui atau menolak.
    /// Status: "approved" | "rejected"
    pub(crate) fn review_prompt_patch(&self, patch_id: i64, approved: bool) -> Result<()> {
        let status = if approved { "approved" } else { "rejected" };
        self.conn.execute(
            "UPDATE prompt_patches
             SET status = ?1, reviewed_at = CURRENT_TIMESTAMP
             WHERE id = ?2",
            params![status, patch_id],
        )?;
        Ok(())
    }

    pub(crate) fn count_pending_patches(&self) -> Result<i64> {
        self.conn.query_row(
            "SELECT COUNT(*) FROM prompt_patches WHERE status = 'pending'",
            [],
            |r| r.get(0),
        )
    }
}
