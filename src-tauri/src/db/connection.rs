// filepath: src/db/connection.rs

use rusqlite::{Connection, Result};
use std::path::Path;
use crate::db::schema::{CREATE_INDEXES, CREATE_TABLES};

pub struct Database {
    pub(crate) conn: Connection,
}

impl Database {
    pub(crate) fn open(path: &Path) -> Result<Self> {
        let conn = Connection::open(path)?;
        conn.execute_batch(CREATE_TABLES)?;

        // ── Additive migrations (safe: ALTER TABLE silently skips if column exists) ──
        // ai_config extensions
        let _ = conn.execute("ALTER TABLE ai_config ADD COLUMN api_key TEXT", []);
        let _ = conn.execute("ALTER TABLE ai_config ADD COLUMN selected_model TEXT", []);
        let _ = conn.execute("ALTER TABLE ai_config ADD COLUMN base_url TEXT", []);
        let _ = conn.execute(
            "UPDATE ai_config SET base_url = 'http://localhost:20128/v1' WHERE provider = '9router' AND base_url IS NULL",
            [],
        );

        // Phase 5: episodic_memory — add new columns to existing table
        let _ = conn.execute("ALTER TABLE episodic_memory ADD COLUMN dataset_name TEXT", []);
        let _ = conn.execute("ALTER TABLE episodic_memory ADD COLUMN dataset_hash TEXT", []);
        let _ = conn.execute("ALTER TABLE episodic_memory ADD COLUMN final_score_metric TEXT", []);

        // Phase 5: procedural_memory — add new columns to existing table
        let _ = conn.execute("ALTER TABLE procedural_memory ADD COLUMN trigger_condition TEXT", []);
        let _ = conn.execute("ALTER TABLE procedural_memory ADD COLUMN dataset_pattern TEXT", []);
        let _ = conn.execute("ALTER TABLE procedural_memory ADD COLUMN avg_improvement REAL", []);
        let _ = conn.execute("ALTER TABLE procedural_memory ADD COLUMN is_user_created INTEGER DEFAULT 0", []);
        let _ = conn.execute("ALTER TABLE procedural_memory ADD COLUMN source_session_id TEXT", []);
        let _ = conn.execute("ALTER TABLE procedural_memory ADD COLUMN is_library_validated INTEGER DEFAULT 0", []);
        let _ = conn.execute("ALTER TABLE procedural_memory ADD COLUMN validation_reasoning TEXT", []);

        // Phase 5: failure_memory — add occurrence_count to existing table
        let _ = conn.execute("ALTER TABLE failure_memory ADD COLUMN occurrence_count INTEGER DEFAULT 1", []);
        let _ = conn.execute("ALTER TABLE failure_memory ADD COLUMN failed_script TEXT", []);
        let _ = conn.execute("ALTER TABLE failure_memory ADD COLUMN error_type TEXT", []);
        let _ = conn.execute("ALTER TABLE failure_memory ADD COLUMN error_message TEXT", []);

        // Execute index creation ONLY AFTER all columns are guaranteed to exist
        conn.execute_batch(CREATE_INDEXES)?;

        Ok(Database { conn })
    }
}

impl Drop for Database {
    fn drop(&mut self) {
        let _ = self.conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
    }
}
