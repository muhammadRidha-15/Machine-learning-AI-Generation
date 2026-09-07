// filepath: src/db/memory.rs
//
// Operasi database untuk Phase 5 — AI Memory & Self-Learning System.
//
// Setiap fungsi di file ini hanya bertanggung jawab atas SATU tabel memori.
// Urutan section:
//   1. Episodic Memory  — rekaman eksperimen per sesi
//   2. Procedural Memory — script Python sukses / custom step user
//   3. Failure Memory   — log eror runtime Python
//   4. Prompt Patches   — draf usulan perubahan system prompt
//   5. Chat Context     — preferensi & konteks user (Mem0-like)
//   6. Stats            — agregasi untuk dashboard Settings
//   7. Unit Tests

use crate::db::connection::Database;
use crate::models::memory::{
    ChatContextSnippet, CreatePromptPatchInput, EpisodicMemoryRecord, FailureWarning, MemoryStats,
    ProceduralSnippet, PromptPatch, SaveCustomStepInput, SaveFailureInput, SimilarExperiment,
    UpsertChatContextInput,
};
use rusqlite::{params, Result};

// ─── 1. Episodic Memory ──────────────────────────────────────────────────────

impl Database {
    /// Menyimpan ringkasan eksperimen saat sesi selesai.
    /// Dipanggil oleh `cmd_finalize_session` setelah model training selesai.
    pub fn save_episodic_memory(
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
    pub fn get_episodic_memories(&self, limit: usize) -> Result<Vec<EpisodicMemoryRecord>> {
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
    pub fn find_similar_experiments(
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
}

// ─── 2. Procedural Memory ────────────────────────────────────────────────────

impl Database {
    /// Menyimpan script Python yang terbukti berhasil.
    /// Jika kombinasi step_type + python_script sudah ada, lakukan update increment success_count.
    /// Jika script berbeda (walau nama sama), buat baris rekaman baru (INSERT) agar history tidak tertimpa.
    pub fn upsert_procedural_memory(&self, input: &SaveCustomStepInput) -> Result<i64> {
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
    pub fn get_procedural_snippets(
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
        let rows = stmt.query_map(params![step_type, limit as i64], |row| {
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
        })?;
        rows.collect()
    }

    pub fn get_user_created_procedural_snippets(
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
        let rows = stmt.query_map(params![limit as i64], |row| {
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
        })?;
        rows.collect()
    }

    /// Memandai procedural step sebagai step library yang valid dan generalizable.
    pub fn mark_as_library_validated(&self, id: i64, reasoning: &str) -> Result<()> {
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
    pub fn get_validated_library_steps(&self, limit: usize) -> Result<Vec<ProceduralSnippet>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, step_type, step_name, trigger_condition, python_script,
                    success_count, avg_improvement, is_user_created,
                    is_library_validated, validation_reasoning
             FROM procedural_memory
             WHERE is_library_validated = 1
             ORDER BY success_count DESC, id DESC
             LIMIT ?1",
        )?;
        let rows = stmt.query_map(params![limit as i64], |row| {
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
        })?;
        rows.collect()
    }

    /// Menambah jumlah penggunaan (success_count) dan memperbarui last_used ketika step dari library dipakai.
    pub fn increment_library_step_usage(&self, step_type: &str, python_script: &str) -> Result<()> {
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
    pub fn check_script_already_in_library(&self, python_script: &str) -> Result<bool> {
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

// ─── 3. Failure Memory ───────────────────────────────────────────────────────

impl Database {
    /// Menyimpan eror runtime Python beserta diagnosisnya.
    /// Jika eror dengan step_type + error_type yang sama sudah ada,
    /// increment occurrence_count dan update resolution.
    pub fn save_or_increment_failure(&self, input: &SaveFailureInput) -> Result<i64> {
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
    pub fn get_failure_warnings(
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
    pub fn get_failure_occurrence_count(&self, step_type: &str, error_type: &str) -> Result<i32> {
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

// ─── 4. Prompt Patches ───────────────────────────────────────────────────────

impl Database {
    /// Membuat draf usulan perubahan system prompt.
    /// Hanya dibuat jika belum ada patch dengan target_file + patch_type yang sama
    /// dalam status 'pending' (mencegah duplikasi).
    pub fn create_prompt_patch_if_not_pending(
        &self,
        input: &CreatePromptPatchInput,
    ) -> Result<Option<i64>> {
        let already_pending: bool = self.conn.query_row(
            "SELECT COUNT(*) > 0 FROM prompt_patches
             WHERE target_file = ?1 AND patch_type = ?2 AND status = 'pending'",
            params![input.target_file, input.patch_type],
            |r| r.get(0),
        )?;

        if already_pending {
            return Ok(None);
        }

        self.conn.execute(
            "INSERT INTO prompt_patches
             (target_file, patch_type, reasoning, original_snippet, proposed_snippet, status)
             VALUES (?1, ?2, ?3, ?4, ?5, 'pending')",
            params![
                input.target_file,
                input.patch_type,
                input.reasoning,
                input.original_snippet,
                input.proposed_snippet
            ],
        )?;
        Ok(Some(self.conn.last_insert_rowid()))
    }

    /// Mengambil semua draf patch yang menunggu persetujuan user.
    pub fn get_pending_prompt_patches(&self) -> Result<Vec<PromptPatch>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, created_at, target_file, patch_type, reasoning,
                    original_snippet, proposed_snippet, status, reviewed_at
             FROM prompt_patches
             WHERE status = 'pending'
             ORDER BY created_at ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(PromptPatch {
                id: row.get(0)?,
                created_at: row.get(1)?,
                target_file: row.get(2)?,
                patch_type: row.get(3)?,
                reasoning: row.get(4)?,
                original_snippet: row.get(5)?,
                proposed_snippet: row.get(6)?,
                status: row.get(7)?,
                reviewed_at: row.get(8)?,
            })
        })?;
        rows.collect()
    }

    /// Memperbarui status patch setelah user menyetujui atau menolak.
    /// Status: "approved" | "rejected"
    pub fn review_prompt_patch(&self, patch_id: i64, approved: bool) -> Result<()> {
        let status = if approved { "approved" } else { "rejected" };
        self.conn.execute(
            "UPDATE prompt_patches
             SET status = ?1, reviewed_at = CURRENT_TIMESTAMP
             WHERE id = ?2",
            params![status, patch_id],
        )?;
        Ok(())
    }

    pub(crate) fn count_pending_patches(&self) -> Result<i64> {
        self.conn.query_row(
            "SELECT COUNT(*) FROM prompt_patches WHERE status = 'pending'",
            [],
            |r| r.get(0),
        )
    }
}

// ─── 5. Chat Context Memory (Mem0-like) ──────────────────────────────────────

impl Database {
    /// Menyimpan atau memperbarui satu fakta/preferensi dari percakapan chat.
    /// Menggunakan UPSERT berdasarkan `context_key` (UNIQUE).
    /// Jika key sudah ada: update value + reset relevance_score ke 1.0.
    pub fn upsert_chat_context(&self, input: &UpsertChatContextInput) -> Result<()> {
        self.conn.execute(
            "INSERT INTO chat_context_memory
             (context_type, context_key, context_value, relevance_score,
              session_id, updated_at)
             VALUES (?1, ?2, ?3, 1.0, ?4, CURRENT_TIMESTAMP)
             ON CONFLICT(context_key) DO UPDATE SET
                 context_value   = excluded.context_value,
                 context_type    = excluded.context_type,
                 relevance_score = 1.0,
                 updated_at      = CURRENT_TIMESTAMP",
            params![
                input.context_type,
                input.context_key,
                input.context_value,
                input.session_id
            ],
        )?;
        Ok(())
    }

    /// Mengambil konteks chat yang relevan berdasarkan keyword matching.
    /// Hasil diurutkan berdasarkan relevance_score (tertinggi dahulu).
    /// Saat diakses, `relevance_score` dinaikkan sedikit (reinforcement).
    pub fn get_relevant_chat_contexts(
        &self,
        query_keywords: &[String],
        limit: usize,
    ) -> Result<Vec<ChatContextSnippet>> {
        if query_keywords.is_empty() {
            return self.get_top_chat_contexts(limit);
        }

        let pattern = format!("%{}%", query_keywords.join("%"));
        let mut stmt = self.conn.prepare(
            "SELECT id, context_type, context_key, context_value, relevance_score, updated_at
             FROM chat_context_memory
             WHERE context_key LIKE ?1 OR context_value LIKE ?1
             ORDER BY relevance_score DESC
             LIMIT ?2",
        )?;
        let rows = stmt.query_map(params![pattern, limit as i64], |row| {
            Ok(ChatContextSnippet {
                id: row.get(0)?,
                context_type: row.get(1)?,
                context_key: row.get(2)?,
                context_value: row.get(3)?,
                relevance_score: row.get(4)?,
                updated_at: row.get(5)?,
            })
        })?;
        let results: Vec<ChatContextSnippet> = rows.collect::<Result<_>>()?;

        // Reinforcement: naikkan score untuk entry yang diakses
        for ctx in &results {
            let _ = self.conn.execute(
                "UPDATE chat_context_memory
                 SET relevance_score = MIN(1.0, relevance_score + 0.1)
                 WHERE id = ?1",
                params![ctx.id],
            );
        }

        Ok(results)
    }

    /// Fallback: ambil top-N context berdasarkan relevance_score saja.
    fn get_top_chat_contexts(&self, limit: usize) -> Result<Vec<ChatContextSnippet>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, context_type, context_key, context_value, relevance_score, updated_at
             FROM chat_context_memory
             ORDER BY relevance_score DESC
             LIMIT ?1",
        )?;
        let rows = stmt.query_map(params![limit as i64], |row| {
            Ok(ChatContextSnippet {
                id: row.get(0)?,
                context_type: row.get(1)?,
                context_key: row.get(2)?,
                context_value: row.get(3)?,
                relevance_score: row.get(4)?,
                updated_at: row.get(5)?,
            })
        })?;
        rows.collect()
    }

    /// Relevance Decay: mengurangi skor semua entry yang tidak diakses
    /// dalam N hari terakhir. Dipanggil saat startup aplikasi.
    /// Entry dengan skor < 0.1 di-prune untuk menjaga database ringkas.
    pub fn apply_chat_context_decay(&self, stale_days: i64) -> Result<()> {
        self.conn.execute(
            "UPDATE chat_context_memory
             SET relevance_score = relevance_score * 0.95
             WHERE julianday('now') - julianday(updated_at) > ?1",
            params![stale_days],
        )?;
        self.conn.execute(
            "DELETE FROM chat_context_memory WHERE relevance_score < 0.1",
            [],
        )?;
        Ok(())
    }

    /// Menghapus satu entry chat context berdasarkan context_key.
    pub fn delete_chat_context_by_key(&self, context_key: &str) -> Result<()> {
        self.conn.execute(
            "DELETE FROM chat_context_memory WHERE context_key = ?1",
            params![context_key],
        )?;
        Ok(())
    }

    pub(crate) fn count_chat_contexts(&self) -> Result<i64> {
        self.conn
            .query_row("SELECT COUNT(*) FROM chat_context_memory", [], |r| r.get(0))
    }
}

// ─── 6. Stats & Clear ───────────────────────────────────────────────────────

impl Database {
    /// Mengambil statistik jumlah entri di semua tabel memori.
    /// Digunakan oleh dashboard Settings untuk menampilkan status memori.
    pub fn get_memory_stats(&self) -> Result<MemoryStats> {
        Ok(MemoryStats {
            procedural_count: self.count_procedural()?,
            user_created_steps_count: self.count_user_created_steps()?,
            library_validated_count: self.count_library_validated_steps()?,
            episodic_count: self.conn.query_row(
                "SELECT COUNT(*) FROM episodic_memory",
                [],
                |r| r.get(0),
            )?,
            failure_count: self.count_failures()?,
            pending_patches_count: self.count_pending_patches()?,
            chat_context_count: self.count_chat_contexts()?,
        })
    }

    /// Menghapus semua entri di satu tipe memori tertentu.
    /// memory_type: "procedural" | "episodic" | "failure" | "chat_context" | "patches" | "all"
    pub fn clear_memory(&self, memory_type: &str) -> Result<()> {
        match memory_type {
            "procedural" => {
                self.conn.execute("DELETE FROM procedural_memory", [])?;
            }
            "episodic" => {
                self.conn.execute("DELETE FROM episodic_memory", [])?;
            }
            "failure" => {
                self.conn.execute("DELETE FROM failure_memory", [])?;
            }
            "chat_context" => {
                self.conn.execute("DELETE FROM chat_context_memory", [])?;
            }
            "patches" => {
                self.conn.execute("DELETE FROM prompt_patches", [])?;
            }
            "all" => {
                self.conn.execute_batch(
                    "DELETE FROM procedural_memory;
                     DELETE FROM episodic_memory;
                     DELETE FROM failure_memory;
                     DELETE FROM prompt_patches;
                     DELETE FROM chat_context_memory;
                     DELETE FROM sqlite_sequence WHERE name IN ('procedural_memory', 'episodic_memory', 'failure_memory', 'prompt_patches', 'chat_context_memory');"
                )?;
            }
            _ => {}
        }
        let _ = self.conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
        let _ = self.conn.execute_batch("VACUUM;");
        Ok(())
    }
}

// ─── 7. Unit Tests ───────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    fn open_test_db() -> Database {
        let db = Database::open(Path::new(":memory:")).expect("Failed to open in-memory DB");
        db.conn.execute_batch("PRAGMA foreign_keys = OFF;").unwrap();
        db
    }

    // ── Episodic Memory ──────────────────────────────────────────────────────

    #[test]
    fn episodic_save_and_retrieve() {
        let db = open_test_db();
        let session_id = "sess-001";

        db.conn
            .execute(
                "INSERT INTO sessions (id, dataset_name) VALUES (?1, ?2)",
                params![session_id, "test.csv"],
            )
            .unwrap();

        let id = db
            .save_episodic_memory(
                session_id,
                "test.csv",
                Some("abc123"),
                "{}",
                "classification",
                Some("RandomForest"),
                "[{\"step\":\"imputation\"}]",
                Some(0.91),
                Some("f1_score"),
            )
            .unwrap();
        assert!(id > 0);

        let records = db.get_episodic_memories(10).unwrap();
        assert_eq!(records.len(), 1);
        assert_eq!(records[0].dataset_name, "test.csv");
        assert_eq!(records[0].problem_type, "classification");
        assert_eq!(records[0].final_accuracy, Some(0.91));
    }

    #[test]
    fn episodic_find_similar_by_problem_type() {
        let db = open_test_db();
        db.save_episodic_memory(
            "s1",
            "a.csv",
            None,
            "{}",
            "regression",
            Some("LinearRegression"),
            "[]",
            Some(0.85),
            Some("rmse"),
        )
        .unwrap();
        db.save_episodic_memory(
            "s2",
            "b.csv",
            None,
            "{}",
            "classification",
            Some("SVM"),
            "[]",
            Some(0.78),
            Some("f1_score"),
        )
        .unwrap();

        let similar = db.find_similar_experiments("regression", None, 5).unwrap();
        assert_eq!(similar.len(), 1);
        assert_eq!(similar[0].algorithm, Some("LinearRegression".into()));
    }

    // ── Procedural Memory ────────────────────────────────────────────────────

    #[test]
    fn procedural_upsert_saves_new_entry() {
        let db = open_test_db();
        let input = SaveCustomStepInput {
            step_type: "encoding".into(),
            step_name: "label_encode".into(),
            python_script: "df['col'] = df['col'].astype('category').cat.codes".into(),
            trigger_condition: "high_cardinality == true".into(),
            dataset_pattern: None,
            score_improvement: 0.03,
            session_id: "sess-002".into(),
            is_user_created: true,
            is_library_validated: false,
            validation_reasoning: None,
        };
        db.upsert_procedural_memory(&input).unwrap();

        let snippets = db.get_procedural_snippets("encoding", 5).unwrap();
        assert_eq!(snippets.len(), 1);
        assert!(snippets[0].is_user_created);
        assert_eq!(snippets[0].avg_improvement, Some(0.03));
    }

    #[test]
    fn procedural_user_created_sorted_first() {
        let db = open_test_db();

        let ai_step = SaveCustomStepInput {
            step_type: "scaling".into(),
            step_name: "standard_scale".into(),
            python_script: "from sklearn.preprocessing import StandardScaler".into(),
            trigger_condition: "numeric_cols > 0".into(),
            dataset_pattern: None,
            score_improvement: 0.01,
            session_id: "s1".into(),
            is_user_created: false,
            is_library_validated: false,
            validation_reasoning: None,
        };
        db.upsert_procedural_memory(&ai_step).unwrap();

        let user_step = SaveCustomStepInput {
            step_type: "scaling".into(),
            step_name: "robust_scale_user".into(),
            python_script: "from sklearn.preprocessing import RobustScaler".into(),
            trigger_condition: "has_outliers == true".into(),
            dataset_pattern: None,
            score_improvement: 0.05,
            session_id: "s2".into(),
            is_user_created: true,
            is_library_validated: false,
            validation_reasoning: None,
        };
        db.upsert_procedural_memory(&user_step).unwrap();

        let snippets = db.get_procedural_snippets("scaling", 5).unwrap();
        assert_eq!(snippets.len(), 2);
        assert!(
            snippets[0].is_user_created,
            "User-created harus urutan pertama"
        );
    }

    // ── Failure Memory ───────────────────────────────────────────────────────

    #[test]
    fn failure_save_and_increment_occurrence() {
        let db = open_test_db();
        let input = SaveFailureInput {
            session_id: None,
            step_type: "encoding".into(),
            trigger_condition: None,
            failed_script: "pd.get_dummies(df)".into(),
            error_type: "ValueError".into(),
            error_message: "Too many categories".into(),
            resolution: None,
            dataset_profile: None,
        };

        db.save_or_increment_failure(&input).unwrap();
        db.save_or_increment_failure(&input).unwrap();

        let count = db
            .get_failure_occurrence_count("encoding", "ValueError")
            .unwrap();
        assert_eq!(count, 2);
    }

    #[test]
    fn failure_get_warnings_for_step_type() {
        let db = open_test_db();
        let input = SaveFailureInput {
            session_id: None,
            step_type: "imputation".into(),
            trigger_condition: None,
            failed_script: "df.fillna(df.mean())".into(),
            error_type: "TypeError".into(),
            error_message: "Cannot infer missing value".into(),
            resolution: Some("Use median for skewed columns".into()),
            dataset_profile: None,
        };
        db.save_or_increment_failure(&input).unwrap();

        let warnings = db.get_failure_warnings("imputation", 5).unwrap();
        assert_eq!(warnings.len(), 1);
        assert_eq!(warnings[0].error_type, "TypeError");
        assert!(warnings[0].resolution.is_some());
    }

    // ── Prompt Patches ───────────────────────────────────────────────────────

    #[test]
    fn prompt_patch_create_and_approve() {
        let db = open_test_db();
        let input = CreatePromptPatchInput {
            target_file: "ai-reference/prompts/plan-pipeline.system.md".into(),
            patch_type: "rule_addition".into(),
            reasoning: "Eror encoding berulang 2x".into(),
            original_snippet: None,
            proposed_snippet: "RULE: Periksa unique_count sebelum encoding.".into(),
        };

        let id = db.create_prompt_patch_if_not_pending(&input).unwrap();
        assert!(id.is_some());

        let patches = db.get_pending_prompt_patches().unwrap();
        assert_eq!(patches.len(), 1);
        assert_eq!(patches[0].status, "pending");

        db.review_prompt_patch(patches[0].id, true).unwrap();

        let patches_after = db.get_pending_prompt_patches().unwrap();
        assert_eq!(
            patches_after.len(),
            0,
            "Patch approved tidak muncul lagi di pending"
        );
    }

    #[test]
    fn prompt_patch_no_duplicate_pending() {
        let db = open_test_db();
        let input = CreatePromptPatchInput {
            target_file: "prompts/plan.md".into(),
            patch_type: "rule_addition".into(),
            reasoning: "test".into(),
            original_snippet: None,
            proposed_snippet: "new rule".into(),
        };

        let first = db.create_prompt_patch_if_not_pending(&input).unwrap();
        let second = db.create_prompt_patch_if_not_pending(&input).unwrap();

        assert!(first.is_some());
        assert!(second.is_none(), "Tidak boleh ada duplikasi patch pending");
    }

    // ── Chat Context Memory ──────────────────────────────────────────────────

    #[test]
    fn chat_context_upsert_no_duplicate_key() {
        let db = open_test_db();
        let input = UpsertChatContextInput {
            context_type: "user_preference".into(),
            context_key: "preferred_algorithm".into(),
            context_value: "Random Forest".into(),
            session_id: None,
        };
        db.upsert_chat_context(&input).unwrap();

        let updated = UpsertChatContextInput {
            context_value: "Gradient Boosting".into(),
            ..input
        };
        db.upsert_chat_context(&updated).unwrap();

        let count = db.count_chat_contexts().unwrap();
        assert_eq!(count, 1, "UPSERT tidak boleh duplikasi key");

        let contexts = db.get_relevant_chat_contexts(&[], 5).unwrap();
        assert_eq!(contexts[0].context_value, "Gradient Boosting");
    }

    #[test]
    fn chat_context_decay_removes_stale_entries() {
        let db = open_test_db();

        db.conn
            .execute(
                "INSERT INTO chat_context_memory
             (context_type, context_key, context_value, relevance_score, updated_at)
             VALUES ('user_preference', 'old_pref', 'SVM', 0.05,
                     datetime('now', '-30 days'))",
                [],
            )
            .unwrap();

        db.conn
            .execute(
                "INSERT INTO chat_context_memory
             (context_type, context_key, context_value, relevance_score, updated_at)
             VALUES ('user_preference', 'new_pref', 'XGBoost', 1.0, CURRENT_TIMESTAMP)",
                [],
            )
            .unwrap();

        db.apply_chat_context_decay(7).unwrap();

        let count = db.count_chat_contexts().unwrap();
        assert_eq!(count, 1, "Entry lama dengan score < 0.1 harus di-prune");
    }

    // ── Stats & Clear ────────────────────────────────────────────────────────

    #[test]
    fn memory_stats_reflects_all_tables() {
        let db = open_test_db();

        db.upsert_procedural_memory(&SaveCustomStepInput {
            step_type: "scaling".into(),
            step_name: "minmax".into(),
            python_script: "scaler.fit_transform(df)".into(),
            trigger_condition: "numeric".into(),
            dataset_pattern: None,
            score_improvement: 0.02,
            session_id: "s1".into(),
            is_user_created: false,
            is_library_validated: false,
            validation_reasoning: None,
        })
        .unwrap();

        db.upsert_chat_context(&UpsertChatContextInput {
            context_type: "user_preference".into(),
            context_key: "pref_metric".into(),
            context_value: "f1_score".into(),
            session_id: None,
        })
        .unwrap();

        let stats = db.get_memory_stats().unwrap();
        assert_eq!(stats.procedural_count, 1);
        assert_eq!(stats.chat_context_count, 1);
        assert_eq!(stats.episodic_count, 0);
        assert_eq!(stats.failure_count, 0);
    }

    #[test]
    fn library_validated_queries_work() {
        let db = open_test_db();
        let input = SaveCustomStepInput {
            step_type: "custom".into(),
            step_name: "custom_clean".into(),
            python_script: "df = df.dropna()".into(),
            trigger_condition: "always".into(),
            dataset_pattern: None,
            score_improvement: 0.05,
            session_id: "s1".into(),
            is_user_created: true,
            is_library_validated: false,
            validation_reasoning: None,
        };
        let id = db.upsert_procedural_memory(&input).unwrap();
        assert!(!db
            .check_script_already_in_library("df = df.dropna()")
            .unwrap());

        db.mark_as_library_validated(id, "Generalizable cleaning step")
            .unwrap();
        assert!(db
            .check_script_already_in_library("df = df.dropna()")
            .unwrap());

        let validated = db.get_validated_library_steps(10).unwrap();
        assert_eq!(validated.len(), 1);
        assert_eq!(
            validated[0].validation_reasoning.as_deref(),
            Some("Generalizable cleaning step")
        );

        db.increment_library_step_usage("custom", "df = df.dropna()")
            .unwrap();
        let validated_after = db.get_validated_library_steps(10).unwrap();
        assert_eq!(validated_after[0].success_count, 2);

        let stats = db.get_memory_stats().unwrap();
        assert_eq!(stats.library_validated_count, 1);
    }

    #[test]
    fn clear_memory_chat_context_only() {
        let db = open_test_db();

        db.upsert_chat_context(&UpsertChatContextInput {
            context_type: "user_preference".into(),
            context_key: "algo".into(),
            context_value: "XGBoost".into(),
            session_id: None,
        })
        .unwrap();

        db.upsert_procedural_memory(&SaveCustomStepInput {
            step_type: "scaling".into(),
            step_name: "mm".into(),
            python_script: "x".into(),
            trigger_condition: "y".into(),
            dataset_pattern: None,
            score_improvement: 0.0,
            session_id: "s".into(),
            is_user_created: false,
            is_library_validated: false,
            validation_reasoning: None,
        })
        .unwrap();

        db.clear_memory("chat_context").unwrap();

        let stats = db.get_memory_stats().unwrap();
        assert_eq!(stats.chat_context_count, 0, "Chat context harus bersih");
        assert_eq!(
            stats.procedural_count, 1,
            "Procedural memory harus tetap utuh"
        );
    }
}
