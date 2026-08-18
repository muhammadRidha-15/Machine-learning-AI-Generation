// filepath: src/db/memory.rs

use rusqlite::{params, Result};
use super::connection::Database;

impl Database {
    #[allow(dead_code)]
    pub fn save_procedural_memory(
        &self,
        step_type: &str,
        trigger_condition: &str,
        python_script: &str,
    ) -> Result<()> {
        self.conn.execute(
            "INSERT INTO procedural_memory (step_type, trigger_condition, python_script, success_count, last_used)
             VALUES (?1, ?2, ?3, 1, CURRENT_TIMESTAMP)",
            params![step_type, trigger_condition, python_script],
        )?;
        Ok(())
    }

    #[allow(dead_code)]
    pub fn get_memory_stats(&self) -> Result<(i64, i64, i64)> {
        let procedural: i64 = self.conn
            .query_row("SELECT COUNT(*) FROM procedural_memory", [], |r| r.get(0))?;
        let episodic: i64 = self.conn
            .query_row("SELECT COUNT(*) FROM episodic_memory", [], |r| r.get(0))?;
        let failures: i64 = self.conn
            .query_row("SELECT COUNT(*) FROM failure_memory", [], |r| r.get(0))?;
        Ok((procedural, episodic, failures))
    }
}
