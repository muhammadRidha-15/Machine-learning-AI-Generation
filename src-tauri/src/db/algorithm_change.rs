// filepath: src-tauri/src/db/algorithm_change.rs

use super::Database;
use crate::models::{ObjectiveSpec, PlannedStep};
use rusqlite::{params, OptionalExtension};

impl Database {
    fn ensure_initial_planning(&self, session_id: &str) -> Result<(), String> {
        if self.training_started(session_id)? != Some(false)
            || !self.get_session_steps(session_id).map_err(|e| e.to_string())?.is_empty()
        {
            return Err("Pipeline sudah aktif atau riwayat training belum dapat dibuktikan. Gunakan Ubah pada Objective Spec.".into());
        }
        Ok(())
    }

    pub(crate) fn save_preview_objective(
        &self,
        session_id: &str,
        spec: &ObjectiveSpec,
    ) -> Result<(), String> {
        let tx = self
            .conn
            .unchecked_transaction()
            .map_err(|e| e.to_string())?;
        self.ensure_initial_planning(session_id)?;
        self.save_session_objective(session_id, spec)?;
        self.update_session_algorithm(
            session_id,
            spec.algorithm
                .as_deref()
                .ok_or("Pilih algoritma terlebih dahulu.")?,
            "manual",
        )
        .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())
    }

    pub(crate) fn save_initial_pipeline(
        &self,
        session_id: &str,
        algorithm: &str,
        mode: &str,
        steps: &[PlannedStep],
    ) -> Result<(), String> {
        let tx = self
            .conn
            .unchecked_transaction()
            .map_err(|e| e.to_string())?;
        self.ensure_initial_planning(session_id)?;
        if steps.is_empty() {
            return Err("Rencana pipeline kosong. Bangun ulang rencana terlebih dahulu.".into());
        }
        self.create_pipeline_steps(session_id, steps)
            .map_err(|e| e.to_string())?;
        self.update_session_algorithm(session_id, algorithm, mode)
            .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())
    }

    pub(crate) fn reset_session_execution(&self, session_id: &str) -> Result<(), String> {
        self.conn.execute("UPDATE pipeline_steps SET status = 'pending', user_decision = NULL WHERE session_id = ?1", [session_id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }
    pub(crate) fn training_started(&self, session_id: &str) -> Result<Option<bool>, String> {
        self.conn
            .query_row(
                "SELECT training_started FROM sessions WHERE id = ?1",
                [session_id],
                |row| row.get(0),
            )
            .map_err(|e| e.to_string())
    }

    pub(crate) fn mark_training_started(&self, session_id: &str) -> Result<(), String> {
        let count = self
            .conn
            .execute(
                "UPDATE sessions SET training_started = 1 WHERE id = ?1",
                [session_id],
            )
            .map_err(|e| e.to_string())?;
        if count != 1 {
            return Err("Sesi training tidak ditemukan.".to_string());
        }
        Ok(())
    }

    pub(crate) fn save_session_objective(
        &self,
        session_id: &str,
        spec: &ObjectiveSpec,
    ) -> Result<(), String> {
        let json = serde_json::to_string(spec).map_err(|e| e.to_string())?;
        self.conn
            .execute(
                "UPDATE sessions SET objective_spec = ?1 WHERE id = ?2",
                params![json, session_id],
            )
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub(crate) fn session_objective(
        &self,
        session_id: &str,
    ) -> Result<Option<ObjectiveSpec>, String> {
        let json: Option<String> = self
            .conn
            .query_row(
                "SELECT objective_spec FROM sessions WHERE id = ?1",
                [session_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?
            .flatten();
        json.map(|s| serde_json::from_str(&s).map_err(|e| e.to_string()))
            .transpose()
    }

    pub(crate) fn set_session_source(&self, session_id: &str, path: &str) -> Result<(), String> {
        self.conn
            .execute(
                "UPDATE sessions SET dataset_path = ?1 WHERE id = ?2",
                params![path, session_id],
            )
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub(crate) fn restore_training_history(
        &self,
        session_id: &str,
        started: Option<bool>,
    ) -> Result<(), String> {
        let proven: bool = self.conn.query_row("SELECT EXISTS(SELECT 1 FROM pipeline_steps WHERE session_id = ?1 AND step_type IN ('training', 'model_training', 'model_comparison') AND status IN ('running', 'success', 'failed'))", [session_id], |row| row.get(0))
            .map_err(|e| e.to_string())?;
        let started = if proven { Some(true) } else { started };
        self.conn
            .execute(
                "UPDATE sessions SET training_started = ?1 WHERE id = ?2",
                params![started, session_id],
            )
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub(crate) fn artifacts_invalidated(&self, session_id: &str) -> Result<bool, String> {
        // This flag excludes the immutable IMPORTED generation from future archives.
        // Training writes to the live kernel, not ProjectArtifactStore; starting or
        // completing training must never revive a lease for the old imported model.
        self.conn
            .query_row(
                "SELECT artifacts_invalidated FROM sessions WHERE id = ?1",
                [session_id],
                |row| row.get(0),
            )
            .map_err(|e| e.to_string())
    }

    pub(crate) fn apply_algorithm_change(
        &self,
        session_id: &str,
        spec: &ObjectiveSpec,
        steps: &[PlannedStep],
    ) -> Result<(), String> {
        let tx = self
            .conn
            .unchecked_transaction()
            .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM step_parameters WHERE step_id IN (SELECT id FROM pipeline_steps WHERE session_id = ?1)", [session_id]).map_err(|e| e.to_string())?;
        tx.execute(
            "DELETE FROM pipeline_steps WHERE session_id = ?1",
            [session_id],
        )
        .map_err(|e| e.to_string())?;
        self.create_pipeline_steps(session_id, steps)
            .map_err(|e| e.to_string())?;
        self.save_session_objective(session_id, spec)?;
        self.update_session_algorithm(
            session_id,
            spec.algorithm.as_deref().unwrap_or_default(),
            "manual",
        )
        .map_err(|e| e.to_string())?;
        tx.execute(
            "UPDATE sessions SET final_accuracy = NULL, export_path = NULL, artifacts_invalidated = 1 WHERE id = ?1",
            [session_id],
        )
        .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    fn objective(algorithm: &str) -> ObjectiveSpec {
        serde_json::from_value(serde_json::json!({
            "objective_text": "Predict target", "problem_type": "classification",
            "target_column": "target", "algorithm": algorithm, "training_mode": "single"
        }))
        .expect("objective fixture")
    }

    fn step(id: &str) -> PlannedStep {
        serde_json::from_value(serde_json::json!({
            "id": id, "step_type": "training", "step_name": "Train", "step_order": 0,
            "reason": "Training", "generated_script": "old_model.fit()"
        }))
        .expect("step fixture")
    }

    fn seeded() -> Database {
        let db = Database::open(Path::new(":memory:")).expect("database");
        db.create_session("s", "data.csv").expect("session");
        db.save_session_objective("s", &objective("Random Forest"))
            .expect("objective");
        db.update_session_algorithm("s", "Random Forest", "manual")
            .expect("algorithm");
        db.create_pipeline_steps("s", &[step("old")])
            .expect("pipeline");
        db.update_step_status("old", "success").expect("status");
        db
    }

    #[test]
    fn persistence_failure_restores_old_objective_steps_status_and_algorithm() {
        let db = seeded();
        db.conn.execute_batch("CREATE TRIGGER fail_algorithm BEFORE UPDATE OF algorithm ON sessions BEGIN SELECT RAISE(ABORT, 'disk unavailable'); END;").expect("failure trigger");
        assert!(db
            .apply_algorithm_change("s", &objective("XGBoost"), &[step("new")])
            .is_err());
        assert_eq!(
            db.session_objective("s")
                .expect("objective")
                .expect("present")
                .algorithm
                .as_deref(),
            Some("Random Forest")
        );
        assert_eq!(
            db.get_session_info("s")
                .expect("session")
                .expect("present")
                .2
                .as_deref(),
            Some("Random Forest")
        );
        assert_eq!(db.get_project_steps("s").expect("steps")[0].id, "old");
        assert_eq!(db.get_step_status("old").expect("status"), "success");
        assert!(!db.artifacts_invalidated("s").expect("artifacts"));
    }

    #[test]
    fn initial_plan_commit_is_atomic_and_cannot_replace_an_active_pipeline() {
        let db = Database::open(Path::new(":memory:")).expect("db");
        db.create_session("s", "data.csv").expect("session");
        db.conn.execute_batch("CREATE TRIGGER fail_plan BEFORE UPDATE OF algorithm ON sessions BEGIN SELECT RAISE(ABORT, 'disk unavailable'); END;").expect("trigger");
        assert!(db
            .save_initial_pipeline("s", "Random Forest", "manual", &[step("first")])
            .is_err());
        assert!(db.get_session_steps("s").expect("steps").is_empty());
        db.conn
            .execute_batch("DROP TRIGGER fail_plan;")
            .expect("recover disk");
        db.save_initial_pipeline("s", "Random Forest", "manual", &[step("first")])
            .expect("confirm");
        assert!(db
            .save_initial_pipeline("s", "XGBoost", "manual", &[step("second")])
            .is_err());
        assert_eq!(db.get_session_steps("s").expect("steps")[0].id, "first");
    }

    #[test]
    fn successful_change_preserves_training_history_and_invalidates_outputs() {
        let db = seeded();
        db.mark_training_started("s").expect("latch");
        db.update_session_accuracy("s", 0.99).expect("metric");
        let mut new = step("new");
        new.generated_script = None;
        db.apply_algorithm_change("s", &objective("XGBoost"), &[new])
            .expect("apply");
        assert_eq!(db.training_started("s").expect("history"), Some(true));
        assert_eq!(db.get_step_status("new").expect("status"), "pending");
        assert!(db.get_step_script("new").expect("script").is_none());
        assert!(db.artifacts_invalidated("s").expect("artifacts"));
        db.mark_training_started("s").expect("retraining attempt");
        assert!(db
            .artifacts_invalidated("s")
            .expect("old imported artifact stays invalid"));
        assert!(db
            .get_session_details("s")
            .expect("session")
            .expect("present")
            .3
            .is_none());
    }

    #[test]
    fn latch_survives_reopen_and_unknown_import_stays_unknown() {
        let path =
            std::env::temp_dir().join(format!("training-history-{}.db", uuid::Uuid::new_v4()));
        {
            let db = Database::open(&path).expect("database");
            db.create_session("s", "data.csv").expect("session");
            assert_eq!(db.training_started("s").expect("new history"), Some(false));
            db.mark_training_started("s")
                .expect("latch before failed execution");
        }
        {
            let db = Database::open(&path).expect("reopen");
            assert_eq!(db.training_started("s").expect("history"), Some(true));
            db.restore_training_history("s", None)
                .expect("legacy import");
            assert_eq!(db.training_started("s").expect("unknown"), None);
        }
        std::fs::remove_file(path).expect("cleanup");
    }
}
