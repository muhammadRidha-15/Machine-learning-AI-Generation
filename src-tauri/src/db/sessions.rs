// filepath: src/db/sessions.rs

use rusqlite::{params, Result};
use super::connection::Database;

impl Database {
    pub fn create_session(&self, id: &str, dataset_name: &str) -> Result<()> {
        self.conn.execute(
            "INSERT INTO sessions (id, dataset_name, status) VALUES (?1, ?2, 'active')",
            params![id, dataset_name],
        )?;
        Ok(())
    }

    pub fn update_session_algorithm(&self, session_id: &str, algorithm: &str, mode: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE sessions SET algorithm = ?1, algorithm_mode = ?2 WHERE id = ?3",
            params![algorithm, mode, session_id],
        )?;
        Ok(())
    }
}
