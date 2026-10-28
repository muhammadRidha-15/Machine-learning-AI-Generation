// filepath: src/db/pipeline_steps.rs

use rusqlite::{params, OptionalExtension, Result};
use crate::models::{PlannedStep, StepParameter};
use crate::models::ProjectStep;
use super::connection::Database;

impl Database {
    pub(crate) fn create_pipeline_steps(&self, session_id: &str, steps: &[PlannedStep]) -> Result<()> {
        for step in steps {
            self.conn.execute(
                "INSERT INTO pipeline_steps (id, session_id, step_order, step_type, step_name, generated_script, status, memory_used)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'pending', ?7)",
                params![step.id, session_id, step.step_order, step.step_type, step.step_name, step.generated_script, step.memory_used],
            )?;
            if let Some(ref params_list) = step.parameters {
                self.save_step_parameters(&step.id, params_list)?;
            }
        }
        Ok(())
    }

    pub(crate) fn update_step_status(&self, step_id: &str, status: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE pipeline_steps SET status = ?1 WHERE id = ?2",
            params![status, step_id],
        )?;
        Ok(())
    }

    pub(crate) fn save_step_script(&self, step_id: &str, script: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE pipeline_steps SET generated_script = ?1, status = 'running' WHERE id = ?2",
            params![script, step_id],
        )?;
        Ok(())
    }

    pub(crate) fn save_pending_step_script(&self, step_id: &str, script: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE pipeline_steps SET generated_script = ?1 WHERE id = ?2",
            params![script, step_id],
        )?;
        Ok(())
    }

    pub(crate) fn update_step_decision(&self, step_id: &str, decision: &str) -> Result<()> {
        let dec_val = if decision.is_empty() { None } else { Some(decision) };
        self.conn.execute(
            "UPDATE pipeline_steps SET user_decision = ?1, decided_at = CURRENT_TIMESTAMP WHERE id = ?2",
            params![dec_val, step_id],
        )?;
        Ok(())
    }

    pub(crate) fn insert_step_at_position(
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

    pub(crate) fn get_step_status(&self, step_id: &str) -> Result<String> {
        self.conn.query_row(
            "SELECT status FROM pipeline_steps WHERE id = ?1",
            params![step_id],
            |r| r.get(0),
        )
    }

    pub(crate) fn get_step_status_by_type(&self, session_id: &str, step_type: &str) -> Result<Option<String>> {
        self.conn.query_row(
            "SELECT status FROM pipeline_steps WHERE session_id = ?1 AND step_type = ?2 ORDER BY step_order ASC LIMIT 1",
            params![session_id, step_type],
            |r| r.get(0),
        ).optional()
    }

    pub(crate) fn get_step_script(&self, step_id: &str) -> Result<Option<String>> {
        self.conn.query_row(
            "SELECT generated_script FROM pipeline_steps WHERE id = ?1",
            params![step_id],
            |r| r.get(0),
        )
    }

    pub(crate) fn delete_step_and_reorder(&self, session_id: &str, step_id: &str) -> Result<()> {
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

    pub(crate) fn get_session_steps(&self, session_id: &str) -> Result<Vec<PlannedStep>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, step_type, step_name, step_order, generated_script, user_decision, status, memory_used
             FROM pipeline_steps
             WHERE session_id = ?1
             ORDER BY step_order ASC",
        )?;

        let rows = stmt.query_map(params![session_id], |row| {
            let step_id: String = row.get(0)?;
            let script: Option<String> = row.get(4)?;
            let status: String = row.get(6)?;
            let params = self.get_step_parameters(&step_id).ok().filter(|p| !p.is_empty());

            Ok(PlannedStep {
                id: step_id,
                step_type: row.get(1)?,
                step_name: row.get(2)?,
                step_order: row.get(3)?,
                reason: format!("Status: {}, User decision: {:?}", status, row.get::<_, Option<String>>(5)?.unwrap_or_default()),
                user_decision: row.get(5)?,
                recommended_technique: None,
                technique_reason: None,
                generated_script: script,
                parameters: params,
                memory_used: row.get(7)?,
                columns_affected: None,
            })
        })?;

        let mut steps = Vec::new();
        for r in rows {
            steps.push(r?);
        }
        Ok(steps)
    }

    pub(crate) fn get_project_steps(&self, session_id: &str) -> Result<Vec<ProjectStep>> {
        let mut statement = self.conn.prepare(
            "SELECT id, step_type, step_name, step_order, status, user_decision, generated_script
             FROM pipeline_steps WHERE session_id = ?1 ORDER BY step_order ASC",
        )?;
        let rows = statement.query_map(params![session_id], |row| {
            let id: String = row.get(0)?;
            Ok(ProjectStep {
                parameters: self.get_step_parameters(&id).ok().filter(|items| !items.is_empty()),
                id,
                step_type: row.get(1)?,
                step_name: row.get(2)?,
                step_order: row.get(3)?,
                status: row.get(4)?,
                user_decision: row.get(5)?,
                generated_script: row.get(6)?,
            })
        })?;
        rows.collect()
    }

    pub(crate) fn restore_project_steps(&self, session_id: &str, steps: &[ProjectStep]) -> Result<()> {
        for step in steps {
            self.conn.execute(
                "INSERT INTO pipeline_steps (id, session_id, step_order, step_type, step_name, status, generated_script, user_decision)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![step.id, session_id, step.step_order, step.step_type, step.step_name, step.status, step.generated_script, step.user_decision],
            )?;
            if let Some(parameters) = &step.parameters {
                self.save_step_parameters(&step.id, parameters)?;
            }
        }
        Ok(())
    }

    pub(crate) fn get_step_order(&self, step_id: &str) -> Result<i32> {
        self.conn.query_row(
            "SELECT step_order FROM pipeline_steps WHERE id = ?1",
            params![step_id],
            |r| r.get(0),
        )
    }

    pub(crate) fn get_executed_steps_history(&self, session_id: &str, current_step_order: i32) -> Result<Vec<(String, String, String, Option<String>)>> {
        let mut stmt = self.conn.prepare(
            "SELECT step_name, step_type, status, generated_script
             FROM pipeline_steps
             WHERE session_id = ?1 AND step_order < ?2
             ORDER BY step_order ASC",
        )?;

        let rows = stmt.query_map(params![session_id, current_step_order], |row| {
            Ok((
                row.get(0)?,
                row.get(1)?,
                row.get(2)?,
                row.get(3)?,
            ))
        })?;

        let mut history = Vec::new();
        for r in rows {
            history.push(r?);
        }
        Ok(history)
    }

    pub(crate) fn save_step_parameters(&self, step_id: &str, params_list: &[StepParameter]) -> Result<()> {
        self.conn.execute("DELETE FROM step_parameters WHERE step_id = ?1", params![step_id])?;
        for p in params_list {
            let options_str = p.options.as_ref().map(|opts| serde_json::to_string(opts).unwrap_or_default());
            let val_str = serde_json::to_string(&p.value).unwrap_or_default();
            let def_str = serde_json::to_string(&p.default).unwrap_or_default();
            self.conn.execute(
                "INSERT INTO step_parameters (step_id, param_key, param_label, param_description, param_type, value, default_value, options, min_value, max_value, step_value, unit)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
                params![
                    step_id,
                    p.key,
                    p.label,
                    p.description,
                    p.param_type,
                    val_str,
                    def_str,
                    options_str,
                    p.min,
                    p.max,
                    p.step,
                    p.unit
                ],
            )?;
        }
        Ok(())
    }

    pub(crate) fn get_step_parameters(&self, step_id: &str) -> Result<Vec<StepParameter>> {
        let mut stmt = self.conn.prepare(
            "SELECT param_key, param_label, param_description, param_type, value, default_value, options, min_value, max_value, step_value, unit
             FROM step_parameters
             WHERE step_id = ?1",
        )?;

        let rows = stmt.query_map(params![step_id], |row| {
            let val_str: String = row.get(4)?;
            let def_str: String = row.get(5)?;
            let options_str: Option<String> = row.get(6)?;

            let val: serde_json::Value = serde_json::from_str(&val_str).unwrap_or(serde_json::Value::Null);
            let def: serde_json::Value = serde_json::from_str(&def_str).unwrap_or(serde_json::Value::Null);
            let options: Option<Vec<String>> = options_str.and_then(|s| serde_json::from_str(&s).ok());

            Ok(StepParameter {
                key: row.get(0)?,
                label: row.get(1)?,
                description: row.get(2)?,
                param_type: row.get(3)?,
                value: val,
                default: def,
                options,
                min: row.get(7)?,
                max: row.get(8)?,
                step: row.get(9)?,
                unit: row.get(10)?,
            })
        })?;

        let mut list = Vec::new();
        for r in rows {
            list.push(r?);
        }
        Ok(list)
    }
}
