// filepath: src-tauri/src/db/memory/procedural.rs
//
// Operasi database untuk Procedural Memory — script Python sukses / custom step user.

use crate::db::connection::Database;
use crate::models::memory::{ProceduralSnippet, SaveCustomStepInput};
use rusqlite::{params, Result, Row};

fn map_procedural_row(row: &Row) -> Result<ProceduralSnippet> {
    Ok(ProceduralSnippet {
        id: row.get(0)?,
        step_type: row.get(1)?,
        step_name: row.get(2)?,
        trigger_condition: row.get::<_, Option<String>>(3)?.unwrap_or_default(),
        python_script: row.get(4)?,
        success_count: row.get(5)?,
        avg_improvement: row.get(6)?,
        is_user_created: row.get::<_, i64>(7)? == 1,
        is_library_validated: row.get::<_, i64>(8)? == 1,
        validation_reasoning: row.get(9)?,
    })
}

impl Database {
    /// Menyimpan script Python yang terbukti berhasil.
    /// Jika kombinasi step_type + python_script sudah ada, lakukan update increment success_count.
    /// Jika script berbeda (walau nama sama), buat baris rekaman baru (INSERT) agar history tidak tertimpa.
    pub(crate) fn upsert_procedural_memory(&self, input: &SaveCustomStepInput) -> Result<i64> {
        let existing: Option<(i64, i32)> = self
            .conn
            .query_row(
                "SELECT id, success_count FROM procedural_memory
             WHERE step_type = ?1 AND python_script = ?2 LIMIT 1",
                params![input.step_type, input.python_script],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .ok();

        if let Some((id, count)) = existing {
            self.conn.execute(
                "UPDATE procedural_memory
                 SET success_count        = ?1,
                     avg_improvement      = COALESCE(?2, avg_improvement),
                     last_used            = CURRENT_TIMESTAMP,
                     is_user_created      = ?3,
                     is_library_validated = ?4,
                     validation_reasoning = COALESCE(?5, validation_reasoning)
                 WHERE id = ?6",
                params![
                    count + 1,
                    input.score_improvement,
                    input.is_user_created as i64,
                    input.is_library_validated as i64,
                    input.validation_reasoning,
                    id
                ],
            )?;
            Ok(id)
        } else {
            self.conn.execute(
                "INSERT INTO procedural_memory
                 (step_type, step_name, trigger_condition, dataset_pattern,
                  python_script, success_count, avg_improvement, last_used,
                  is_user_created, source_session_id, is_library_validated, validation_reasoning)
                 VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6, CURRENT_TIMESTAMP, ?7, ?8, ?9, ?10)",
                params![
                    input.step_type,
                    input.step_name,
                    input.trigger_condition,
                    input.dataset_pattern,
                    input.python_script,
                    input.score_improvement,
                    input.is_user_created as i64,
                    input.session_id,
                    input.is_library_validated as i64,
                    input.validation_reasoning
                ],
            )?;
            Ok(self.conn.last_insert_rowid())
        }
    }

    /// Mengambil script prosedural yang relevan berdasarkan step_type.
    /// Custom step user (`is_user_created = 1`) diurutkan lebih awal.
    pub(crate) fn get_procedural_snippets(
        &self,
        step_type: &str,
        limit: usize,
    ) -> Result<Vec<ProceduralSnippet>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, step_type, step_name, trigger_condition, python_script,
                    success_count, avg_improvement, is_user_created,
                    is_library_validated, validation_reasoning
             FROM procedural_memory
             WHERE step_type = ?1
             ORDER BY is_user_created DESC, success_count DESC
             LIMIT ?2",
        )?;
        let rows = stmt.query_map(params![step_type, limit as i64], map_procedural_row)?;
        rows.collect()
    }

    pub(crate) fn get_user_created_procedural_snippets(
        &self,
        limit: usize,
    ) -> Result<Vec<ProceduralSnippet>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, step_type, step_name, trigger_condition, python_script,
                    success_count, avg_improvement, is_user_created,
                    is_library_validated, validation_reasoning
             FROM procedural_memory
             WHERE is_user_created = 1
             ORDER BY success_count DESC, id DESC
             LIMIT ?1",
        )?;
        let rows = stmt.query_map(params![limit as i64], map_procedural_row)?;
        rows.collect()
    }

    /// Memandai procedural step sebagai step library yang valid dan generalizable.
    pub(crate) fn mark_as_library_validated(&self, id: i64, reasoning: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE procedural_memory
             SET is_library_validated = 1,
                 validation_reasoning = ?1
             WHERE id = ?2",
            params![reasoning, id],
        )?;
        Ok(())
    }

    /// Mengambil semua step library yang sudah tervalidasi (`is_library_validated = 1`).
    pub(crate) fn get_validated_library_steps(&self, limit: usize) -> Result<Vec<ProceduralSnippet>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, step_type, step_name, trigger_condition, python_script,
                    success_count, avg_improvement, is_user_created,
                    is_library_validated, validation_reasoning
             FROM procedural_memory
             WHERE is_library_validated = 1
             ORDER BY success_count DESC, id DESC
             LIMIT ?1",
        )?;
        let rows = stmt.query_map(params![limit as i64], map_procedural_row)?;
        rows.collect()
    }

    /// Menambah jumlah penggunaan (success_count) dan memperbarui last_used ketika step dari library dipakai.
    pub(crate) fn increment_library_step_usage(&self, step_type: &str, python_script: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE procedural_memory
             SET success_count = success_count + 1,
                 last_used = CURRENT_TIMESTAMP
             WHERE step_type = ?1 AND python_script = ?2",
            params![step_type, python_script],
        )?;
        Ok(())
    }

    /// Memeriksa apakah script tertentu sudah ada dan tervalidasi di library.
    pub(crate) fn check_script_already_in_library(&self, python_script: &str) -> Result<bool> {
        let count: i64 = self.conn.query_row(
            "SELECT COUNT(*) FROM procedural_memory
             WHERE python_script = ?1 AND is_library_validated = 1",
            params![python_script],
            |r| r.get(0),
        )?;
        Ok(count > 0)
    }

    pub(crate) fn count_library_validated_steps(&self) -> Result<i64> {
        self.conn.query_row(
            "SELECT COUNT(*) FROM procedural_memory WHERE is_library_validated = 1",
            [],
            |r| r.get(0),
        )
    }

    pub(crate) fn count_procedural(&self) -> Result<i64> {
        self.conn
            .query_row("SELECT COUNT(*) FROM procedural_memory", [], |r| r.get(0))
    }

    pub(crate) fn count_user_created_steps(&self) -> Result<i64> {
        self.conn.query_row(
            "SELECT COUNT(*) FROM procedural_memory WHERE is_user_created = 1",
            [],
            |r| r.get(0),
        )
    }
}
