// filepath: src/db/pipeline_steps/provenance.rs

use rusqlite::{params, OptionalExtension, Result};
use sha2::{Digest, Sha256};

use crate::db::Database;
use crate::models::token::ProviderUsage;
use crate::models::{
    pipeline::{StepProvenance, StoredStepOrigin},
    StepParameter,
};

#[derive(Debug, Clone)]
pub(crate) struct StepGenerationSnapshot {
    generated_script: Option<String>,
    render_mode: Option<String>,
    template_id: Option<i64>,
    template_version: Option<i64>,
    fallback_used: Option<i64>,
    fallback_reason: Option<String>,
    token_input: Option<i64>,
    token_output: Option<i64>,
    llm_calls: Option<i64>,
    ast_retry_count: i64,
    memory_used: Option<String>,
}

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
                token_input = ?8, token_output = ?9, llm_calls = ?10, ast_retry_count = ?11,
                last_error = CASE WHEN ?2 IS NOT NULL THEN NULL ELSE last_error END,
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
                usage.calls,
                provenance.ast_retry_count
            ],
        )?;
        if changed == 0 {
            return Err(rusqlite::Error::QueryReturnedNoRows);
        }
        Ok(())
    }

    pub(crate) fn snapshot_step_generation(
        &self,
        id: &str,
    ) -> Result<Option<StepGenerationSnapshot>> {
        self.conn
            .query_row(
                "SELECT generated_script, render_mode, template_id, template_version,
                        fallback_used, fallback_reason, token_input, token_output,
                        llm_calls, memory_used, ast_retry_count
                 FROM pipeline_steps WHERE id = ?1",
                [id],
                |row| {
                    Ok(StepGenerationSnapshot {
                        generated_script: row.get(0)?,
                        render_mode: row.get(1)?,
                        template_id: row.get(2)?,
                        template_version: row.get(3)?,
                        fallback_used: row.get(4)?,
                        fallback_reason: row.get(5)?,
                        token_input: row.get(6)?,
                        token_output: row.get(7)?,
                        llm_calls: row.get(8)?,
                        memory_used: row.get(9)?,
                        ast_retry_count: row.get(10)?,
                    })
                },
            )
            .optional()
    }

    pub(crate) fn restore_step_generation(
        &self,
        id: &str,
        snapshot: &StepGenerationSnapshot,
    ) -> Result<()> {
        self.conn.execute(
            "UPDATE pipeline_steps SET generated_script = ?2, render_mode = ?3,
                template_id = ?4, template_version = ?5, fallback_used = ?6,
                fallback_reason = ?7, token_input = ?8, token_output = ?9,
                llm_calls = ?10, memory_used = ?11, ast_retry_count = ?12
             WHERE id = ?1",
            params![
                id,
                snapshot.generated_script,
                snapshot.render_mode,
                snapshot.template_id,
                snapshot.template_version,
                snapshot.fallback_used,
                snapshot.fallback_reason,
                snapshot.token_input,
                snapshot.token_output,
                snapshot.llm_calls,
                snapshot.memory_used,
                snapshot.ast_retry_count,
            ],
        )?;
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

/// Biaya pemeriksaan parameter satu sesi (`TICK-939`, `AC 9`), terpisah dari
/// token generasi skrip pada `pipeline_steps`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct ParameterReviewUsage {
    pub(crate) llm_calls: i64,
    /// `None` bila ada panggilan LLM yang tokennya tidak dilaporkan provider.
    pub(crate) token_input: Option<i64>,
    pub(crate) token_output: Option<i64>,
    pub(crate) duration_ms: i64,
    /// Jumlah kandidat yang lolos pemeriksaan (`json_array_length(selected_ids_json)`).
    pub(crate) candidates: i64,
}

/// Satu template yang benar-benar merender step pada sesi tertentu.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TemplateUsage {
    pub(crate) template_id: i64,
    pub(crate) template_version: i64,
    pub(crate) render_mode: Option<String>,
    pub(crate) fallback_used: bool,
    pub(crate) fallback_reason: Option<String>,
}

impl Database {
    /// Agregasi biaya pemeriksaan parameter per sesi; panggilan tanpa laporan
    /// token tetap terhitung sebagai `llm_calls` dan membuat token `NULL`.
    pub(crate) fn session_parameter_review_usage(
        &self,
        session_id: &str,
    ) -> Result<ParameterReviewUsage> {
        self.conn.query_row(
            "SELECT COALESCE(SUM(r.llm_calls), 0),
                    CASE WHEN SUM(CASE WHEN r.llm_calls > 0 AND r.token_input IS NULL
                                       THEN 1 ELSE 0 END) > 0
                         THEN NULL ELSE COALESCE(SUM(COALESCE(r.token_input, 0)), 0) END,
                    CASE WHEN SUM(CASE WHEN r.llm_calls > 0 AND r.token_output IS NULL
                                       THEN 1 ELSE 0 END) > 0
                         THEN NULL ELSE COALESCE(SUM(COALESCE(r.token_output, 0)), 0) END,
                    COALESCE(SUM(r.duration_ms), 0),
                    COALESCE(SUM(CASE WHEN json_valid(r.selected_ids_json)
                                      THEN json_array_length(r.selected_ids_json) ELSE 0 END), 0)
             FROM step_parameter_review_selections AS r
             JOIN pipeline_steps AS s ON s.id = r.step_id
             WHERE s.session_id = ?1",
            [session_id],
            |row| {
                Ok(ParameterReviewUsage {
                    llm_calls: row.get(0)?,
                    token_input: row.get(1)?,
                    token_output: row.get(2)?,
                    duration_ms: row.get(3)?,
                    candidates: row.get(4)?,
                })
            },
        )
    }

    /// Template yang benar-benar merender step pada sesi, satu baris per
    /// `(template_id, version)`. Template yang ditolak validasi/render lalu
    /// digantikan AI fallback (`render_mode = 'ai'`, `fallback_used = 1`)
    /// tidak pernah dikreditkan: skor datang dari skrip AI, bukan template.
    pub(crate) fn session_template_usage(&self, session_id: &str) -> Result<Vec<TemplateUsage>> {
        let mut stmt = self.conn.prepare(
            "SELECT template_id, template_version, MAX(render_mode),
                    MAX(COALESCE(fallback_used, 0)), MAX(fallback_reason)
             FROM pipeline_steps
             WHERE session_id = ?1 AND template_id IS NOT NULL AND template_version IS NOT NULL
               AND render_mode = 'template' AND COALESCE(fallback_used, 0) = 0
             GROUP BY template_id, template_version
             ORDER BY MIN(step_order) ASC, template_id ASC, template_version ASC",
        )?;
        let rows = stmt.query_map([session_id], |row| {
            Ok(TemplateUsage {
                template_id: row.get(0)?,
                template_version: row.get(1)?,
                render_mode: row.get(2)?,
                fallback_used: row.get(3)?,
                fallback_reason: row.get(4)?,
            })
        })?;
        rows.collect()
    }
}
