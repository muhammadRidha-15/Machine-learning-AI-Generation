// filepath: src/workspace/step_catalog_service.rs
//! Business logic for the centralized dynamic step catalog (`DEC-051`):
//! visible catalog listing, quality-gated promotion (AST + evaluation > dummy macro-F1 baseline +
//! slug/anti-duplicate), automatic promotion on session finalize, and archiving.

use crate::state::AppState;
use crate::workspace::quality_gate::resolve_quality_gate_score;
#[cfg(test)]
use crate::workspace::quality_gate::TestMetric;
use crate::workspace::step_catalog::{
    canonicalize_step_type, is_builtin_or_alias, is_valid_step_slug, CatalogMode,
    SessionCatalogStep, StepCatalogEntry,
};

/// Daftar katalog yang terlihat untuk sesi aktif.
pub(crate) fn list_visible_step_catalog_inner(
    state: &AppState,
) -> Result<Vec<StepCatalogEntry>, String> {
    let active_session_id = state
        .session
        .get_current_session()?
        .map(|session| session.id);
    let db = state.db()?;
    db.list_visible_step_catalog(active_session_id.as_deref(), state.catalog_mode)
        .map_err(|error| format!("Gagal memuat katalog step: {error}"))
}

/// Menjalankan seluruh gerbang kualitas untuk satu kandidat step pada sesi aktif.
async fn run_quality_gates(
    state: &AppState,
    session_id: &str,
    candidate: &SessionCatalogStep,
) -> Result<(), String> {
    let canonical = &candidate.step_type;

    let (step_summary, eval_summary, live_metrics) = {
        let db = state.db()?;
        let step_summary = db
            .get_step_execution_summary_by_type(session_id, canonical)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| {
                format!("Step '{canonical}' tidak ditemukan pada pipeline sesi aktif.")
            })?;
        let eval_summary = db
            .get_step_execution_summary_by_type(session_id, "evaluation")
            .map_err(|e| e.to_string())?;
        let live_metrics = state
            .session
            .get_last_training_result()?
            .and_then(|res| res.get("metrics").cloned());
        (step_summary, eval_summary, live_metrics)
    };

    if step_summary.status != "success" {
        return Err(format!(
            "Step '{canonical}' belum berhasil dieksekusi di kernel (status: {}).",
            step_summary.status
        ));
    }
    let step_script = step_summary
        .generated_script
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| format!("Step '{canonical}' tidak memiliki skrip tervalidasi."))?;

    let eval_summary = eval_summary.ok_or_else(|| {
        "Pipeline belum memiliki tahap evaluation; promosi ditolak sebelum evaluasi akhir."
            .to_string()
    })?;
    if eval_summary.status != "success" {
        return Err(format!(
            "Tahap evaluation belum selesai sukses (status: {}); promosi hanya dibuka pasca-evaluasi.",
            eval_summary.status
        ));
    }

    // Gate 1: Validasi AST wajib lolos via POST /validate
    state
        .python_client
        .validate_script("", &step_script, Some(&canonical))
        .await
        .map_err(|error| format!("Promosi ditolak karena validasi AST gagal: {error}"))?;

    // Gate 2: Skor uji evaluasi harus valid dan melampaui majority-class baseline metrik yang sama
    let metrics = eval_summary
        .execution_output
        .and_then(|output| output.get("metrics").cloned())
        .or(live_metrics)
        .ok_or_else(|| {
            "Promosi ditolak oleh quality gate: metrik evaluasi tidak tersedia.".to_string()
        })?;
    let gate = resolve_quality_gate_score(&metrics)
        .map_err(|error| format!("Promosi ditolak oleh quality gate: {error}"))?;

    if gate.constant_prediction {
        return Err(
            "Promosi ditolak oleh quality gate: prediksi model konstan/identik dummy."
                .to_string(),
        );
    }
    if !gate.passes() {
        return Err(format!(
            "Promosi ditolak oleh quality gate: {} uji ({:.4}) tidak melampaui baseline {} ({:.4}).",
            gate.metric.as_str(),
            gate.test_score,
            gate.metric.as_str(),
            gate.baseline_score
        ));
    }
    Ok(())
}

