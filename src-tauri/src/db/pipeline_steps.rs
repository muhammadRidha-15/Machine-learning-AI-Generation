// filepath: src/db/pipeline_steps.rs

use rusqlite::{params, Result};
use crate::models::PlannedStep;
use super::connection::Database;

impl Database {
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

    pub fn save_pending_step_script(&self, step_id: &str, script: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE pipeline_steps SET generated_script = ?1 WHERE id = ?2",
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

    pub fn insert_step_at_position(
        &self,
        session_id: &str,
        step: &PlannedStep,
        target_position: i32,
    ) -> Result<()> {
        self.conn.execute(
            "UPDATE pipeline_steps SET step_order = step_order + 1 WHERE session_id = ?1 AND step_order >= ?2",
            params![session_id, target_position],
        )?;

        self.conn.execute(
            "INSERT INTO pipeline_steps (id, session_id, step_order, step_type, step_name, status) VALUES (?1, ?2, ?3, ?4, ?5, 'pending')",
            params![step.id, session_id, target_position, step.step_type, step.step_name],
        )?;
        Ok(())
    }

    pub fn get_step_status(&self, step_id: &str) -> Result<String> {
        self.conn.query_row(
            "SELECT status FROM pipeline_steps WHERE id = ?1",
            params![step_id],
            |r| r.get(0),
        )
    }

    pub fn get_step_script(&self, step_id: &str) -> Result<Option<String>> {
        self.conn.query_row(
            "SELECT generated_script FROM pipeline_steps WHERE id = ?1",
            params![step_id],
            |r| r.get(0),
        )
    }

    pub fn delete_step_and_reorder(&self, session_id: &str, step_id: &str) -> Result<()> {
        let step_order: i32 = self.conn.query_row(
            "SELECT step_order FROM pipeline_steps WHERE id = ?1 AND session_id = ?2",
            params![step_id, session_id],
            |r| r.get(0),
        )?;

        self.conn.execute(
            "DELETE FROM pipeline_steps WHERE id = ?1 AND session_id = ?2",
            params![step_id, session_id],
        )?;

        self.conn.execute(
            "UPDATE pipeline_steps SET step_order = step_order - 1 WHERE session_id = ?1 AND step_order > ?2",
            params![session_id, step_order],
        )?;

        Ok(())
    }

    pub fn get_session_steps(&self, session_id: &str) -> Result<Vec<PlannedStep>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, step_type, step_name, step_order, generated_script, user_decision, status 
             FROM pipeline_steps 
             WHERE session_id = ?1 
             ORDER BY step_order ASC",
        )?;

        let rows = stmt.query_map(params![session_id], |row| {
            let script: Option<String> = row.get(4)?;
            let status: String = row.get(6)?;
            Ok(PlannedStep {
                id: row.get(0)?,
                step_type: row.get(1)?,
                step_name: row.get(2)?,
                step_order: row.get(3)?,
                reason: format!("Status: {}, User decision: {:?}", status, row.get::<_, Option<String>>(5)?.unwrap_or_default()),
                recommended_technique: None,
                technique_reason: None,
                generated_script: script,
            })
        })?;

        let mut steps = Vec::new();
        for r in rows {
            steps.push(r?);
        }
        Ok(steps)
    }
}