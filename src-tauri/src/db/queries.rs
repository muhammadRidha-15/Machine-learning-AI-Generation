use rusqlite::{Connection, Result, params};
use std::path::Path;
use crate::db::schema::CREATE_TABLES;
use crate::commands::pipeline::PlannedStep;

pub struct Database {
    conn: Connection,
}

impl Database {
    pub fn open(path: &Path) -> Result<Self> {
        let conn = Connection::open(path)?;
        conn.execute_batch(CREATE_TABLES)?;
        let _ = conn.execute("ALTER TABLE ai_config ADD COLUMN api_key TEXT", []);
        let _ = conn.execute("ALTER TABLE ai_config ADD COLUMN selected_model TEXT", []);
        Ok(Database { conn })
    }

    pub fn create_session(&self, id: &str, dataset_name: &str) -> Result<()> {
        self.conn.execute(
            "INSERT INTO sessions (id, dataset_name, status) VALUES (?1, ?2, 'active')",
            params![id, dataset_name],
        )?;
        Ok(())
    }

    pub fn create_pipeline_steps(&self, session_id: &str, steps: &[PlannedStep]) -> Result<()> {
        for step in steps {
            self.conn.execute(
                "INSERT INTO pipeline_steps (id, session_id, step_order, step_type, step_name, status)
                 VALUES (?1, ?2, ?3, ?4, ?5, 'pending')",
                params![step.id, session_id, step.step_order, step.step_type, step.step_name],
            )?;
        }
        Ok(())
    }

    pub fn update_step_status(&self, step_id: &str, status: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE pipeline_steps SET status = ?1 WHERE id = ?2",
            params![status, step_id],
        )?;
        Ok(())
    }

    pub fn save_step_script(&self, step_id: &str, script: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE pipeline_steps SET generated_script = ?1, status = 'running' WHERE id = ?2",
            params![script, step_id],
        )?;
        Ok(())
    }

    pub fn update_step_decision(&self, step_id: &str, decision: &str) -> Result<()> {
        let dec_val = if decision.is_empty() { None } else { Some(decision) };
        self.conn.execute(
            "UPDATE pipeline_steps SET user_decision = ?1, decided_at = CURRENT_TIMESTAMP WHERE id = ?2",
            params![dec_val, step_id],
        )?;
        Ok(())
    }

    // Memory methods for M4 milestone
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

    pub fn set_api_key_hint(&self, provider: &str, hint: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE ai_config SET api_key_hint = ?1 WHERE provider = ?2",
            params![hint, provider],
        )?;
        Ok(())
    }

    pub fn save_api_key(&self, provider: &str, key: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE ai_config SET api_key = ?1 WHERE provider = ?2",
            params![key, provider],
        )?;
        Ok(())
    }

    pub fn get_api_key(&self, provider: &str) -> Result<Option<String>> {
        let result = self.conn.query_row(
            "SELECT api_key FROM ai_config WHERE provider = ?1",
            params![provider],
            |r| r.get::<_, Option<String>>(0),
        );
        match result {
            Ok(key) => Ok(key),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(e) => Err(e),
        }
    }

    pub fn get_api_key_hint(&self, provider: &str) -> Result<String> {
        self.conn.query_row(
            "SELECT COALESCE(api_key_hint, '') FROM ai_config WHERE provider = ?1",
            params![provider],
            |r| r.get(0),
        )
    }

    pub fn set_active_provider(&self, provider: &str) -> Result<()> {
        self.conn.execute("UPDATE ai_config SET is_active = 0", [])?;
        self.conn.execute(
            "UPDATE ai_config SET is_active = 1 WHERE provider = ?1",
            params![provider],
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

    pub fn save_selected_model(&self, provider: &str, model: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE ai_config SET selected_model = ?1 WHERE provider = ?2",
            params![model, provider],
        )?;
        Ok(())
    }

    pub fn get_selected_model(&self, provider: &str) -> Result<String> {
        self.conn.query_row(
            "SELECT COALESCE(selected_model, '') FROM ai_config WHERE provider = ?1",
            params![provider],
            |r| r.get(0),
        )
    }
}
