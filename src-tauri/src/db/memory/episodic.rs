// filepath: src-tauri/src/db/memory/episodic.rs
//
// Operasi database untuk Episodic Memory — rekaman eksperimen per sesi.

use crate::db::connection::Database;
use crate::models::memory::{EpisodicMemoryRecord, SimilarExperiment};
use rusqlite::{params, Result};

impl Database {
    /// Menyimpan ringkasan eksperimen saat sesi selesai.
    /// Dipanggil oleh `cmd_finalize_session` setelah model training selesai.
    pub(crate) fn save_episodic_memory(
        &self,
        session_id: &str,
        dataset_name: &str,
        dataset_hash: Option<&str>,
        dataset_profile: &str,
        problem_type: &str,
        algorithm: Option<&str>,
        steps_taken_json: &str,
        final_accuracy: Option<f64>,
        final_score_metric: Option<&str>,
    ) -> Result<i64> {
        self.conn.execute(
            "INSERT INTO episodic_memory
             (session_id, dataset_name, dataset_hash, dataset_profile, problem_type,
              algorithm, steps_taken, final_accuracy, final_score_metric)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                session_id,
                dataset_name,
                dataset_hash,
                dataset_profile,
                problem_type,
                algorithm,
                steps_taken_json,
                final_accuracy,
                final_score_metric
            ],
        )?;
        Ok(self.conn.last_insert_rowid())
    }

    /// Mengambil daftar eksperimen episodik terbaru.
    pub(crate) fn get_episodic_memories(&self, limit: usize) -> Result<Vec<EpisodicMemoryRecord>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, created_at, session_id, dataset_name, dataset_hash,
                    problem_type, algorithm, steps_taken, final_accuracy, final_score_metric,
                    user_feedback
             FROM episodic_memory
             ORDER BY created_at DESC
             LIMIT ?1",
        )?;
        let rows = stmt.query_map(params![limit as i64], |row| {
            Ok(EpisodicMemoryRecord {
                id: row.get(0)?,
                created_at: row.get(1)?,
                session_id: row.get(2)?,
                dataset_name: row.get(3).unwrap_or_default(),
                dataset_hash: row.get(4)?,
                problem_type: row.get(5).unwrap_or_default(),
                algorithm: row.get(6)?,
                steps_taken: row.get(7).unwrap_or_default(),
                final_accuracy: row.get(8)?,
                final_score_metric: row.get(9)?,
                user_feedback: row.get(10)?,
            })
        })?;
        rows.collect()
    }

    /// Mencari eksperimen serupa berdasarkan problem_type dan dataset_hash.
    /// Digunakan oleh retriever untuk menemukan konteks historis yang relevan.
    pub(crate) fn find_similar_experiments(
        &self,
        problem_type: &str,
        dataset_hash: Option<&str>,
        limit: usize,
    ) -> Result<Vec<SimilarExperiment>> {
        let mut stmt = self.conn.prepare(
            "SELECT session_id, dataset_name, problem_type, algorithm,
                    final_accuracy, final_score_metric
             FROM episodic_memory
             WHERE problem_type = ?1
               AND (dataset_hash = ?2 OR ?2 IS NULL)
             ORDER BY final_accuracy DESC
             LIMIT ?3",
        )?;
        let rows = stmt.query_map(params![problem_type, dataset_hash, limit as i64], |row| {
            Ok(SimilarExperiment {
                session_id: row.get(0)?,
                dataset_name: row.get(1).unwrap_or_default(),
                problem_type: row.get(2).unwrap_or_default(),
                algorithm: row.get(3)?,
                final_accuracy: row.get(4)?,
                final_score_metric: row.get(5)?,
            })
        })?;
        rows.collect()
    }

    pub(crate) fn count_episodic(&self) -> Result<i64> {
        self.conn
            .query_row("SELECT COUNT(*) FROM episodic_memory", [], |r| r.get(0))
    }
}
