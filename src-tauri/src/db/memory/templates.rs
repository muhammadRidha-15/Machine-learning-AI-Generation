// filepath: src/db/memory/templates.rs

use crate::db::connection::Database;
use rusqlite::{params, Connection, OptionalExtension, Result, Row, TransactionBehavior};
use sha2::{Digest, Sha256};

#[derive(Debug, PartialEq)]
pub(crate) struct PipelineTemplate {
    pub id: i64,
    pub step_type: String,
    pub version: i64,
    pub status: String,
    pub code_template: String,
    pub params_schema: String,
    pub capabilities: String,
    pub fingerprint: String,
    pub created_at: Option<String>,
    pub activated_at: Option<String>,
}

fn map_template(row: &Row<'_>) -> Result<PipelineTemplate> {
    Ok(PipelineTemplate {
        id: row.get(0)?,
        step_type: row.get(1)?,
        version: row.get(2)?,
        status: row.get(3)?,
        code_template: row.get(4)?,
        params_schema: row.get(5)?,
        capabilities: row.get(6)?,
        fingerprint: row.get(7)?,
        created_at: row.get(8)?,
        activated_at: row.get(9)?,
    })
}

const COLUMNS: &str = "id, step_type, version, status, code_template, params_schema, capabilities, fingerprint, created_at, activated_at";

/// Kandidat aktif diranking dengan agregat lintas evaluasi `'verified'`
/// (`AVG(test_score)`), bukan satu skor kebetulan tertinggi. Template tanpa
/// evaluasi `'verified'` (mis. hanya `'low_quality'`) tidak pernah dipilih.
///
/// Evaluasi di-join langsung ke template (bukan lewat CTE terpisah) supaya
/// SQLite memakai `idx_experience_template_version` sebagai `SEARCH`, bukan
/// `SCAN` penuh atas `experience_evaluations`.
const FIND_STEP_TEMPLATE: &str = "
    WITH active AS (
        SELECT id, version, capabilities FROM pipeline_templates
        WHERE step_type IN (SELECT value FROM json_each(?1)) AND status = 'active'
    ), best AS (
        SELECT t.id, t.version
        FROM active AS t
        JOIN experience_evaluations AS e
          ON e.template_id = t.id AND e.template_version = t.version
        WHERE e.status = 'verified' AND e.problem_type = ?2 AND e.feature_version = ?3
          AND trim(?2) <> '' AND trim(?3) <> ''
          AND e.test_score BETWEEN -?5 AND ?5
          AND CASE
              WHEN NOT json_valid(t.capabilities) THEN 0
              WHEN json_type(t.capabilities) <> 'array' THEN 0
              ELSE NOT EXISTS (
                  SELECT 1 FROM json_each(t.capabilities) AS required
                  WHERE required.type <> 'text' OR trim(required.value) = '' OR NOT EXISTS (
                      SELECT 1 FROM json_each(?4) AS available WHERE available.value = required.value
                  )
              )
          END
        GROUP BY t.id, t.version
        ORDER BY AVG(e.test_score) DESC, t.version DESC, t.id ASC
        LIMIT 1
    )
    SELECT (SELECT id FROM best), (SELECT version FROM best), EXISTS (SELECT 1 FROM active)";

/// Satu-satunya sumber SQL demotion template. Dipakai di luar `Database` (mis.
/// di dalam transaksi `experience_evaluations`) supaya klausa `status = 'active'`
/// tidak diduplikasi dan tidak bisa menyimpang.
pub(crate) fn supersede_template_on(
    conn: &Connection,
    id: i64,
    version: i64,
) -> Result<usize> {
    conn.execute(
        "UPDATE pipeline_templates SET status = 'superseded'
         WHERE id = ?1 AND version = ?2 AND status = 'active'",
        params![id, version],
    )
}

impl Database {
    pub(crate) fn insert_template(
        &self,
        step_type: &str,
        code: &str,
        schema: &str,
        capabilities: &str,
    ) -> Result<PipelineTemplate> {
        let mut hash = Sha256::new();
        for part in [code, schema, capabilities] {
            hash.update((part.len() as u64).to_be_bytes());
            hash.update(part.as_bytes());
        }
        let fingerprint = format!("{:x}", hash.finalize());
        let tx = self.conn.unchecked_transaction()?;
        tx.execute(
            "INSERT INTO pipeline_templates (step_type, version, status, code_template, params_schema, capabilities, fingerprint)
             SELECT ?1, COALESCE(MAX(version), 0) + 1, 'draft', ?2, ?3, ?4, ?5 FROM pipeline_templates WHERE step_type = ?1",
            params![step_type, code, schema, capabilities, fingerprint],
        )?;
        let id = tx.last_insert_rowid();
        let template = tx.query_row(
            &format!("SELECT {COLUMNS} FROM pipeline_templates WHERE id = ?1"),
            [id],
            map_template,
        )?;
        tx.commit()?;
        Ok(template)
    }

    pub(crate) fn activate_template(&self, id: i64, version: i64) -> Result<()> {
        let tx = rusqlite::Transaction::new_unchecked(&self.conn, TransactionBehavior::Immediate)?;
        let step_type: String = tx.query_row(
            "SELECT step_type FROM pipeline_templates WHERE id = ?1 AND version = ?2",
            params![id, version],
            |row| row.get(0),
        )?;
        tx.execute("UPDATE pipeline_templates SET status = 'superseded' WHERE step_type = ?1 AND status = 'active' AND id != ?2", params![step_type, id])?;
        tx.execute("UPDATE pipeline_templates SET status = 'active', activated_at = CURRENT_TIMESTAMP WHERE id = ?1 AND version = ?2 AND status != 'active'", params![id, version])?;
        tx.commit()
    }

