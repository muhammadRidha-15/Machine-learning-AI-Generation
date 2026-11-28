// filepath: src/db/pipeline_steps/provenance.rs

use rusqlite::{params, OptionalExtension, Result};
use sha2::{Digest, Sha256};

use crate::db::Database;
use crate::models::token::ProviderUsage;
use crate::models::{
    pipeline::{StepProvenance, StoredStepOrigin},
    StepParameter,
};

impl Database {
    pub(crate) fn step_generation_origin(&self, id: &str) -> Result<StoredStepOrigin> {
        self.conn.query_row(
            "SELECT render_mode, template_id, template_version, fallback_reason FROM pipeline_steps WHERE id = ?1",
            [id],
            |row| Ok(StoredStepOrigin {
                mode: row.get(0)?,
                template: row.get::<_, Option<i64>>(1)?.zip(row.get(2)?),
                fallback: row.get(3)?,
            }),
        )
    }

    pub(crate) fn step_render_mode(&self, id: &str) -> Result<Option<String>> {
        self.conn.query_row(
            "SELECT render_mode FROM pipeline_steps WHERE id = ?1",
            [id],
            |row| row.get(0),
        )
    }

    pub(crate) fn save_generated_step(
        &self,
        id: &str,
        script: Option<&str>,
        provenance: &StepProvenance,
    ) -> Result<()> {
        let (template_id, version) = provenance.template.unzip();
        let usage = provenance.usage;
        let changed = self.conn.execute(
            "UPDATE pipeline_steps SET generated_script = ?2, render_mode = ?3,
                template_id = ?4, template_version = ?5, fallback_used = ?6, fallback_reason = ?7,
                token_input = ?8, token_output = ?9, llm_calls = ?10,
                memory_used = CASE WHEN ?3 = 'template' THEN 'library' ELSE memory_used END
             WHERE id = ?1",
            params![
                id,
                script,
                provenance.mode,
                template_id,
                version,
                provenance.fallback.is_some(),
                provenance.fallback,
                usage.input.and_then(|n| i64::try_from(n).ok()),
                usage.output.and_then(|n| i64::try_from(n).ok()),
                usage.calls
            ],
        )?;
        if changed == 0 {
            return Err(rusqlite::Error::QueryReturnedNoRows);
        }
        Ok(())
    }

    pub(crate) fn completed_parameter_review(
        &self,
        id: &str,
        script: &str,
    ) -> Result<Option<Vec<usize>>> {
        let json: Option<String> = self.conn.query_row(
            "SELECT selected_ids_json FROM step_parameter_review_selections WHERE step_id = ?1 AND script_hash = ?2 AND selected_ids_json IS NOT NULL",
            params![id, review_key(script)], |row| row.get(0),
        ).optional()?;
        json.map(|text| {
            serde_json::from_str(&text).map_err(|error| {
                rusqlite::Error::FromSqlConversionFailure(
                    0,
                    rusqlite::types::Type::Text,
                    Box::new(error),
                )
            })
        })
        .transpose()
    }

    /// TICK-939 can read review usage independently of generation usage. Failed attempts
    /// accumulate with unknown tokens and are retryable until a completed result exists.
    pub(crate) fn record_parameter_review(
        &self,
        id: &str,
        script: &str,
        selected_ids: Option<&[usize]>,
        usage: ProviderUsage,
        duration_ms: i64,
    ) -> Result<()> {
        let json = selected_ids
            .map(serde_json::to_string)
            .transpose()
            .map_err(|error| rusqlite::Error::ToSqlConversionFailure(Box::new(error)))?;
        self.conn.execute(
            "INSERT INTO step_parameter_review_selections (step_id, script_hash, selected_ids_json, llm_calls, token_input, token_output, duration_ms)
             SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7 FROM pipeline_steps
             WHERE id = ?1 AND generated_script = ?8 AND render_mode = 'ai'
             ON CONFLICT(step_id, script_hash) DO UPDATE SET
                selected_ids_json = excluded.selected_ids_json,
                llm_calls = llm_calls + excluded.llm_calls,
                token_input = CASE WHEN llm_calls = 0 THEN excluded.token_input WHEN excluded.llm_calls = 0 THEN token_input ELSE token_input + excluded.token_input END,
                token_output = CASE WHEN llm_calls = 0 THEN excluded.token_output WHEN excluded.llm_calls = 0 THEN token_output ELSE token_output + excluded.token_output END,
                duration_ms = duration_ms + excluded.duration_ms
             WHERE selected_ids_json IS NULL",
            params![id, review_key(script), json, usage.calls, usage.input.and_then(|n| i64::try_from(n).ok()),
                usage.output.and_then(|n| i64::try_from(n).ok()), duration_ms, script],
        )?;
        Ok(())
    }

    pub(crate) fn save_parameters_for_executed_script(
        &self,
        id: &str,
        script: &str,
        parameters: &[StepParameter],
    ) -> Result<Option<Vec<StepParameter>>> {
        if self.get_step_script(id)?.as_deref() != Some(script) {
            return Ok(None);
        }
        let stored = self.get_step_parameters(id)?;
        let verified: Vec<_> = parameters
            .iter()
            .filter(|candidate| {
                !stored.iter().any(|current| {
                    current.key == candidate.key
                        && (current.ignored
                            || current.source
                                == crate::models::step_parameters::ParameterSource::User)
                })
            })
            .cloned()
            .collect();
        self.save_executed_step_parameters(id, &verified)
    }
}

fn review_key(script: &str) -> String {
    format!("v2:{:x}", Sha256::digest(script.as_bytes()))
}
