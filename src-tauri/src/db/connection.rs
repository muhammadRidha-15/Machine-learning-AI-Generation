// filepath: src/db/connection.rs

use rusqlite::{Connection, Result};
use std::path::Path;
use crate::db::schema::{CREATE_INDEXES, CREATE_TABLES};

pub struct Database {
    pub(crate) conn: Connection,
}

impl Database {
    pub(crate) fn open(path: &Path) -> Result<Self> {
        let conn = Connection::open(path)?;
        conn.execute_batch(CREATE_TABLES)?;
        // Discard the pre-release review cache that held values before execution.
        conn.execute_batch("DROP TABLE IF EXISTS step_parameter_reviews")?;

        for (column, declaration) in [("objective_spec", "TEXT"), ("training_started", "INTEGER"), ("artifacts_invalidated", "INTEGER NOT NULL DEFAULT 0"), ("dataset_access_mode", "TEXT")] {
            let exists: bool = conn.query_row(
                "SELECT EXISTS(SELECT 1 FROM pragma_table_info('sessions') WHERE name = ?1)",
                [column], |row| row.get(0),
            )?;
            if !exists { conn.execute(&format!("ALTER TABLE sessions ADD COLUMN {column} {declaration}"), [])?; }
        }

        // ── Additive migrations (safe: ALTER TABLE silently skips if column exists) ──
        // ai_config extensions
        let _ = conn.execute("ALTER TABLE ai_config ADD COLUMN api_key TEXT", []);
        let _ = conn.execute("ALTER TABLE ai_config ADD COLUMN selected_model TEXT", []);
        let _ = conn.execute("ALTER TABLE ai_config ADD COLUMN base_url TEXT", []);
        let _ = conn.execute(
            "UPDATE ai_config SET base_url = 'http://localhost:20128/v1' WHERE provider = '9router' AND base_url IS NULL",
            [],
        );

        // Phase 5: episodic_memory — add new columns to existing table
        let _ = conn.execute("ALTER TABLE episodic_memory ADD COLUMN dataset_name TEXT", []);
        let _ = conn.execute("ALTER TABLE episodic_memory ADD COLUMN dataset_hash TEXT", []);
        let _ = conn.execute("ALTER TABLE episodic_memory ADD COLUMN final_score_metric TEXT", []);

        // Phase 5: procedural_memory — add new columns to existing table
        let _ = conn.execute("ALTER TABLE procedural_memory ADD COLUMN trigger_condition TEXT", []);
        let _ = conn.execute("ALTER TABLE procedural_memory ADD COLUMN dataset_pattern TEXT", []);
        let _ = conn.execute("ALTER TABLE procedural_memory ADD COLUMN avg_improvement REAL", []);
        let _ = conn.execute("ALTER TABLE procedural_memory ADD COLUMN is_user_created INTEGER DEFAULT 0", []);
        let _ = conn.execute("ALTER TABLE procedural_memory ADD COLUMN source_session_id TEXT", []);
        let _ = conn.execute("ALTER TABLE procedural_memory ADD COLUMN is_library_validated INTEGER DEFAULT 0", []);
        let _ = conn.execute("ALTER TABLE procedural_memory ADD COLUMN validation_reasoning TEXT", []);

        // Phase 5: failure_memory — add occurrence_count to existing table
        let _ = conn.execute("ALTER TABLE failure_memory ADD COLUMN occurrence_count INTEGER DEFAULT 1", []);
        let _ = conn.execute("ALTER TABLE failure_memory ADD COLUMN failed_script TEXT", []);
        let _ = conn.execute("ALTER TABLE failure_memory ADD COLUMN error_type TEXT", []);
        let _ = conn.execute("ALTER TABLE failure_memory ADD COLUMN error_message TEXT", []);

        // TICK-939: kolom evaluasi tambahan bersifat aditif; database lama tetap `NULL`.
        for (column, declaration) in [
            ("baseline_score", "REAL"),
            ("review_calls", "INTEGER"),
            ("review_token_input", "INTEGER"),
            ("review_token_output", "INTEGER"),
            ("review_duration_ms", "INTEGER"),
            ("review_candidates", "INTEGER"),
        ] {
            let exists: bool = conn.query_row(
                "SELECT EXISTS(SELECT 1 FROM pragma_table_info('experience_evaluations') WHERE name = ?1)",
                [column], |row| row.get(0),
            )?;
            if !exists {
                conn.execute(&format!("ALTER TABLE experience_evaluations ADD COLUMN {column} {declaration}"), [])?;
            }
        }

        for table in ["pipeline_steps", "experience_evaluations"] {
            let exists: bool = conn.query_row(
                "SELECT EXISTS(SELECT 1 FROM pragma_table_info(?1) WHERE name = 'ast_retry_count')",
                [table], |row| row.get(0),
            )?;
            if !exists {
                conn.execute(&format!("ALTER TABLE {table} ADD COLUMN ast_retry_count INTEGER NOT NULL DEFAULT 0"), [])?;
            }
        }

        // Pipeline metadata is nullable for sessions created before this migration.
        for column in ["reason", "technique_reason", "recommended_technique", "runtime_summary", "last_error"] {
            let exists: bool = conn.query_row(
                "SELECT EXISTS(SELECT 1 FROM pragma_table_info('pipeline_steps') WHERE name = ?1)",
                [column],
                |row| row.get(0),
            )?;
            if !exists {
                conn.execute(&format!("ALTER TABLE pipeline_steps ADD COLUMN {column} TEXT"), [])?;
            }
        }

        for (column, declaration) in [
            ("source", "TEXT NOT NULL DEFAULT 'ai' CHECK (source IN ('ai', 'user', 'script', 'template'))"),
            ("ignored", "INTEGER NOT NULL DEFAULT 0 CHECK (ignored IN (0, 1))"),
        ] {
            let exists: bool = conn.query_row(
                "SELECT EXISTS(SELECT 1 FROM pragma_table_info('step_parameters') WHERE name = ?1)",
                [column], |row| row.get(0),
            )?;
            if !exists {
                conn.execute(&format!("ALTER TABLE step_parameters ADD COLUMN {column} {declaration}"), [])?;
            }
        }

        // Execute index creation ONLY AFTER all columns are guaranteed to exist
        conn.execute_batch(CREATE_INDEXES)?;

        Ok(Database { conn })
    }
}