/// Promosi eksplisit satu kandidat sesi (memerlukan konfirmasi pengguna).
pub(crate) async fn promote_session_catalog_step_inner(
    state: &AppState,
    step_type: &str,
    user_confirmed: bool,
) -> Result<StepCatalogEntry, String> {
    if state.catalog_mode == CatalogMode::FrozenBenchmark {
        return Err(
            "Katalog dalam mode benchmark beku (FrozenBenchmark); promosi step baru ditolak."
                .to_string(),
        );
    }
    if !user_confirmed {
        return Err(
            "Konfirmasi eksplisit pengguna diperlukan sebelum mempromosikan step ke katalog global."
                .to_string(),
        );
    }

    let trimmed = step_type.trim();
    let canonical = canonicalize_step_type(trimmed);
    if !is_valid_step_slug(&canonical) {
        return Err(format!(
            "Slug step_type '{trimmed}' tidak valid. Gunakan snake_case (^[a-z][a-z0-9_]{{1,48}}$)."
        ));
    }
    if is_builtin_or_alias(trimmed) {
        return Err(format!(
            "Slug '{trimmed}' bertabrakan dengan step bawaan atau alias kanonik '{canonical}'."
        ));
    }

    let session = state
        .session
        .get_current_session()?
        .ok_or_else(|| "Tidak ada sesi aktif untuk mempromosikan step.".to_string())?;

    let candidate = {
        let db = state.db()?;
        if let Some(existing) = db
            .get_custom_step_catalog_entry(&canonical)
            .map_err(|e| e.to_string())?
        {
            if existing.status == "active" {
                return Err(format!(
                    "Step '{canonical}' sudah aktif di katalog global; duplikat ditolak."
                ));
            }
        }
        db.get_session_catalog_step(&session.id, &canonical)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| {
                format!("Kandidat step '{canonical}' tidak ditemukan pada katalog sesi aktif.")
            })?
    };

    run_quality_gates(state, &session.id, &candidate).await?;

    let db = state.db()?;
    let promoted = db
        .promote_session_catalog_step_entry(&session.id, &candidate)
        .map_err(|error| format!("Gagal mempromosikan step ke katalog global: {error}"))?;
    Ok(StepCatalogEntry::from(promoted))
}

/// Promosi otomatis fail-closed seluruh kandidat sesi yang memenuhi syarat saat finalisasi.
///
/// Hanya berlaku pada `CatalogMode::Interactive`; setiap kegagalan gerbang dilewati dengan
/// log warning dan tidak pernah menggagalkan finalisasi sesi.
pub(crate) async fn promote_eligible_session_candidates(
    state: &AppState,
    session_id: &str,
) -> usize {
    if state.catalog_mode != CatalogMode::Interactive {
        return 0;
    }

    let (candidates, approved_types) = {
        let Ok(db) = state.db() else { return 0 };
        let Ok(candidates) = db.list_session_catalog_steps(session_id) else {
            return 0;
        };
        let approved_types: Vec<String> = db
            .get_session_steps(session_id)
            .map(|steps| {
                steps
                    .into_iter()
                    .filter(|step| step.user_decision.as_deref() == Some("approved"))
                    .map(|step| canonicalize_step_type(&step.step_type))
                    .collect()
            })
            .unwrap_or_default();
        (candidates, approved_types)
    };

    let mut promoted = 0usize;
    for candidate in candidates {
        if candidate.origin != "candidate" {
            continue;
        }
        if !approved_types.iter().any(|t| t == &candidate.step_type) {
            continue;
        }
        if is_builtin_or_alias(&candidate.step_type)
            || !is_valid_step_slug(&candidate.step_type)
        {
            continue;
        }
        if let Err(error) = run_quality_gates(state, session_id, &candidate).await {
            eprintln!(
                "[step-catalog] Warning: kandidat '{}' tidak dipromosikan otomatis saat finalisasi: {error}",
                candidate.step_type
            );
            continue;
        }
        let saved = state
            .db()
            .and_then(|db| {
                db.promote_session_catalog_step_entry(session_id, &candidate)
                    .map_err(|e| e.to_string())
            });
        match saved {
            Ok(_) => promoted += 1,
            Err(error) => eprintln!(
                "[step-catalog] Warning: gagal mempromosikan kandidat '{}': {error}",
                candidate.step_type
            ),
        }
    }
    promoted
}

/// Mengarsipkan entri katalog kustom global.
pub(crate) fn archive_step_catalog_entry_inner(
    state: &AppState,
    step_type: &str,
) -> Result<(), String> {
    if state.catalog_mode == CatalogMode::FrozenBenchmark {
        return Err(
            "Katalog dalam mode benchmark beku (FrozenBenchmark); pengarsipan tidak diizinkan."
                .to_string(),
        );
    }
    let trimmed = step_type.trim();
    if is_builtin_or_alias(trimmed) {
        return Err(format!("Step bawaan '{trimmed}' tidak dapat diarsipkan."));
    }
    let db = state.db()?;
    let archived = db
        .archive_custom_step_catalog_entry(trimmed)
        .map_err(|error| format!("Gagal mengarsipkan entri katalog: {error}"))?;
    if !archived {
        return Err(format!(
            "Entri katalog kustom '{trimmed}' tidak ditemukan atau sudah diarsipkan."
        ));
    }
    Ok(())
}


#[cfg(test)]
mod tests;