    /// Hanya template `'active'` yang bisa di-`superseded` (`DEC-051`).
    pub(crate) fn supersede_template(&self, id: i64, version: i64) -> Result<()> {
        if supersede_template_on(&self.conn, id, version)? == 0 {
            return Err(rusqlite::Error::QueryReturnedNoRows);
        }
        Ok(())
    }

    pub(crate) fn get_active_template(&self, step_type: &str) -> Result<Option<PipelineTemplate>> {
        self.conn.query_row(&format!("SELECT {COLUMNS} FROM pipeline_templates WHERE step_type = ?1 AND status = 'active'"), [step_type], map_template).optional()
    }

    pub(crate) fn find_step_template(
        &self,
        step_type: &str,
        problem_type: &str,
        feature_version: &str,
        available_capabilities_json: &str,
    ) -> Result<(Option<(i64, i64)>, bool)> {
        let keys = crate::workspace::step_catalog::step_type_lookup_keys(step_type);
        let keys_json = serde_json::to_string(&keys)
            .map_err(|error| rusqlite::Error::ToSqlConversionFailure(Box::new(error)))?;
        self.conn.query_row(
            FIND_STEP_TEMPLATE,
            params![
                keys_json,
                problem_type,
                feature_version,
                available_capabilities_json,
                f64::MAX
            ],
            |row| Ok((row.get::<_, Option<i64>>(0)?.zip(row.get(1)?), row.get(2)?)),
        )
    }

    pub(crate) fn list_templates(&self, step_type: &str) -> Result<Vec<PipelineTemplate>> {
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {COLUMNS} FROM pipeline_templates WHERE step_type = ?1 ORDER BY version"
        ))?;
        let rows = stmt.query_map([step_type], map_template)?;
        rows.collect()
    }

    pub(crate) fn get_template(&self, id: i64, version: i64) -> Result<Option<PipelineTemplate>> {
        self.conn
            .query_row(
                &format!("SELECT {COLUMNS} FROM pipeline_templates WHERE id = ?1 AND version = ?2"),
                params![id, version],
                map_template,
            )
            .optional()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::schema::CREATE_TABLES;
    use rusqlite::Connection;

    mod retrieval;

    fn db() -> Database {
        let conn = Connection::open_in_memory().expect("open");
        conn.execute_batch(CREATE_TABLES).expect("schema");
        Database { conn }
    }

    #[test]
    fn retrieval_uses_template_and_evaluation_indexes() -> Result<()> {
        let db = db();
        db.conn.execute_batch(crate::db::schema::CREATE_INDEXES)?;
        let mut stmt = db.conn.prepare(&format!("EXPLAIN QUERY PLAN {FIND_STEP_TEMPLATE}"))?;
        let plan = stmt
            .query_map(
                params!["[\"scaling\"]", "classification", "v1", "[]", f64::MAX],
                |row| row.get::<_, String>(3),
            )?
            .collect::<Result<Vec<_>>>()?
            .join("\n");
        assert!(plan.contains("idx_templates_step_status") || plan.contains("idx_templates_one_active"), "{plan}");
        assert!(
            plan.contains("SEARCH e USING INDEX idx_experience_template_version"),
            "evaluasi harus di-SEARCH lewat idx_experience_template_version, bukan SCAN penuh: {plan}"
        );
        assert!(!plan.contains("SCAN experience_evaluations"), "{plan}");
        Ok(())
    }

    #[test]
    fn versions_are_immutable_and_activation_is_atomic() {
        let db = db();
        assert!(db.get_active_template("scale").expect("query").is_none());
        let first = db
            .insert_template("scale", "code", "{}", "[]")
            .expect("insert");
        db.activate_template(first.id, first.version)
            .expect("activate");
        let old = db
            .get_template(first.id, first.version)
            .expect("query")
            .expect("exists");
        let second = db
            .insert_template("scale", "new code", "{}", "[]")
            .expect("insert");
        assert_eq!(second.version, first.version + 1);
        assert_eq!(
            db.get_template(first.id, first.version).expect("query"),
            Some(old)
        );
        assert!(db.activate_template(-1, 1).is_err());
        assert_eq!(
            db.get_active_template("scale")
                .expect("query")
                .expect("active")
                .id,
            first.id
        );
        db.activate_template(second.id, second.version)
            .expect("activate");
        let all = db.list_templates("scale").expect("list");
        assert_eq!(all.len(), 2);
        assert_eq!(all[0].status, "superseded");
        assert_eq!(all[0].code_template, first.code_template);
        assert_eq!(all[0].fingerprint, first.fingerprint);
        assert_eq!(all[1].status, "active");
        db.supersede_template(second.id, second.version)
            .expect("supersede");
        assert!(db.get_active_template("scale").expect("query").is_none());
    }

    #[test]
    fn fingerprint_covers_each_field_without_boundary_ambiguity() {
        let db = db();
        let base = db.insert_template("x", "a", "b", "c").expect("insert");
        for (code, schema, caps) in [
            ("z", "b", "c"),
            ("a", "z", "c"),
            ("a", "b", "z"),
            ("ab", "", "c"),
        ] {
            let other = db.insert_template("x", code, schema, caps).expect("insert");
            assert_ne!(base.fingerprint, other.fingerprint);
        }
        let same = db.insert_template("y", "a", "b", "c").expect("insert");
        assert_eq!(base.fingerprint, same.fingerprint);
    }
}