impl Drop for Database {
    fn drop(&mut self) {
        let _ = self.conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn legacy_step_parameters_keep_provenance_and_support_explicit_replacement() -> rusqlite::Result<()> {
        use crate::models::step_parameters::ParameterSource;
        let path = std::env::temp_dir().join(format!("step-parameters-{}.db", uuid::Uuid::new_v4()));
        {
            let conn = Connection::open(&path)?;
            conn.execute_batch("CREATE TABLE step_parameters (
                step_id TEXT NOT NULL, param_key TEXT NOT NULL, param_label TEXT, param_description TEXT,
                param_type TEXT, value TEXT, default_value TEXT, options TEXT, min_value REAL, max_value REAL,
                step_value REAL, unit TEXT, PRIMARY KEY (step_id, param_key));
                INSERT INTO step_parameters VALUES ('step', 'depth', 'Depth', '', 'number', '4', '4', NULL, 1, 10, NULL, NULL);")?;
        }
        {
            let db = Database::open(&path)?;
            db.conn.execute_batch("INSERT INTO pipeline_steps (id, step_type) VALUES ('step', 'training'), ('plot', 'plot_confusion_matrix');")?;
            let legacy = db.get_step_parameters("step")?.remove(0);
            assert_eq!((legacy.source, legacy.ignored), (ParameterSource::Ai, false));
            let mut user = legacy.clone();
            user.value = 6.into();
            user.source = ParameterSource::User;
            user.ignored = true;
            let mut extra = legacy.clone();
            extra.key = "other".into();
            db.save_regenerated_step("step", "pass", Some(&[user.clone(), extra]))?;
            let mut ai = user.clone();
            ai.source = ParameterSource::Ai;
            ai.ignored = false;
            db.save_executed_step_parameters("step", &[ai])?;
            let mut invalid = legacy.clone();
            invalid.value = 11.into();
            assert!(db.save_regenerated_step("step", "not saved", Some(&[invalid])).is_err());
            assert_eq!(db.get_step_script("step")?.as_deref(), Some("pass"));
            assert_eq!(db.get_step_parameters("step")?.len(), 2);
            assert!(db.save_executed_step_parameters("plot", std::slice::from_ref(&user))?.is_none());
            assert!(db.get_step_parameters("plot")?.is_empty());
            db.save_regenerated_step("step", "pass", Some(&[user]))?;
        }
        {
            let db = Database::open(&path)?;
            let rows = db.get_step_parameters("step")?;
            assert_eq!(rows.len(), 1);
            assert_eq!((rows[0].source, rows[0].ignored), (ParameterSource::User, true));
            assert_eq!(rows[0].value, 6);
        }
        let _ = std::fs::remove_file(path);
        Ok(())
    }

    #[test]
    fn regenerated_text_vectorization_parameters_enforce_step_bounds() -> rusqlite::Result<()> {
        use crate::models::StepParameter;

        let path = std::env::temp_dir().join(format!("step-bounds-{}.db", uuid::Uuid::new_v4()));
        {
            let db = Database::open(&path)?;
            db.conn.execute_batch("INSERT INTO pipeline_steps (id, step_type) VALUES ('vec', 'text_vectorization'), ('train', 'training');")?;
            let mut max_features: StepParameter = serde_json::from_value(serde_json::json!({
                "key": "max_features", "label": "Max features", "description": "",
                "param_type": "number", "value": 6000, "default": 6000,
            }))
            .expect("parameter");
            assert!(db.save_regenerated_step("vec", "pass", Some(std::slice::from_ref(&max_features))).is_err());
            assert!(db.save_regenerated_step("train", "pass", Some(std::slice::from_ref(&max_features))).is_ok());
            max_features.value = 2000.into();
            assert!(db.save_regenerated_step("vec", "pass", Some(std::slice::from_ref(&max_features))).is_ok());
        }
        let _ = std::fs::remove_file(path);
        Ok(())
    }

    #[test]
    fn experience_schema_round_trips_after_reopen() -> rusqlite::Result<()> {
        let path = std::env::temp_dir().join(format!("experience-schema-{}.db", uuid::Uuid::new_v4()));
        {
            let db = Database::open(&path)?;
            db.conn.execute("INSERT INTO pipeline_steps (id) VALUES ('step')", [])?;
            let empty: (Option<String>, Option<i64>) = db.conn.query_row(
                "SELECT render_mode, token_input FROM pipeline_steps WHERE id = 'step'", [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )?;
            assert_eq!(empty, (None, None));
            db.conn.execute("UPDATE pipeline_steps SET render_mode = 'template', template_id = 1, template_version = 1, fallback_used = 0, fallback_reason = 'none', token_input = 0, token_output = 0, llm_calls = 0 WHERE id = 'step'", [])?;
            let insert = "INSERT INTO pipeline_templates (id, step_type, version, status, code_template, params_schema, capabilities, fingerprint) VALUES (1, 'scaling', 1, 'active', 'code', '{}', '[]', 'hash')";
            db.conn.execute(insert, [])?;
            assert!(db.conn.execute("INSERT INTO pipeline_templates (step_type, version, status, code_template, params_schema, capabilities, fingerprint) VALUES ('scaling', 1, 'draft', 'code', '{}', '[]', 'hash')", []).is_err());
            assert!(db.conn.execute("INSERT INTO pipeline_templates (step_type, version, status, code_template, params_schema, capabilities, fingerprint) VALUES ('scaling', 2, 'invalid', 'code', '{}', '[]', 'hash')", []).is_err());
            db.conn.execute("INSERT INTO experience_evaluations (origin, arm, dataset_fp, template_id, template_version, metric_name, test_score, status) VALUES ('benchmark', 'memory_fallback', 'dataset', 1, 1, 'rmse', 0.5, 'verified')", [])?;
            for index in ["idx_templates_step_status", "idx_experience_dataset_arm", "idx_experience_template_version"] {
                let exists: bool = db.conn.query_row("SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = ?1)", [index], |row| row.get(0))?;
                assert!(exists, "missing index {index}");
            }
        }
        {
            let db = Database::open(&path)?;
            let provenance: (String, i64, i64, i64, String, i64, i64, i64) = db.conn.query_row(
                "SELECT render_mode, template_id, template_version, fallback_used, fallback_reason, token_input, token_output, llm_calls FROM pipeline_steps WHERE id = 'step'", [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?)),
            )?;
            assert_eq!(provenance, ("template".into(), 1, 1, 0, "none".into(), 0, 0, 0));
            let score: f64 = db.conn.query_row("SELECT test_score FROM experience_evaluations WHERE dataset_fp = 'dataset'", [], |r| r.get(0))?;
            assert_eq!(score, 0.5);
        }
        let _ = std::fs::remove_file(path);
        Ok(())
    }

    #[test]
    fn legacy_evaluations_gain_additive_columns_and_append_only_trigger() -> rusqlite::Result<()> {
        let path = std::env::temp_dir().join(format!("experience-legacy-{}.db", uuid::Uuid::new_v4()));
        {
            let conn = Connection::open(&path)?;
            conn.execute_batch(
                "CREATE TABLE experience_evaluations (
                    id INTEGER PRIMARY KEY,
                    origin TEXT NOT NULL,
                    arm TEXT,
                    dataset_fp TEXT,
                    template_id INTEGER,
                    template_version INTEGER,
                    metric_name TEXT,
                    test_score REAL,
                    status TEXT,
                    token_input INTEGER,
                    token_output INTEGER,
                    llm_calls INTEGER,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
                );
                INSERT INTO experience_evaluations (origin, template_id, template_version, metric_name, test_score, status)
                VALUES ('interactive', 1, 1, 'f1_weighted', 0.7, 'low_quality');",
            )?;
        }
        {
            let db = Database::open(&path)?;
            let (baseline, review_calls, review_candidates): (Option<f64>, Option<i64>, Option<i64>) =
                db.conn.query_row(
                    "SELECT baseline_score, review_calls, review_candidates FROM experience_evaluations",
                    [], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
                )?;
            assert_eq!((baseline, review_calls, review_candidates), (None, None, None));
            assert!(db
                .conn
                .execute("UPDATE experience_evaluations SET status = 'verified'", [])
                .is_err(), "append-only trigger must exist after migration");
        }
        let _ = std::fs::remove_file(path);
        Ok(())
    }

