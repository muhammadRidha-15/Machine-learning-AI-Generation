// filepath: src-tauri/src/db/memory/failures.rs
//
// Operasi database untuk Failure Memory — log eror runtime Python.

use crate::db::connection::Database;
use crate::models::memory::{FailureWarning, SaveFailureInput};
use rusqlite::{params, Result};

impl Database {
    /// Menyimpan eror runtime Python beserta diagnosisnya.
    /// Jika eror dengan step_type + error_type yang sama sudah ada,
    /// increment occurrence_count dan update resolution.
    pub(crate) fn save_or_increment_failure(&self, input: &SaveFailureInput) -> Result<i64> {
        let existing: Option<i64> = self
            .conn
            .query_row(
                "SELECT id FROM failure_memory WHERE step_type = ?1 AND error_type = ?2 LIMIT 1",
                params![input.step_type, input.error_type],
                |r| r.get(0),
            )
            .ok();

        if let Some(id) = existing {
            self.conn.execute(
                "UPDATE failure_memory
                 SET occurrence_count = occurrence_count + 1,
                     resolution       = COALESCE(?1, resolution),
                     error_message    = ?2
                 WHERE id = ?3",
                params![input.resolution, input.error_message, id],
            )?;
            Ok(id)
        } else {
            self.conn.execute(
                "INSERT INTO failure_memory
                 (session_id, step_type, trigger_condition, failed_script,
                  error_type, error_message, resolution, dataset_profile, occurrence_count)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1)",
                params![
                    input.session_id,
                    input.step_type,
                    input.trigger_condition,
                    input.failed_script,
                    input.error_type,
                    input.error_message,
                    input.resolution,
                    input.dataset_profile
                ],
            )?;
            Ok(self.conn.last_insert_rowid())
        }
    }

    /// Mengambil peringatan eror yang relevan untuk step tertentu.
    /// Diinjeksikan ke prompt sebagai "kesalahan yang harus dihindari".
    pub(crate) fn get_failure_warnings(
        &self,
        step_type: &str,
        limit: usize,
    ) -> Result<Vec<FailureWarning>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, step_type, error_type, error_message, resolution, occurrence_count
             FROM failure_memory
             WHERE step_type = ?1
             ORDER BY occurrence_count DESC
             LIMIT ?2",
        )?;
        let rows = stmt.query_map(params![step_type, limit as i64], |row| {
            Ok(FailureWarning {
                id: row.get(0)?,
                step_type: row.get(1)?,
                error_type: row.get(2)?,
                error_message: row.get(3)?,
                resolution: row.get(4)?,
                occurrence_count: row.get(5)?,
            })
        })?;
        rows.collect()
    }

    /// Mengambil occurrence_count untuk kombinasi step_type + error_type tertentu.
    /// Digunakan oleh self_learning engine untuk memutuskan apakah perlu
    /// membuat draf prompt patch (threshold: >= 2).
    pub(crate) fn get_failure_occurrence_count(&self, step_type: &str, error_type: &str) -> Result<i32> {
        self.conn.query_row(
            "SELECT COALESCE(SUM(occurrence_count), 0)
             FROM failure_memory
             WHERE step_type = ?1 AND error_type = ?2",
            params![step_type, error_type],
            |r| r.get(0),
        )
    }

    pub(crate) fn count_failures(&self) -> Result<i64> {
        self.conn
            .query_row("SELECT COUNT(*) FROM failure_memory", [], |r| r.get(0))
    }
}
