// filepath: src/workspace/step_catalog_service.rs
//! Business logic for the centralized dynamic step catalog (`DEC-051`):
//! visible catalog listing, quality-gated promotion (AST + evaluation > majority baseline +
//! slug/anti-duplicate), automatic promotion on session finalize, and archiving.

use std::collections::HashMap;
use std::fs::File;
use std::io::{BufRead, BufReader};

use crate::state::AppState;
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

/// Jenis metrik uji yang boleh dibandingkan dengan baseline-nya sendiri.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum TestMetric {
    F1Weighted,
    Accuracy,
}

impl TestMetric {
    fn as_str(self) -> &'static str {
        match self {
            Self::F1Weighted => "f1_weighted",
            Self::Accuracy => "accuracy",
        }
    }

    /// Baseline majority-class untuk metrik ini dari proporsi kelas mayoritas `p`.
    fn majority_baseline(self, p: f64) -> f64 {
        match self {
            Self::F1Weighted => (2.0 * p * p) / (1.0 + p),
            Self::Accuracy => p,
        }
    }
}

fn finite_metric(metrics: &serde_json::Value, key: &str) -> Option<f64> {
    metrics
        .get(key)
        .and_then(serde_json::Value::as_f64)
        .filter(|v| v.is_finite())
}

/// Proporsi kelas mayoritas dari distribusi jumlah kelas pada data uji.
fn majority_proportion_from_counts(value: &serde_json::Value) -> Option<f64> {
    let counts = value.as_object()?;
    let mut total = 0.0;
    let mut max_count: f64 = 0.0;
    for count in counts.values() {
        let count = count.as_f64().filter(|v| v.is_finite() && *v > 0.0)?;
        total += count;
        if count > max_count {
            max_count = count;
        }
    }
    if total <= 0.0 {
        return None;
    }
    Some(max_count / total)
}

fn class_distribution<'a>(metrics: &'a serde_json::Value) -> Option<&'a serde_json::Value> {
    ["test_class_counts", "class_counts", "class_distribution", "target_distribution"]
        .iter()
        .find_map(|key| metrics.get(*key).filter(|value| value.is_object()))
}

fn parse_csv_line(line: &str) -> Vec<String> {
    let mut fields = Vec::new();
    let mut current = String::new();
    let mut chars = line.chars().peekable();
    let mut in_quotes = false;

    while let Some(ch) = chars.next() {
        match ch {
            '"' if in_quotes => {
                if chars.peek() == Some(&'"') {
                    chars.next();
                    current.push('"');
                } else {
                    in_quotes = false;
                }
            }
            '"' if current.is_empty() => {
                in_quotes = true;
            }
            ',' if !in_quotes => {
                fields.push(current.trim().to_string());
                current.clear();
            }
            '\r' | '\n' if !in_quotes => {}
            _ => current.push(ch),
        }
    }
    fields.push(current.trim().to_string());
    fields
}

/// Menghitung proporsi kelas mayoritas non-kosong langsung dari kolom target CSV lokal.
pub(crate) fn majority_proportion_from_csv(csv_path: &str, target_column: &str) -> Option<f64> {
    let file = File::open(csv_path).ok()?;
    let mut reader = BufReader::new(file);
    let mut header_line = String::new();
    if reader.read_line(&mut header_line).ok()? == 0 {
        return None;
    }
    let headers = parse_csv_line(header_line.trim_start_matches('\u{feff}'));
    let target_idx = headers.iter().position(|h| h == target_column)?;

    let mut counts: HashMap<String, usize> = HashMap::new();
    let mut total = 0usize;
    let mut line = String::new();
    loop {
        line.clear();
        if reader.read_line(&mut line).ok()? == 0 {
            break;
        }
        if line.trim().is_empty() {
            continue;
        }
        let cols = parse_csv_line(&line);
        if let Some(val) = cols.get(target_idx) {
            let trimmed = val.trim();
            if !trimmed.is_empty()
                && !trimmed.eq_ignore_ascii_case("nan")
                && !trimmed.eq_ignore_ascii_case("null")
            {
                *counts.entry(trimmed.to_string()).or_insert(0) += 1;
                total += 1;
            }
        }
    }

    if total == 0 || counts.is_empty() {
        return None;
    }
    let max_count = *counts.values().max()?;
    Some(max_count as f64 / total as f64)
}

#[derive(Debug)]
struct QualityGateScore {
    metric: TestMetric,
    test_score: f64,
    baseline_score: f64,
}

/// Menetapkan skor uji + baseline untuk jenis metrik yang sama (fail-closed).
///
/// Hanya `f1_weighted` atau `accuracy` yang dibandingkan; `f1` generik, `roc_auc`, dan
/// `sessions.final_accuracy` mentah tidak pernah dipakai sebagai skor gerbang.
fn resolve_quality_gate_score(
    state: &AppState,
    metrics: &serde_json::Value,
) -> Result<QualityGateScore, String> {
    let (metric, test_score) = if let Some(score) = finite_metric(metrics, "f1_weighted") {
        (TestMetric::F1Weighted, score)
    } else if let Some(score) = finite_metric(metrics, "accuracy") {
        (TestMetric::Accuracy, score)
    } else {
        return Err(format!(
            "Promosi ditolak oleh quality gate: metrik evaluasi tidak memuat skor uji valid 'f1_weighted' atau 'accuracy'."
        ));
    };

    let mut p = class_distribution(metrics).and_then(majority_proportion_from_counts);

    if p.is_none() {
        // Fallback sementara: baca CSV penuh sampai TICK-939 menyimpan baseline_score split uji.
        let target_col = state.session.get_target_column()?.or_else(|| {
            state
                .session
                .get_objective_spec()
                .ok()
                .flatten()
                .map(|spec| spec.target_column)
        });
        if let (Ok(csv), Some(target)) = (state.session.require_source_csv(), target_col) {
            p = majority_proportion_from_csv(&csv, &target);
        }
    }

    let computed_baseline = p.map(|p| (metric.majority_baseline(p) * 10_000.0).round() / 10_000.0);

    let explicit_baseline = metrics
        .get("baseline_score")
        .or_else(|| metrics.get("majority_baseline"))
        .and_then(serde_json::Value::as_f64)
        .filter(|v| v.is_finite())
        .filter(|_| {
            metrics
                .get("baseline_metric")
                .and_then(serde_json::Value::as_str)
                .map_or(true, |declared| declared == metric.as_str())
        });

    let baseline_score = computed_baseline.or(explicit_baseline).ok_or_else(|| {
        format!(
            "Promosi ditolak oleh quality gate: baseline {} tidak dapat diverifikasi (fail-closed).",
            metric.as_str()
        )
    })?;

    Ok(QualityGateScore {
        metric,
        test_score,
        baseline_score,
    })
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
        .validate_script("", &step_script)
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
    let gate = resolve_quality_gate_score(state, &metrics)?;

    if !(gate.test_score > gate.baseline_score) {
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
