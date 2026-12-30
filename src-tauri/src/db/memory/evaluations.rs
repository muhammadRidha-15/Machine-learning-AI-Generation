// filepath: src/db/memory/evaluations.rs
//!
//! Rekaman evaluasi Experience Transfer (`DEC-042`, `DEC-051`) — append-only.
//! Status gerbang kualitas dihitung di sini agar pemanggil tidak dapat menulis
//! `'verified'` tanpa skor uji nyata yang melampaui *majority-class baseline*.

use crate::db::connection::Database;
use rusqlite::{params, Connection, Result};

pub(crate) const STATUS_VERIFIED: &str = "verified";
pub(crate) const STATUS_LOW_QUALITY: &str = "low_quality";

/// Jumlah evaluasi terakhir non-`verified` beruntun yang memicu *auto-demotion*
/// template (`DEC-051`). Tiga kegagalan berurutan dianggap bukti cukup bahwa
/// template tidak lagi layak dirender, sehingga sesi berikutnya fallback ke AI.
pub(crate) const TEMPLATE_DEMOTION_THRESHOLD: i64 = 3;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum EvaluationStatus {
    Verified,
    LowQuality,
}

impl EvaluationStatus {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Verified => STATUS_VERIFIED,
            Self::LowQuality => STATUS_LOW_QUALITY,
        }
    }

    pub(crate) fn is_verified(self) -> bool {
        self == Self::Verified
    }
}

/// Gerbang kualitas: `verified` hanya bila kedua skor terukur dan hasil model
/// melampaui baseline. Skor tidak terukur atau tidak lebih baik dicatat
/// `low_quality`; tidak ada nilai pengganti `0`/`0.01`.
pub(crate) fn classify_status(
    test_score: Option<f64>,
    baseline_score: Option<f64>,
) -> EvaluationStatus {
    match (finite(test_score), finite(baseline_score)) {
        (Some(test), Some(baseline)) if test > baseline => EvaluationStatus::Verified,
        _ => EvaluationStatus::LowQuality,
    }
}

/// Skor non-finite (`NaN`, `±Infinity`) tidak pernah disimpan ke SQLite.
fn finite(value: Option<f64>) -> Option<f64> {
    value.filter(|value| value.is_finite())
}

fn boundary_violation(message: String) -> rusqlite::Error {
    rusqlite::Error::SqliteFailure(
        rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_CONSTRAINT),
        Some(message),
    )
}

/// Satu baris append-only `experience_evaluations`.
#[derive(Debug, Clone)]
pub(crate) struct EvaluationRecord<'a> {
    pub origin: &'a str,
    pub arm: Option<&'a str>,
    pub dataset_fp: Option<&'a str>,
    pub dataset_name: Option<&'a str>,
    pub problem_type: Option<&'a str>,
    pub candidate_id: Option<&'a str>,
    pub template_id: Option<i64>,
    pub template_version: Option<i64>,
    pub render_mode: Option<&'a str>,
    pub fallback_used: bool,
    pub fallback_reason: Option<&'a str>,
    pub feature_version: Option<&'a str>,
    pub split_kind: Option<&'a str>,
    pub test_size_bucket: Option<&'a str>,
    pub cv_folds: Option<i64>,
    pub seed: Option<i64>,
    pub metric_name: Option<&'a str>,
    pub metric_direction: Option<&'a str>,
    pub cv_score: Option<f64>,
    pub test_score: Option<f64>,
    pub baseline_score: Option<f64>,
    /// Prediksi model konstan/identik dummy (`TICK-967`): paksa `low_quality`.
    pub constant_prediction: bool,
    /// `None` = token tidak teratribusi ke baris ini (bukan nol).
    pub token_input: Option<i64>,
    pub token_output: Option<i64>,
    /// `None` = jumlah panggilan tidak diketahui; `0` hanya bila memang tidak ada panggilan.
    pub llm_calls: Option<i64>,
    pub ast_retry_count: i64,
    /// Biaya pemeriksaan parameter (`TICK-939`), terpisah dari token generasi skrip.
    pub review_calls: Option<i64>,
    pub review_token_input: Option<i64>,
    pub review_token_output: Option<i64>,
    pub review_duration_ms: Option<i64>,
    pub review_candidates: Option<i64>,
}

