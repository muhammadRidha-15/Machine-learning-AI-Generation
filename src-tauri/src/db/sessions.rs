// filepath: src/db/sessions.rs

use super::connection::Database;
use crate::ai::DatasetAccessMode;
use crate::models::{ProjectSessionCatalogStep, ProjectStep, SessionInfo};
use rusqlite::{params, Result};

impl Database {
    pub(crate) fn create_session(&self, id: &str, dataset_name: &str) -> Result<()> {
        self.conn.execute(
            "INSERT INTO sessions (id, dataset_name, status, training_started) VALUES (?1, ?2, 'active', 0)",
            params![id, dataset_name],
        )?;
        Ok(())
    }

    pub(crate) fn create_reviewed_session(
        &self,
        id: &str,
        dataset_name: &str,
        dataset_path: &str,
    ) -> Result<()> {
        self.conn.execute(
            "INSERT INTO sessions (id, dataset_name, status, training_started, dataset_path, dataset_access_mode)
             VALUES (?1, ?2, 'active', 0, ?3, ?4)",
            params![id, dataset_name, dataset_path, DatasetAccessMode::ReviewedColumns.as_str()],
        )?;
        Ok(())
    }

    pub(crate) fn update_session_algorithm(
        &self,
        session_id: &str,
        algorithm: &str,
        mode: &str,
    ) -> Result<()> {
        self.conn.execute(
            "UPDATE sessions SET algorithm = ?1, algorithm_mode = ?2 WHERE id = ?3",
            params![algorithm, mode, session_id],
        )?;
        Ok(())
    }

    pub(crate) fn update_session_accuracy(&self, session_id: &str, accuracy: f64) -> Result<()> {
        self.conn.execute(
            "UPDATE sessions SET final_accuracy = ?1 WHERE id = ?2",
            params![accuracy, session_id],
        )?;
        Ok(())
    }

    pub(crate) fn restore_project_session(
        &mut self,
        session_id: &str,
        dataset_name: &str,
        dataset_path: &str,
        problem_type: Option<&str>,
        algorithm: Option<&str>,
        dataset_access_mode: Option<DatasetAccessMode>,
        steps: &[ProjectStep],
        session_step_catalog: &[ProjectSessionCatalogStep],
    ) -> Result<()> {
        let transaction = self.conn.transaction()?;
        transaction.execute(
            "INSERT OR REPLACE INTO sessions (id, dataset_name, status, dataset_path, problem_type, algorithm, dataset_access_mode) VALUES (?1, ?2, 'active', ?3, ?4, ?5, ?6)",
            params![session_id, dataset_name, dataset_path, problem_type, algorithm, dataset_access_mode.map(DatasetAccessMode::as_str)],
        )?;
        for step in steps {
            // ponytail: purge prior collisions on step/parameter primary keys before insert
            transaction.execute(
                "DELETE FROM step_parameters WHERE step_id = ?1",
                params![step.id],
            )?;
            transaction.execute(
                "DELETE FROM pipeline_steps WHERE id = ?1",
                params![step.id],
            )?;
            transaction.execute(
                "INSERT INTO pipeline_steps (id, session_id, step_order, step_type, step_name, status, generated_script, user_decision, reason, technique_reason, recommended_technique)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
                params![step.id, session_id, step.step_order, step.step_type, step.step_name, step.status, step.generated_script, step.user_decision, step.reason, step.technique_reason, step.recommended_technique],
            )?;
            if let Some(parameters) = &step.parameters {
                // Restore the existing snapshot, including legacy rows for no-parameter steps.
                super::pipeline_steps::insert_step_parameters(&transaction, &step.id, parameters)?;
            }
        }
        // Pulihkan katalog lokal sesi dari arsip .mlflow tanpa pernah mempromosikan ke global.
        super::step_catalog::restore_session_catalog_in_tx(&transaction, session_id, session_step_catalog)?;
        transaction.commit()
    }

    pub(crate) fn discard_restored_project_session(&mut self, session_id: &str) -> Result<()> {
        let transaction = self.conn.transaction()?;
        transaction.execute(
            "DELETE FROM session_step_catalog WHERE session_id = ?1",
            params![session_id],
        )?;
        transaction.execute(
            "DELETE FROM step_parameters WHERE step_id IN (SELECT id FROM pipeline_steps WHERE session_id = ?1)",
            params![session_id],
        )?;
        transaction.execute(
            "DELETE FROM pipeline_steps WHERE session_id = ?1",
            params![session_id],
        )?;
        transaction.execute("DELETE FROM sessions WHERE id = ?1", params![session_id])?;
        transaction.commit()
    }

    pub(crate) fn list_sessions(&self) -> Result<Vec<SessionInfo>> {
        let mut stmt = self
            .conn
            .prepare("SELECT id, dataset_name FROM sessions ORDER BY created_at DESC")?;
        let rows = stmt.query_map([], |row| {
            Ok(SessionInfo {
                id: row.get(0)?,
                dataset_name: row.get(1)?,
            })
        })?;

        let mut list = Vec::new();
        for r in rows {
            list.push(r?);
        }
        Ok(list)
    }

    pub(crate) fn get_session_info(
        &self,
        session_id: &str,
    ) -> Result<Option<(String, Option<String>, Option<String>)>> {
        let mut stmt = self
            .conn
            .prepare("SELECT dataset_name, dataset_path, algorithm FROM sessions WHERE id = ?1")?;
        let mut rows = stmt.query(params![session_id])?;

        if let Some(row) = rows.next()? {
            let name: String = row.get(0)?;
            let path: Option<String> = row.get(1)?;
            let algo: Option<String> = row.get(2)?;
            Ok(Some((name, path, algo)))
        } else {
            Ok(None)
        }
    }

    pub(crate) fn get_session_details(
        &self,
        session_id: &str,
    ) -> Result<Option<(String, Option<String>, Option<String>, Option<f64>)>> {
        let mut stmt = self.conn.prepare(
            "SELECT dataset_name, dataset_path, algorithm, final_accuracy FROM sessions WHERE id = ?1",
        )?;
        let mut rows = stmt.query(params![session_id])?;

        if let Some(row) = rows.next()? {
            let name: String = row.get(0)?;
            let path: Option<String> = row.get(1)?;
            let algo: Option<String> = row.get(2)?;
            let acc: Option<f64> = row.get(3)?;
            Ok(Some((name, path, algo, acc)))
        } else {
            Ok(None)
        }
    }

    /// Reads the stored per-project AI dataset access choice. Unknown legacy
    /// values are treated as "not chosen" so the user is asked again.
    pub(crate) fn session_dataset_access_mode(
        &self,
        session_id: &str,
    ) -> Result<Option<DatasetAccessMode>> {
        let mut stmt = self
            .conn
            .prepare("SELECT dataset_access_mode FROM sessions WHERE id = ?1")?;
        let mut rows = stmt.query(params![session_id])?;
        let Some(row) = rows.next()? else {
            return Ok(None);
        };
        let raw: Option<String> = row.get(0)?;
        Ok(raw.as_deref().and_then(DatasetAccessMode::from_str))
    }

    pub(crate) fn set_session_dataset_access_mode(
        &self,
        session_id: &str,
        mode: DatasetAccessMode,
    ) -> Result<()> {
        self.conn.execute(
            "UPDATE sessions SET dataset_access_mode = ?1 WHERE id = ?2",
            params![mode.as_str(), session_id],
        )?;
        Ok(())
    }
}
