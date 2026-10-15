// filepath: src-tauri/src/db/memory/stats.rs
//
// Operasi database untuk Stats & Clear memori.

use crate::db::connection::Database;
use crate::models::memory::MemoryStats;
use rusqlite::Result;

impl Database {
    /// Mengambil statistik jumlah entri di semua tabel memori.
    /// Digunakan oleh dashboard Settings untuk menampilkan status memori.
    pub(crate) fn get_memory_stats(&self) -> Result<MemoryStats> {
        Ok(MemoryStats {
            procedural_count: self.count_procedural()?,
            user_created_steps_count: self.count_user_created_steps()?,
            library_validated_count: self.count_library_validated_steps()?,
            episodic_count: self.count_episodic()?,
            failure_count: self.count_failures()?,
            pending_patches_count: self.count_pending_patches()?,
            chat_context_count: self.count_chat_contexts()?,
        })
    }

    /// Menghapus semua entri di satu tipe memori tertentu.
    /// memory_type: "procedural" | "episodic" | "failure" | "chat_context" | "patches" | "all"
    pub(crate) fn clear_memory(&self, memory_type: &str) -> Result<()> {
        match memory_type {
            "procedural" => {
                self.conn.execute("DELETE FROM procedural_memory", [])?;
            }
            "episodic" => {
                self.conn.execute("DELETE FROM episodic_memory", [])?;
            }
            "failure" => {
                self.conn.execute("DELETE FROM failure_memory", [])?;
            }
            "chat_context" => {
                self.conn.execute("DELETE FROM chat_context_memory", [])?;
            }
            "patches" => {
                self.conn.execute("DELETE FROM prompt_patches", [])?;
            }
            "all" => {
                self.conn.execute_batch(
                    "DELETE FROM procedural_memory;
                     DELETE FROM episodic_memory;
                     DELETE FROM failure_memory;
                     DELETE FROM prompt_patches;
                     DELETE FROM chat_context_memory;
                     DELETE FROM sqlite_sequence WHERE name IN ('procedural_memory', 'episodic_memory', 'failure_memory', 'prompt_patches', 'chat_context_memory');"
                )?;
            }
            _ => {}
        }
        let _ = self.conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
        let _ = self.conn.execute_batch("VACUUM;");
        Ok(())
    }
}
