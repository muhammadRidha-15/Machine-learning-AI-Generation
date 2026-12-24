// filepath: src/db/pipeline_steps.rs

use rusqlite::{params, OptionalExtension, Result};
use crate::models::{PlannedStep, StepParameter};
use crate::models::ProjectStep;
use super::connection::Database;
use crate::models::step_parameters::{parameter_policy, validate_step_parameters, ParameterPolicy, ParameterSource};

pub(crate) mod provenance;

pub(super) fn insert_step_parameters(conn: &rusqlite::Connection, step_id: &str, parameters: &[StepParameter]) -> Result<()> {
    for p in parameters {
        let encode_error = |e| rusqlite::Error::ToSqlConversionFailure(Box::new(e));
        let value = serde_json::to_string(&p.value).map_err(encode_error)?;
        let default = serde_json::to_string(&p.default).map_err(encode_error)?;
        let options = p.options.as_ref().map(serde_json::to_string).transpose().map_err(encode_error)?;
        conn.execute(
            "INSERT INTO step_parameters (step_id, param_key, param_label, param_description, param_type, value, default_value, options, min_value, max_value, step_value, unit, source, ignored)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
            params![step_id, p.key, p.label, p.description, p.param_type, value, default, options, p.min, p.max, p.step, p.unit, p.source.as_str(), p.ignored],
        )?;
    }
    Ok(())
}

fn validate_for_db(step_type: &str, parameters: &[StepParameter]) -> Result<()> {
    validate_step_parameters(step_type, parameters).map_err(|error| {
        rusqlite::Error::ToSqlConversionFailure(std::io::Error::new(std::io::ErrorKind::InvalidInput, error).into())
    })
}

fn read_json<T: serde::de::DeserializeOwned>(value: &str, column: usize) -> Result<T> {
    serde_json::from_str(value).map_err(|error| {
        rusqlite::Error::FromSqlConversionFailure(column, rusqlite::types::Type::Text, Box::new(error))
    })
}

/// Status + skrip + output JSON terakhir dari satu `step_type` pada sebuah sesi.
pub(crate) struct StepExecutionSummary {
    pub status: String,
    pub generated_script: Option<String>,
    pub execution_output: Option<serde_json::Value>,
}

impl Database {
    /// Menyimpan ringkasan JSON evaluasi pada `pipeline_steps.execution_output` untuk gerbang kualitas.
    pub(crate) fn save_step_execution_output(
        &self,
        step_id: &str,
        output: &serde_json::Value,
    ) -> Result<()> {
        let encoded = serde_json::to_string(output)
            .map_err(|e| rusqlite::Error::ToSqlConversionFailure(Box::new(e)))?;
        self.conn.execute(
            "UPDATE pipeline_steps SET execution_output = ?1 WHERE id = ?2",
            params![encoded, step_id],
        )?;
        Ok(())
    }

    /// Membaca status dan `execution_output` step berdasarkan `step_type` kanonik pada sesi tertentu.
    pub(crate) fn get_step_execution_summary_by_type(
        &self,
        session_id: &str,
        step_type: &str,
    ) -> Result<Option<StepExecutionSummary>> {
        let mut stmt = self.conn.prepare(
            "SELECT status, generated_script, execution_output, step_type
             FROM pipeline_steps
             WHERE session_id = ?1
             ORDER BY step_order DESC",
        )?;
        let target = crate::workspace::step_catalog::canonicalize_step_type(step_type);
        let rows = stmt.query_map(params![session_id], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, Option<String>>(1)?,
                row.get::<_, Option<String>>(2)?,
                row.get::<_, String>(3)?,
            ))
        })?;
        for row in rows {
            let (status, script, raw_output, raw_type) = row?;
            if crate::workspace::step_catalog::canonicalize_step_type(&raw_type) == target {
                let parsed = raw_output
                    .as_deref()
                    .and_then(|raw| serde_json::from_str::<serde_json::Value>(raw).ok());
                return Ok(Some(StepExecutionSummary {
                    status,
                    generated_script: script,
                    execution_output: parsed,
                }));
            }
        }
        Ok(None)
    }
}