impl EvaluationRecord<'_> {
    /// Kontrak `(origin, arm)`: sesi interaktif tidak memakai arm, benchmark wajib.
    fn validate(&self) -> Result<()> {
        match (self.origin, self.arm) {
            ("interactive", Some(_)) => Err(boundary_violation(
                "evaluasi interactive tidak boleh mengisi arm".to_string(),
            )),
            ("benchmark", None) => Err(boundary_violation(
                "evaluasi benchmark wajib mengisi arm".to_string(),
            )),
            ("interactive" | "seed" | "benchmark", _) => Ok(()),
            (other, _) => Err(boundary_violation(format!(
                "origin evaluasi tidak dikenal: {other}"
            ))),
        }
    }
}

impl Database {
    /// Menulis record evaluasi. Record tidak pernah di-UPDATE atau dihapus
    /// (dijaga trigger skema); pemanggilan ulang menambah baris baru.
    ///
    /// `INSERT` dan *auto-demotion* template berjalan dalam satu transaksi agar
    /// circuit breaker tidak pernah melihat baris yang belum tersimpan.
    pub(crate) fn record_experience_evaluation(
        &self,
        record: &EvaluationRecord<'_>,
    ) -> Result<EvaluationStatus> {
        record.validate()?;
        let test_score = finite(record.test_score);
        let baseline_score = finite(record.baseline_score);
        let status = if record.constant_prediction {
            EvaluationStatus::LowQuality
        } else {
            classify_status(test_score, baseline_score)
        };
        let tx = self.conn.unchecked_transaction()?;
        tx.execute(
            "INSERT INTO experience_evaluations
                (origin, arm, dataset_fp, dataset_name, problem_type, candidate_id,
                 template_id, template_version, render_mode, fallback_used, fallback_reason,
                 feature_version, split_kind, test_size_bucket, cv_folds, seed,
                 metric_name, metric_direction, cv_score, test_score, baseline_score, status,
                 token_input, token_output, llm_calls, ast_retry_count,
                 review_calls, review_token_input, review_token_output,
                 review_duration_ms, review_candidates)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16,
                     ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26, ?27, ?28, ?29, ?30, ?31)",
            params![
                record.origin,
                record.arm,
                record.dataset_fp,
                record.dataset_name,
                record.problem_type,
                record.candidate_id,
                record.template_id,
                record.template_version,
                record.render_mode,
                record.fallback_used,
                record.fallback_reason,
                record.feature_version,
                record.split_kind,
                record.test_size_bucket,
                record.cv_folds,
                record.seed,
                record.metric_name,
                record.metric_direction,
                finite(record.cv_score),
                test_score,
                baseline_score,
                status.as_str(),
                record.token_input,
                record.token_output,
                record.llm_calls,
                record.ast_retry_count,
                record.review_calls,
                record.review_token_input,
                record.review_token_output,
                record.review_duration_ms,
                record.review_candidates,
            ],
        )?;
        if !status.is_verified() {
            if let (Some(template_id), Some(version)) = (record.template_id, record.template_version)
            {
                self.demote_template_after_repeated_failures(&tx, template_id, version)?;
            }
        }
        tx.commit()?;

        Ok(status)
    }

    /// *Circuit breaker* (`DEC-051`): template **aktif** di-`superseded` bila
    /// `TEMPLATE_DEMOTION_THRESHOLD` evaluasi terakhirnya beruntun non-`verified`,
    /// sehingga retrieval berikutnya jatuh ke AI (`no_match`).
    fn demote_template_after_repeated_failures(
        &self,
        conn: &Connection,
        template_id: i64,
        template_version: i64,
    ) -> Result<()> {
        let (total, verified) = conn.query_row(
            "SELECT COUNT(*),
                    COALESCE(SUM(CASE WHEN status = 'verified' THEN 1 ELSE 0 END), 0)
             FROM (SELECT status FROM experience_evaluations
                   WHERE template_id = ?1 AND template_version = ?2
                   ORDER BY id DESC LIMIT ?3)",
            params![template_id, template_version, TEMPLATE_DEMOTION_THRESHOLD],
            |row| Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?)),
        )?;
        if total < TEMPLATE_DEMOTION_THRESHOLD || verified > 0 {
            return Ok(());
        }
        crate::db::memory::templates::supersede_template_on(conn, template_id, template_version)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests;
