// filepath: src/db/step_catalog.rs
//! SQLite persistence for `custom_step_catalog` (global promoted step types)
//! and `session_step_catalog` (per-session candidate & snapshot step types).

use std::collections::HashSet;

use rusqlite::{params, OptionalExtension, Result, Row};

use super::connection::Database;
use crate::models::{ProjectSessionCatalogStep, ProjectStep};
use crate::workspace::step_catalog::{
    builtin_catalog_entries, canonicalize_step_type, is_valid_step_slug, CatalogMode,
    CustomCatalogStep, SessionCatalogStep, StepCatalogEntry, StepPhase,
};

const CUSTOM_COLUMNS: &str = "step_type, display_name, phase, description, default_technique, status, usage_count, created_at, updated_at";
const SESSION_COLUMNS: &str =
    "step_type, display_name, phase, description, default_technique, origin";

fn parse_phase_or_err(raw: &str, col: usize) -> Result<StepPhase> {
    StepPhase::from_str(raw).ok_or_else(|| {
        rusqlite::Error::FromSqlConversionFailure(
            col,
            rusqlite::types::Type::Text,
            Box::new(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                format!("Invalid step phase: {raw}"),
            )),
        )
    })
}

pub(crate) fn map_custom_catalog_step(row: &Row<'_>) -> Result<CustomCatalogStep> {
    let phase_str: String = row.get(2)?;
    Ok(CustomCatalogStep {
        step_type: row.get(0)?,
        display_name: row.get(1)?,
        phase: parse_phase_or_err(&phase_str, 2)?,
        description: row.get(3)?,
        default_technique: row.get(4)?,
        status: row.get(5)?,
        usage_count: row.get(6)?,
        created_at: row.get(7)?,
        updated_at: row.get(8)?,
    })
}

pub(crate) fn map_session_catalog_step(row: &Row<'_>) -> Result<SessionCatalogStep> {
    let phase_str: String = row.get(2)?;
    Ok(SessionCatalogStep {
        step_type: row.get(0)?,
        display_name: row.get(1)?,
        phase: parse_phase_or_err(&phase_str, 2)?,
        description: row.get(3)?,
        default_technique: row.get(4)?,
        origin: row.get(5)?,
    })
}

pub(super) fn restore_session_catalog_in_tx(
    tx: &rusqlite::Transaction<'_>,
    session_id: &str,
    entries: &[ProjectSessionCatalogStep],
) -> Result<()> {
    for item in entries {
        let Some(entry) = SessionCatalogStep::from_project(item) else {
            continue;
        };
        tx.execute(
            "INSERT OR REPLACE INTO session_step_catalog
             (session_id, step_type, display_name, phase, description, default_technique, origin)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                session_id,
                entry.step_type,
                entry.display_name,
                entry.phase.as_str(),
                entry.description,
                entry.default_technique,
                entry.origin,
            ],
        )?;
    }
    Ok(())
}

