// filepath: src/db/sessions.rs

use rusqlite::{params, Result};
use super::connection::Database;
use crate::models::SessionInfo;

impl Database {
    pub(crate) fn create_session(&self, id: &str, dataset_name: &str) -> Result<()> {
        self.conn.execute(
            "INSERT INTO sessions (id, dataset_name, status) VALUES (?1, ?2, 'active')",
            params![id, dataset_name],
        )?;
        Ok(())
    }

    pub(crate) fn update_session_algorithm(&self, session_id: &str, algorithm: &str, mode: &str) -> Result<()> {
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

    pub(crate) fn set_project_session_metadata(
        &self,
        session_id: &str,
        dataset_path: &str,
        problem_type: Option<&str>,
        algorithm: Option<&str>,
    ) -> Result<()> {
        self.conn.execute(
            "UPDATE sessions SET dataset_path = ?1, problem_type = ?2, algorithm = ?3 WHERE id = ?4",
            params![dataset_path, problem_type, algorithm, session_id],
        )?;
        Ok(())
    }

    pub(crate) fn list_sessions(&self) -> Result<Vec<SessionInfo>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, dataset_name FROM sessions ORDER BY created_at DESC",
        )?;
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

    pub(crate) fn get_session_info(&self, session_id: &str) -> Result<Option<(String, Option<String>, Option<String>)>> {
        let mut stmt = self.conn.prepare(
            "SELECT dataset_name, dataset_path, algorithm FROM sessions WHERE id = ?1",
        )?;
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

    pub(crate) fn get_session_details(&self, session_id: &str) -> Result<Option<(String, Option<String>, Option<String>, Option<f64>)>> {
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
}