    #[test]
    fn legacy_tables_gain_ast_retry_count_and_survive_reopen() -> rusqlite::Result<()> {
        let path = std::env::temp_dir().join(format!("ast-retry-legacy-{}.db", uuid::Uuid::new_v4()));
        let legacy_schema = CREATE_TABLES
            .replace(
                "    llm_calls        INTEGER,\n    ast_retry_count  INTEGER NOT NULL DEFAULT 0\n",
                "    llm_calls        INTEGER\n",
            )
            .replace(
                "    llm_calls INTEGER,\n    ast_retry_count INTEGER NOT NULL DEFAULT 0,\n",
                "    llm_calls INTEGER,\n",
            );
        assert!(!legacy_schema.contains("ast_retry_count"));
        {
            let conn = Connection::open(&path)?;
            conn.execute_batch(&legacy_schema)?;
            conn.execute(
                "INSERT INTO pipeline_steps (id, step_type) VALUES ('legacy-step', 'scaling')",
                [],
            )?;
            conn.execute(
                "INSERT INTO experience_evaluations (origin, status) VALUES ('interactive', 'low_quality')",
                [],
            )?;
        }
        for _ in 0..2 {
            let db = Database::open(&path)?;
            let step_retry: i64 = db.conn.query_row(
                "SELECT ast_retry_count FROM pipeline_steps WHERE id = 'legacy-step'",
                [],
                |row| row.get(0),
            )?;
            let eval_retry: i64 = db.conn.query_row(
                "SELECT ast_retry_count FROM experience_evaluations",
                [],
                |row| row.get(0),
            )?;
            assert_eq!((step_retry, eval_retry), (0, 0));
        }
        let _ = std::fs::remove_file(path);
        Ok(())
    }

