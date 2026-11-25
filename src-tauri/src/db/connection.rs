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

        // Pipeline metadata is nullable for sessions created before this migration.
        for column in ["reason", "technique_reason", "recommended_technique"] {
            let exists: bool = conn.query_row(
                "SELECT EXISTS(SELECT 1 FROM pragma_table_info('pipeline_steps') WHERE name = ?1)",
                [column],
                |row| row.get(0),
            )?;
            if !exists {
                conn.execute(&format!("ALTER TABLE pipeline_steps ADD COLUMN {column} TEXT"), [])?;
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
        db.restore_project_session("restored", "data.csv", "data.csv", None, None, None, &exported).expect("restore project");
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