impl Database {
    /// Daftar seluruh entri `custom_step_catalog` yang berstatus `'active'`.
    pub(crate) fn list_active_custom_step_catalog(&self) -> Result<Vec<CustomCatalogStep>> {
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {CUSTOM_COLUMNS}
             FROM custom_step_catalog
             WHERE status = 'active'
             ORDER BY usage_count DESC, step_type ASC"
        ))?;
        let rows = stmt.query_map([], map_custom_catalog_step)?;
        rows.collect()
    }

    pub(crate) fn get_custom_step_catalog_entry(
        &self,
        step_type: &str,
    ) -> Result<Option<CustomCatalogStep>> {
        let canonical = canonicalize_step_type(step_type);
        self.conn
            .query_row(
                &format!("SELECT {CUSTOM_COLUMNS} FROM custom_step_catalog WHERE step_type = ?1"),
                params![canonical],
                map_custom_catalog_step,
            )
            .optional()
    }

    /// Menyimpan atau memperbarui definisi step lokal sesi (`candidate` atau `promoted_snapshot`).
    pub(crate) fn upsert_session_catalog_step(
        &self,
        session_id: &str,
        entry: &SessionCatalogStep,
    ) -> Result<()> {
        self.conn.execute(
            "INSERT INTO session_step_catalog
             (session_id, step_type, display_name, phase, description, default_technique, origin)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(session_id, step_type) DO UPDATE SET
                 display_name = excluded.display_name,
                 phase = excluded.phase,
                 description = excluded.description,
                 default_technique = COALESCE(excluded.default_technique, session_step_catalog.default_technique),
                 origin = excluded.origin",
            params![
                session_id,
                entry.step_type,
                entry.display_name,
                entry.phase.as_str(),
                entry.description,
                entry.default_technique,
                entry.origin,
            ],
        )?;
        Ok(())
    }

    pub(crate) fn list_session_catalog_steps(
        &self,
        session_id: &str,
    ) -> Result<Vec<SessionCatalogStep>> {
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {SESSION_COLUMNS}
             FROM session_step_catalog
             WHERE session_id = ?1
             ORDER BY step_type ASC"
        ))?;
        let rows = stmt.query_map(params![session_id], map_session_catalog_step)?;
        rows.collect()
    }

    pub(crate) fn get_session_catalog_step(
        &self,
        session_id: &str,
        step_type: &str,
    ) -> Result<Option<SessionCatalogStep>> {
        let canonical = canonicalize_step_type(step_type);
        self.conn
            .query_row(
                &format!(
                    "SELECT {SESSION_COLUMNS}
                     FROM session_step_catalog
                     WHERE session_id = ?1 AND step_type = ?2"
                ),
                params![session_id, canonical],
                map_session_catalog_step,
            )
            .optional()
    }

    /// Menggabungkan `builtin` + `custom_step_catalog` aktif + `session_step_catalog` sesi aktif
    /// tanpa duplikasi slug.
    ///
    /// Pada `CatalogMode::FrozenBenchmark` hanya entri `builtin` yang dikembalikan: katalog beku
    /// harus benar-benar beku sehingga kandidat/entri kustom sesi tidak bocor ke eksperimen LODO.
    pub(crate) fn list_visible_step_catalog(
        &self,
        session_id: Option<&str>,
        mode: CatalogMode,
    ) -> Result<Vec<StepCatalogEntry>> {
        let mut entries = builtin_catalog_entries();
        if mode == CatalogMode::FrozenBenchmark {
            return Ok(entries);
        }

        let mut seen: HashSet<String> = entries.iter().map(|e| e.step_type.clone()).collect();
        for custom in self.list_active_custom_step_catalog()? {
            if seen.insert(custom.step_type.clone()) {
                entries.push(StepCatalogEntry::from(custom));
            }
        }

        if let Some(sid) = session_id {
            for session_entry in self.list_session_catalog_steps(sid)? {
                if seen.insert(session_entry.step_type.clone()) {
                    entries.push(StepCatalogEntry::from(session_entry));
                }
            }
        }

        Ok(entries)
    }

    /// Mengumpulkan seluruh entri `session_step_catalog` sesi aktif plus snapshot definisi
    /// `custom_step_catalog` yang direferensikan `steps` proyek untuk arsip `.mlflow`.
    pub(crate) fn collect_export_session_catalog(
        &self,
        session_id: &str,
        steps: &[ProjectStep],
    ) -> Result<Vec<ProjectSessionCatalogStep>> {
        let mut result: Vec<ProjectSessionCatalogStep> = self
            .list_session_catalog_steps(session_id)?
            .iter()
            .map(ProjectSessionCatalogStep::from)
            .collect();
        let mut seen: HashSet<String> = result.iter().map(|e| e.step_type.clone()).collect();

        for step in steps {
            let canonical = canonicalize_step_type(&step.step_type);
            if !is_valid_step_slug(&canonical) || seen.contains(&canonical) {
                continue;
            }
            if let Some(custom) = self.get_custom_step_catalog_entry(&canonical)? {
                seen.insert(custom.step_type.clone());
                result.push(ProjectSessionCatalogStep {
                    step_type: custom.step_type,
                    display_name: custom.display_name,
                    phase: custom.phase.as_str().to_string(),
                    description: custom.description,
                    default_technique: custom.default_technique,
                    origin: "promoted_snapshot".to_string(),
                });
            }
        }

        result.sort_unstable_by(|a, b| a.step_type.cmp(&b.step_type));
        Ok(result)
    }

    /// Mempromosikan satu kandidat `session_step_catalog` ke `custom_step_catalog` global
    /// secara atomik dan menandai `origin = 'promoted_snapshot'` di sesi asal.
    pub(crate) fn promote_session_catalog_step_entry(
        &self,
        session_id: &str,
        candidate: &SessionCatalogStep,
    ) -> Result<CustomCatalogStep> {
        let tx = self.conn.unchecked_transaction()?;
        tx.execute(
            "INSERT INTO custom_step_catalog
             (step_type, display_name, phase, description, default_technique, status, usage_count, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, 'active', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
             ON CONFLICT(step_type) DO UPDATE SET
                 display_name = excluded.display_name,
                 phase = excluded.phase,
                 description = excluded.description,
                 default_technique = COALESCE(excluded.default_technique, custom_step_catalog.default_technique),
                 status = 'active',
                 usage_count = custom_step_catalog.usage_count + 1,
                 updated_at = CURRENT_TIMESTAMP",
            params![
                candidate.step_type,
                candidate.display_name,
                candidate.phase.as_str(),
                candidate.description,
                candidate.default_technique,
            ],
        )?;
        tx.execute(
            "UPDATE session_step_catalog
             SET origin = 'promoted_snapshot'
             WHERE session_id = ?1 AND step_type = ?2",
            params![session_id, candidate.step_type],
        )?;
        let saved = tx.query_row(
            &format!("SELECT {CUSTOM_COLUMNS} FROM custom_step_catalog WHERE step_type = ?1"),
            params![candidate.step_type],
            map_custom_catalog_step,
        )?;
        tx.commit()?;
        Ok(saved)
    }

    /// Mengarsipkan entri `custom_step_catalog` (`status = 'archived'`).
    pub(crate) fn archive_custom_step_catalog_entry(&self, step_type: &str) -> Result<bool> {
        let canonical = canonicalize_step_type(step_type);
        let changed = self.conn.execute(
            "UPDATE custom_step_catalog
             SET status = 'archived', updated_at = CURRENT_TIMESTAMP
             WHERE step_type = ?1 AND status != 'archived'",
            params![canonical],
        )?;
        Ok(changed > 0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    fn db() -> Database {
        Database::open(Path::new(":memory:")).expect("open memory db")
    }

    #[test]
    fn frozen_benchmark_returns_only_builtin_entries() {
        let db = db();
        db.create_session("s1", "data.csv").expect("session");
        db.upsert_session_catalog_step(
            "s1",
            &SessionCatalogStep {
                step_type: "session_only_step".into(),
                display_name: "Session Only".into(),
                phase: StepPhase::PostSplitFeature,
                description: "Kandidat sesi.".into(),
                default_technique: None,
                origin: "candidate".into(),
            },
        )
        .expect("session candidate");
        db.promote_session_catalog_step_entry(
            "s1",
            &SessionCatalogStep {
                step_type: "global_custom_step".into(),
                display_name: "Global Custom".into(),
                phase: StepPhase::PreSplit,
                description: "Entri kustom global.".into(),
                default_technique: None,
                origin: "candidate".into(),
            },
        )
        .expect("global custom");

        let interactive = db
            .list_visible_step_catalog(Some("s1"), CatalogMode::Interactive)
            .expect("interactive");
        assert!(interactive.iter().any(|e| e.step_type == "global_custom_step"));
        assert!(interactive.iter().any(|e| e.step_type == "session_only_step"));

        let frozen = db
            .list_visible_step_catalog(Some("s1"), CatalogMode::FrozenBenchmark)
            .expect("frozen");
        assert!(frozen.iter().all(|e| e.origin == crate::workspace::step_catalog::CatalogOrigin::Builtin));
        assert!(!frozen.iter().any(|e| e.step_type == "global_custom_step"));
        assert!(!frozen.iter().any(|e| e.step_type == "session_only_step"));
        assert_eq!(frozen.len(), builtin_catalog_entries().len());
    }
}