    #[test]
    fn pipeline_metadata_survives_migration_session_and_project_restore() {
        use crate::models::PlannedStep;

        let path = std::env::temp_dir().join(format!("pipeline-migration-{}.db", uuid::Uuid::new_v4()));
        {
            let conn = Connection::open(&path).expect("open legacy database");
            conn.execute_batch(CREATE_TABLES).expect("create legacy schema");
            conn.execute("INSERT INTO sessions (id, dataset_name) VALUES ('legacy', 'data.csv')", []).expect("create legacy session");
            conn.execute("INSERT INTO pipeline_steps (id, session_id, step_order, step_type, step_name) VALUES ('old', 'legacy', 1, 'scaling', 'Scale')", []).expect("create legacy step");
        }
        let mut db = Database::open(&path).expect("migrate database");
        let old = db.get_session_steps("legacy").expect("load legacy step");
        assert_eq!(old[0].reason, "");
        assert_eq!(old[0].technique_reason, None);
        assert_eq!(old[0].recommended_technique, None);

        let step = PlannedStep {
            id: "new".into(), step_type: "scaling".into(), step_name: "Scale".into(),
            step_order: 1, reason: "Normalize features".into(), user_decision: None,
            technique_reason: Some("Robust to outliers".into()), recommended_technique: Some("RobustScaler".into()),
            generated_script: None, parameters: None, memory_used: None, columns_affected: None,
        };
        db.create_session("new-session", "data.csv").expect("create session");
        db.create_pipeline_steps("new-session", &[step]).expect("save planned step");
        let planned = db.get_session_steps("new-session").expect("load planned step");
        assert_eq!(planned[0].reason, "Normalize features");
        assert_eq!(planned[0].technique_reason.as_deref(), Some("Robust to outliers"));
        assert_eq!(planned[0].recommended_technique.as_deref(), Some("RobustScaler"));
        let exported = db.get_project_steps("new-session").expect("export steps");
        db.restore_project_session("restored", "data.csv", "data.csv", None, None, None, &exported, &[]).expect("restore project");
        let restored = db.get_session_steps("restored").expect("load restored step");
        assert_eq!(restored[0].reason, "Normalize features");
        assert_eq!(restored[0].technique_reason.as_deref(), Some("Robust to outliers"));
        assert_eq!(restored[0].recommended_technique.as_deref(), Some("RobustScaler"));
        drop(db);
        drop(Database::open(&path).expect("migration is idempotent"));
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn dataset_access_mode_round_trips_and_legacy_values_require_choice() {
        use crate::ai::DatasetAccessMode;

        let db = Database::open(Path::new(":memory:")).expect("open database");
        db.create_session("s", "data.csv").expect("create session");

        assert_eq!(
            db.session_dataset_access_mode("s").expect("read unset mode"),
            None
        );

        db.set_session_dataset_access_mode("s", DatasetAccessMode::SampleData)
            .expect("store mode");
        assert_eq!(
            db.session_dataset_access_mode("s").expect("read stored mode"),
            Some(DatasetAccessMode::SampleData)
        );

        db.conn
            .execute("UPDATE sessions SET dataset_access_mode = 'legacy' WHERE id = 's'", [])
            .expect("write legacy value");
        assert_eq!(
            db.session_dataset_access_mode("s").expect("read legacy mode"),
            None
        );
    }

    #[test]
    fn test_open_migrates_legacy_db_without_base_url() {
        let unique_name = format!("legacy_test_{}.db", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos());
        let db_path = std::env::temp_dir().join(unique_name);

        // Pre-create legacy table without base_url column
        {
            let conn = Connection::open(&db_path).expect("open legacy db");
            conn.execute_batch(
                "CREATE TABLE ai_config (
                    id           INTEGER PRIMARY KEY,
                    provider     TEXT UNIQUE,
                    is_active    BOOLEAN DEFAULT 0,
                    api_key_hint TEXT,
                    api_key      TEXT,
                    selected_model TEXT,
                    last_used    DATETIME,
                    total_calls  INTEGER DEFAULT 0
                );
                INSERT INTO ai_config (provider, is_active) VALUES ('9router', 1);",
            )
            .expect("create legacy schema");
        }

        // Database::open must succeed and migrate base_url column
        let db = Database::open(&db_path).expect("Database::open on legacy db");

        let base_url: Option<String> = db
            .conn
            .query_row(
                "SELECT base_url FROM ai_config WHERE provider = '9router'",
                [],
                |r| r.get(0),
            )
            .expect("query base_url");

        assert_eq!(base_url.as_deref(), Some("http://localhost:20128/v1"));

        // Clean up test file
        let _ = std::fs::remove_file(&db_path);
    }
}