impl Database {
    pub(crate) fn create_pipeline_steps(&self, session_id: &str, steps: &[PlannedStep]) -> Result<()> {
        for step in steps {
            self.conn.execute(
                "INSERT INTO pipeline_steps (id, session_id, step_order, step_type, step_name, generated_script, status, memory_used, reason, technique_reason, recommended_technique)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'pending', ?7, ?8, ?9, ?10)",
                params![step.id, session_id, step.step_order, step.step_type, step.step_name, step.generated_script, step.memory_used, step.reason, step.technique_reason, step.recommended_technique],
            )?;
            if let Some(ref params_list) = step.parameters {
                if parameter_policy(&step.step_type) != ParameterPolicy::None {
                    validate_for_db(&step.step_type, params_list)?;
                    insert_step_parameters(&self.conn, &step.id, params_list)?;
                }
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

    pub(crate) fn invalidate_steps_after(&self, session_id: &str, order: i32) -> Result<()> {
        let tx = self.conn.unchecked_transaction()?;
        tx.execute(
            "UPDATE pipeline_steps SET status = 'pending', user_decision = NULL, decided_at = NULL
             WHERE session_id = ?1 AND step_order > ?2 AND status != 'skipped'
               AND user_decision IS NOT 'skipped'",
            params![session_id, order],
        )?;
        tx.execute(
            "UPDATE sessions SET final_accuracy = NULL, export_path = NULL, artifacts_invalidated = 1 WHERE id = ?1",
            [session_id],
        )?;
        tx.commit()
    }

    #[cfg(test)]
    pub(crate) fn save_step_script(&self, step_id: &str, script: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE pipeline_steps SET generated_script = ?1, status = 'running' WHERE id = ?2",
            params![script, step_id],
        )?;
        Ok(())
    }

    pub(crate) fn save_pending_step_script(&self, step_id: &str, script: &str) -> Result<()> {
        self.save_replacement_script(step_id, script, None)
    }

    pub(crate) fn save_user_step_script(&self, step_id: &str, script: &str) -> Result<()> {
        self.save_replacement_script(step_id, script, Some("user_edit"))
    }

    /// TICK-951: simpan kode chat yang sudah lolos AST sebagai `user_edit` + `pending`
    /// dalam satu transaksi atomik, membersihkan provenance dan status gagal lama.
    pub(crate) fn save_applied_chat_user_step_script(
        &self,
        step_id: &str,
        script: &str,
    ) -> Result<()> {
        let tx = self.conn.unchecked_transaction()?;
        let changed = tx.execute(
            "UPDATE pipeline_steps SET generated_script = ?2,
                render_mode = 'user_edit', template_id = NULL, template_version = NULL,
                fallback_used = 0, fallback_reason = NULL, token_input = NULL,
                token_output = NULL, llm_calls = 0, ast_retry_count = 0,
                memory_used = CASE WHEN render_mode = 'template' THEN NULL ELSE memory_used END,
                status = 'pending', last_error = NULL, runtime_summary = NULL,
                execution_output = NULL, user_decision = NULL, decided_at = NULL
             WHERE id = ?1",
            params![step_id, script],
        )?;
        if changed == 0 {
            return Err(rusqlite::Error::QueryReturnedNoRows);
        }
        tx.commit()?;
        Ok(())
    }

    fn save_replacement_script(&self, step_id: &str, script: &str, mode: Option<&str>) -> Result<()> {
        self.conn.execute(
            "UPDATE pipeline_steps SET generated_script = ?1,
                render_mode = ?3, template_id = NULL, template_version = NULL,
                fallback_used = 0, fallback_reason = NULL, token_input = NULL,
                token_output = NULL, llm_calls = 0, ast_retry_count = 0,
                memory_used = CASE WHEN render_mode = 'template' THEN NULL ELSE memory_used END
             WHERE id = ?2 AND generated_script IS NOT ?1",
            params![script, step_id, mode],
        )?;
        Ok(())
    }

    /// Total token generasi level sesi dari provenance provider per step.
    ///
    /// `None` berarti ada panggilan LLM yang tokennya tidak dilaporkan provider
    /// (bukan nol). `0` hanya sah bila pipeline benar-benar tidak memanggil LLM;
    /// sesi tanpa step mengembalikan `0` (bukan `NULL`).
    pub(crate) fn session_ast_retry_count(&self, session_id: &str) -> Result<i64> {
        self.conn.query_row(
            "SELECT COALESCE(SUM(COALESCE(ast_retry_count, 0)), 0)
             FROM pipeline_steps WHERE session_id = ?1",
            [session_id],
            |row| row.get(0),
        )
    }

    pub(crate) fn session_generation_usage(
        &self,
        session_id: &str,
    ) -> Result<(i64, Option<i64>, Option<i64>)> {
        self.conn.query_row(
            "SELECT COALESCE(SUM(COALESCE(llm_calls, 0)), 0),
                    CASE WHEN SUM(CASE WHEN COALESCE(llm_calls, 0) > 0 AND token_input IS NULL
                                       THEN 1 ELSE 0 END) > 0
                         THEN NULL ELSE COALESCE(SUM(COALESCE(token_input, 0)), 0) END,
                    CASE WHEN SUM(CASE WHEN COALESCE(llm_calls, 0) > 0 AND token_output IS NULL
                                       THEN 1 ELSE 0 END) > 0
                         THEN NULL ELSE COALESCE(SUM(COALESCE(token_output, 0)), 0) END
             FROM pipeline_steps WHERE session_id = ?1",
            params![session_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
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
            "INSERT INTO pipeline_steps (id, session_id, step_order, step_type, step_name, status, reason, technique_reason, recommended_technique) VALUES (?1, ?2, ?3, ?4, ?5, 'pending', ?6, ?7, ?8)",
            params![step.id, session_id, target_position, step.step_type, step.step_name, step.reason, step.technique_reason, step.recommended_technique],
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

    pub(crate) fn get_step_status_and_type(&self, step_id: &str) -> Result<(String, String)> {
        self.conn.query_row(
            "SELECT status, step_type FROM pipeline_steps WHERE id = ?1",
            params![step_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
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

    /// Store the runtime summary from a successful step and clear the failure tail.
    /// A missing or non-object summary clears the stored summary instead of keeping stale data.
    pub(crate) fn save_step_runtime_summary(
        &self,
        step_id: &str,
        summary: Option<&serde_json::Value>,
    ) -> Result<()> {
        let encoded = match summary.filter(|value| value.is_object()) {
            Some(value) => Some(serde_json::to_string(value).map_err(|error| {
                rusqlite::Error::ToSqlConversionFailure(Box::new(error))
            })?),
            None => None,
        };
        self.conn.execute(
            "UPDATE pipeline_steps SET runtime_summary = ?1, last_error = NULL WHERE id = ?2",
            params![encoded, step_id],
        )?;
        Ok(())
    }

    /// Store the tail of the failure stderr. A failed step has no valid runtime state.
    pub(crate) fn save_step_last_error(&self, step_id: &str, error: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE pipeline_steps SET last_error = ?1, runtime_summary = NULL WHERE id = ?2",
            params![error, step_id],
        )?;
        Ok(())
    }

    pub(crate) fn get_step_runtime_summary(&self, step_id: &str) -> Result<Option<serde_json::Value>> {
        let raw: Option<String> = self.conn.query_row(
            "SELECT runtime_summary FROM pipeline_steps WHERE id = ?1",
            params![step_id],
            |row| row.get(0),
        )?;
        raw.as_deref().map(|value| read_json(value, 0)).transpose()
    }

    pub(crate) fn get_step_last_error(&self, step_id: &str) -> Result<Option<String>> {
        self.conn.query_row(
            "SELECT last_error FROM pipeline_steps WHERE id = ?1",
            params![step_id],
            |row| row.get(0),
        )
    }

    /// `(step_type, render_mode, session_id)` satu step; `None` bila step tidak ditemukan.
    pub(crate) fn get_step_apply_target(
        &self,
        step_id: &str,
    ) -> Result<Option<(String, Option<String>, Option<String>)>> {
        self.conn
            .query_row(
                "SELECT step_type, render_mode, session_id FROM pipeline_steps WHERE id = ?1",
                params![step_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .optional()
    }

    /// `(step_type, render_mode, session_id, status)` untuk validasi target step chat manual.
    pub(crate) fn get_step_chat_target(
        &self,
        step_id: &str,
    ) -> Result<Option<(String, Option<String>, Option<String>, String)>> {
        self.conn
            .query_row(
                "SELECT step_type, render_mode, session_id, status FROM pipeline_steps WHERE id = ?1",
                params![step_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )
            .optional()
    }

    pub(crate) fn delete_step_and_reorder(&self, session_id: &str, step_id: &str) -> Result<()> {
        let tx = self.conn.unchecked_transaction()?;
        let step_order: i32 = tx.query_row(
            "SELECT step_order FROM pipeline_steps WHERE id = ?1 AND session_id = ?2",
            params![step_id, session_id],
            |r| r.get(0),
        )?;

        tx.execute(
            "DELETE FROM pipeline_steps WHERE id = ?1 AND session_id = ?2",
            params![step_id, session_id],
        )?;

        tx.execute(
            "UPDATE pipeline_steps SET step_order = step_order - 1 WHERE session_id = ?1 AND step_order > ?2",
            params![session_id, step_order],
        )?;

        tx.commit()
    }

    pub(crate) fn get_session_steps(&self, session_id: &str) -> Result<Vec<PlannedStep>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, step_type, step_name, step_order, generated_script, user_decision, memory_used, reason, technique_reason, recommended_technique
             FROM pipeline_steps
             WHERE session_id = ?1
             ORDER BY step_order ASC",
        )?;

        let rows = stmt.query_map(params![session_id], |row| {
            let step_id: String = row.get(0)?;
            let script: Option<String> = row.get(4)?;
            let params = self.get_step_parameters(&step_id).ok().filter(|p| !p.is_empty());

            Ok(PlannedStep {
                id: step_id,
                step_type: row.get(1)?,
                step_name: row.get(2)?,
                step_order: row.get(3)?,
                reason: row.get::<_, Option<String>>(7)?.unwrap_or_default(),
                user_decision: row.get(5)?,
                recommended_technique: row.get(9)?,
                technique_reason: row.get(8)?,
                generated_script: script,
                parameters: params,
                memory_used: row.get(6)?,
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
            "SELECT id, step_type, step_name, step_order, status, user_decision, generated_script, reason, technique_reason, recommended_technique, render_mode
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
                reason: row.get(7)?,
                technique_reason: row.get(8)?,
                recommended_technique: row.get(9)?,
                render_mode: row.get(10)?,
            })
        })?;
        rows.collect()
    }

    pub(crate) fn get_step_order(&self, step_id: &str) -> Result<i32> {
        self.conn.query_row(
            "SELECT step_order FROM pipeline_steps WHERE id = ?1",
            params![step_id],
            |r| r.get(0),
        )
    }

    pub(crate) fn get_executed_steps_history(&self, session_id: &str, current_step_order: i32) -> Result<Vec<(String, String, String, Option<String>, Option<String>)>> {
        let mut stmt = self.conn.prepare(
            "SELECT step_name, step_type, status, generated_script, runtime_summary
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
                row.get(4)?,
            ))
        })?;

        let mut history = Vec::new();
        for r in rows {
            history.push(r?);
        }
        Ok(history)
    }

    pub(crate) fn get_parameter_policy(&self, step_id: &str) -> Result<ParameterPolicy> {
        Ok(parameter_policy(&self.step_type_for(step_id)?))
    }

    fn step_type_for(&self, step_id: &str) -> Result<String> {
        let step_type: Option<String> = self
            .conn
            .query_row("SELECT step_type FROM pipeline_steps WHERE id = ?1", [step_id], |row| row.get(0))
            .optional()?;
        Ok(step_type.unwrap_or_default())
    }

    fn replace_step_parameters(&self, step_id: &str, parameters: &[StepParameter], keep_unlisted: bool) -> Result<Vec<StepParameter>> {
        validate_for_db(&self.step_type_for(step_id)?, parameters)?;
        let stored = self.get_step_parameters(step_id)?;
        let mut replacement = parameters.to_vec();
        for p in &mut replacement {
            if let Some(old) = stored.iter().find(|old| old.key == p.key && old.value == p.value) {
                p.source = old.source;
                p.ignored = old.ignored;
            }
        }
        if keep_unlisted {
            replacement.extend(stored.into_iter().filter(|old| !parameters.iter().any(|p| p.key == old.key)));
        }
        self.conn.execute("DELETE FROM step_parameters WHERE step_id = ?1", [step_id])?;
        insert_step_parameters(&self.conn, step_id, &replacement)?;
        Ok(replacement)
    }

    pub(crate) fn save_executed_step_parameters(&self, step_id: &str, parameters: &[StepParameter]) -> Result<Option<Vec<StepParameter>>> {
        if parameters.is_empty() || self.get_parameter_policy(step_id)? == ParameterPolicy::None {
            return Ok(None);
        }
        let tx = self.conn.unchecked_transaction()?;
        let saved = self.replace_step_parameters(step_id, parameters, true)?;
        tx.commit()?;
        Ok(Some(saved))
    }

    pub(crate) fn save_regenerated_step(&self, step_id: &str, script: &str, parameters: Option<&[StepParameter]>) -> Result<Option<Vec<StepParameter>>> {
        let tx = self.conn.unchecked_transaction()?;
        let saved = match parameters {
            Some(params) if self.get_parameter_policy(step_id)? != ParameterPolicy::None => {
                Some(self.replace_step_parameters(step_id, params, false)?)
            }
            _ => None,
        };
        self.save_pending_step_script(step_id, script)?;
        self.update_step_status(step_id, "pending")?;
        tx.commit()?;
        Ok(saved)
    }

    pub(crate) fn get_step_parameters(&self, step_id: &str) -> Result<Vec<StepParameter>> {
        let mut stmt = self.conn.prepare(
            "SELECT param_key, param_label, param_description, param_type, value, default_value, options, min_value, max_value, step_value, unit, source, ignored
             FROM step_parameters
             WHERE step_id = ?1",
        )?;

        let rows = stmt.query_map(params![step_id], |row| {
            let val_str: String = row.get(4)?;
            let def_str: String = row.get(5)?;
            let options_str: Option<String> = row.get(6)?;

            let val = read_json(&val_str, 4)?;
            let def = read_json(&def_str, 5)?;
            let options = options_str.as_deref().map(|value| read_json(value, 6)).transpose()?;
            let source = match row.get::<_, String>(11)?.as_str() {
                "ai" => ParameterSource::Ai,
                "user" => ParameterSource::User,
                "script" => ParameterSource::Script,
                "template" => ParameterSource::Template,
                _ => return Err(rusqlite::Error::InvalidQuery),
            };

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
                source,
                ignored: row.get(12)?,
            })
        })?;

        let mut list = Vec::new();
        for r in rows {
            list.push(r?);
        }
        Ok(list)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Database;
    use std::path::Path;

    fn db() -> Database {
        let db = Database::open(Path::new(":memory:")).expect("open in-memory db");
        db.conn
            .execute_batch("PRAGMA foreign_keys = OFF;")
            .expect("disable foreign keys");
        db
    }

    fn step(db: &Database, id: &str, calls: i64, input: Option<i64>, output: Option<i64>) {
        db.conn
            .execute(
                "INSERT INTO pipeline_steps (id, session_id, step_type, token_input, token_output, llm_calls)
                 VALUES (?1, 's1', 'preprocessing', ?2, ?3, ?4)",
                params![id, input, output, calls],
            )
            .expect("insert step");
    }

    #[test]
    fn replacement_resets_ast_retry_and_session_sums_retries() {
        let db = db();
        step(&db, "a", 3, Some(30), Some(9));
        db.conn
            .execute(
                "UPDATE pipeline_steps
                 SET generated_script = 'old', render_mode = 'ai', ast_retry_count = 4
                 WHERE id = 'a'",
                [],
            )
            .expect("seed retry");
        assert_eq!(db.session_ast_retry_count("s1").expect("retries"), 4);

        db.save_user_step_script("a", "new").expect("replace script");
        let stored: (Option<String>, Option<String>, i64, i64, Option<i64>, Option<i64>) = db
            .conn
            .query_row(
                "SELECT generated_script, render_mode, llm_calls, ast_retry_count,
                        token_input, token_output
                 FROM pipeline_steps WHERE id = 'a'",
                [],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                        row.get(5)?,
                    ))
                },
            )
            .expect("read replaced step");
        assert_eq!(
            stored,
            (Some("new".into()), Some("user_edit".into()), 0, 0, None, None)
        );
        assert_eq!(db.session_ast_retry_count("s1").expect("retries"), 0);
    }

    #[test]
    fn session_usage_sums_real_provider_tokens() {
        let db = db();
        step(&db, "a", 1, Some(100), Some(50));
        step(&db, "b", 2, Some(300), Some(80));

        assert_eq!(
            db.session_generation_usage("s1").expect("usage"),
            (3, Some(400), Some(130))
        );
    }

    #[test]
    fn session_usage_is_zero_only_without_llm_calls() {
        let db = db();
        step(&db, "template", 0, Some(0), Some(0));

        assert_eq!(
            db.session_generation_usage("s1").expect("usage"),
            (0, Some(0), Some(0))
        );
    }

    #[test]
    fn session_usage_propagates_unknown_provider_tokens_as_null() {
        let db = db();
        step(&db, "known", 1, Some(100), Some(50));
        step(&db, "unknown", 1, None, None);

        assert_eq!(
            db.session_generation_usage("s1").expect("usage"),
            (2, None, None)
        );
    }

    #[test]
    fn session_usage_of_a_session_without_steps_is_zero_not_null() {
        let db = db();

        assert_eq!(
            db.session_generation_usage("s1").expect("usage"),
            (0, Some(0), Some(0))
        );
    }

    #[test]
    fn session_usage_ignores_pending_steps_and_keeps_partial_tokens_visible() {
        let db = db();
        db.conn
            .execute(
                "INSERT INTO pipeline_steps (id, session_id, step_type) VALUES ('pending', 's1', 'scaling')",
                [],
            )
            .expect("insert pending step");
        assert_eq!(
            db.session_generation_usage("s1").expect("usage"),
            (0, Some(0), Some(0)),
            "step pending (llm_calls NULL) belum memanggil LLM"
        );

        db.conn
            .execute(
                "INSERT INTO pipeline_steps (id, session_id, step_type, token_input, token_output, llm_calls)
                 VALUES ('partial', 's1', 'training', 100, NULL, 1)",
                [],
            )
            .expect("insert partial step");
        assert_eq!(
            db.session_generation_usage("s1").expect("usage"),
            (1, Some(100), None),
            "token keluar yang tidak dilaporkan tetap NULL"
        );
    }

    #[test]
    fn applied_chat_script_resets_provenance_and_clears_failure_atomically() {
        let db = db();
        db.conn
            .execute(
                "INSERT INTO pipeline_steps (id, session_id, step_order, step_type, step_name, status,
                    generated_script, render_mode, last_error, runtime_summary, execution_output,
                    user_decision, decided_at, template_id, template_version, fallback_used,
                    fallback_reason, token_input, token_output, llm_calls, ast_retry_count, memory_used)
                 VALUES ('x', 's1', 1, 'scaling', 'Step', 'failed', 'same()', 'ai',
                    'KeyError: x', '{\"row\":1}', '{\"ok\":true}', 'approved', CURRENT_TIMESTAMP,
                    3, 4, 1, 'fallback', 10, 20, 2, 3, 'keep')",
                [],
            )
            .expect("seed step");
        db.save_applied_chat_user_step_script("x", "same()")
            .expect("identical script still applies");
        let stored = db
            .conn
            .query_row(
                "SELECT generated_script, render_mode, status, last_error, runtime_summary,
                        execution_output, user_decision, decided_at, template_id,
                        template_version, fallback_used, fallback_reason, token_input,
                        token_output, llm_calls, ast_retry_count, memory_used
                 FROM pipeline_steps WHERE id = 'x'",
                [],
                |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, Option<String>>(1)?,
                        row.get::<_, String>(2)?,
                        row.get::<_, Option<String>>(3)?,
                        row.get::<_, Option<String>>(4)?,
                        row.get::<_, Option<String>>(5)?,
                        row.get::<_, Option<String>>(6)?,
                        row.get::<_, Option<String>>(7)?,
                        row.get::<_, Option<i64>>(8)?,
                        row.get::<_, Option<i64>>(9)?,
                        row.get::<_, Option<i64>>(10)?,
                        row.get::<_, Option<String>>(11)?,
                        row.get::<_, Option<i64>>(12)?,
                        row.get::<_, Option<i64>>(13)?,
                        row.get::<_, Option<i64>>(14)?,
                        row.get::<_, Option<i64>>(15)?,
                        row.get::<_, Option<String>>(16)?,
                    ))
                },
            )
            .expect("read applied step");
        assert_eq!(stored.0, "same()");
        assert_eq!(stored.1.as_deref(), Some("user_edit"));
        assert_eq!(stored.2, "pending");
        assert_eq!(stored.3, None, "last_error cleared");
        assert_eq!(stored.4, None, "runtime_summary cleared");
        assert_eq!(stored.5, None, "execution_output cleared");
        assert_eq!(stored.6, None, "user_decision cleared");
        assert_eq!(stored.7, None, "decided_at cleared");
        assert_eq!(stored.8, None, "template_id cleared");
        assert_eq!(stored.9, None, "template_version cleared");
        assert_eq!(stored.10, Some(0), "fallback_used reset");
        assert_eq!(stored.11, None, "fallback_reason cleared");
        assert_eq!(stored.12, None, "token_input cleared");
        assert_eq!(stored.13, None, "token_output cleared");
        assert_eq!(stored.14, Some(0), "llm_calls reset");
        assert_eq!(stored.15, Some(0), "ast_retry_count reset");
        assert_eq!(stored.16.as_deref(), Some("keep"), "memory_used preserved");

        assert!(
            db.save_applied_chat_user_step_script("missing", "x = 1")
                .is_err(),
            "missing step returns error"
        );
    }

    #[test]
    fn delete_step_reorders_remaining_steps_atomically() {
        let db = db();
        db.conn
            .execute_batch(
                "INSERT INTO pipeline_steps (id, session_id, step_order, step_type, step_name, status)
                 VALUES ('a', 's1', 1, 'load_data', 'Load', 'success'),
                        ('b', 's1', 2, 'drop_columns', 'Drop', 'failed'),
                        ('c', 's1', 3, 'scaling', 'Scale', 'pending');",
            )
            .expect("seed steps");

        db.delete_step_and_reorder("s1", "b").expect("delete failed step");

        let remaining: Vec<(String, i32)> = db
            .conn
            .prepare("SELECT id, step_order FROM pipeline_steps WHERE session_id = 's1' ORDER BY step_order")
            .unwrap()
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
            .unwrap()
            .collect::<Result<Vec<_>>>()
            .unwrap();
        assert_eq!(remaining, vec![("a".into(), 1), ("c".into(), 2)]);
        assert!(db.delete_step_and_reorder("s1", "missing").is_err());
    }

    #[test]
    fn project_steps_include_render_mode_when_present() {
        let db = db();
        db.conn
            .execute_batch(
                "INSERT INTO pipeline_steps (id, session_id, step_order, step_type, step_name, status, render_mode)
                 VALUES ('a', 's1', 1, 'scaling', 'AI step', 'success', 'user_edit'),
                        ('b', 's1', 2, 'encoding', 'Template step', 'pending', 'template'),
                        ('c', 's1', 3, 'training', 'Legacy step', 'pending', NULL);",
            )
            .expect("seed steps");
        let steps = db.get_project_steps("s1").expect("project steps");
        let modes: Vec<Option<&str>> = steps
            .iter()
            .map(|step| step.render_mode.as_deref())
            .collect();
        assert_eq!(modes, vec![Some("user_edit"), Some("template"), None]);
    }
}
