// filepath: src/workspace/quality_gate.rs
//! Gerbang kualitas evaluasi (`DEC-051`): skor uji nyata dibandingkan dengan
//! *majority-class baseline* pada metrik yang sama. Modul ini satu-satunya pemilik
//! resolusi skor/baseline, dipakai promosi katalog step (`step_catalog_service`) dan
//! rekaman `experience_evaluations` (`TICK-939`).

use std::collections::HashMap;
use std::fs::File;
use std::io::{BufRead, BufReader};

use crate::state::AppState;

/// Jenis metrik uji yang boleh dibandingkan dengan baseline-nya sendiri.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TestMetric {
    F1Weighted,
    Accuracy,
}

impl TestMetric {
    pub(crate) fn as_str(self) -> &'static str {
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

#[derive(Debug)]
pub(crate) struct QualityGateScore {
    pub(crate) metric: TestMetric,
    pub(crate) test_score: f64,
    pub(crate) baseline_score: f64,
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
fn majority_proportion_from_csv(csv_path: &str, target_column: &str) -> Option<f64> {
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

/// Skor uji resmi dari payload metrik nyata: `f1_weighted` diutamakan, lalu `accuracy`.
///
/// `f1` generik dan `roc_auc` tidak pernah dipakai karena baseline majority-class-nya
/// tidak setara (fail-closed).
pub(crate) fn resolve_test_metric(metrics: &serde_json::Value) -> Option<(TestMetric, f64)> {
    finite_metric(metrics, "f1_weighted")
        .map(|score| (TestMetric::F1Weighted, score))
        .or_else(|| finite_metric(metrics, "accuracy").map(|score| (TestMetric::Accuracy, score)))
}

fn rounded_majority_baseline(metric: TestMetric, p: f64) -> f64 {
    (metric.majority_baseline(p) * 10_000.0).round() / 10_000.0
}

/// Baseline *majority-class* untuk metrik uji yang sama, fail-closed.
///
/// Prioritas: baseline eksplisit dari evaluasi (mis. data uji harness), lalu distribusi
/// kelas pada payload metrik, lalu proporsi kelas mayoritas dataset sumber. Split
/// 80:20 terstratifikasi mempertahankan kelas mayoritas, sehingga baseline dataset
/// adalah estimasi 0 token yang sah saat evaluasi tidak melaporkan distribusi uji.
pub(crate) fn resolve_baseline_score(
    state: &AppState,
    metrics: &serde_json::Value,
    metric: TestMetric,
) -> Option<f64> {
    let explicit = metrics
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
    if let Some(baseline) = explicit {
        return Some(baseline);
    }

    if let Some(p) = class_distribution(metrics).and_then(majority_proportion_from_counts) {
        return Some(rounded_majority_baseline(metric, p));
    }

    let target_col = state.session.get_target_column().ok().flatten().or_else(|| {
        state
            .session
            .get_objective_spec()
            .ok()
            .flatten()
            .map(|spec| spec.target_column)
    });
    let (Ok(csv), Some(target)) = (state.session.require_source_csv(), target_col) else {
        return None;
    };
    majority_proportion_from_csv(&csv, &target).map(|p| rounded_majority_baseline(metric, p))
}

/// Menetapkan skor uji + baseline untuk jenis metrik yang sama (fail-closed).
///
/// `f1` generik, `roc_auc`, dan `sessions.final_accuracy` mentah tidak pernah dipakai
/// sebagai skor gerbang. Pesan error netral karena modul ini dipakai lintas domain;
/// pemanggil menambahkan konteksnya masing-masing.
pub(crate) fn resolve_quality_gate_score(
    state: &AppState,
    metrics: &serde_json::Value,
) -> Result<QualityGateScore, String> {
    let (metric, test_score) = resolve_test_metric(metrics).ok_or_else(|| {
        "metrik evaluasi tidak memuat skor uji valid 'f1_weighted' atau 'accuracy'.".to_string()
    })?;
    let baseline_score = resolve_baseline_score(state, metrics, metric).ok_or_else(|| {
        format!(
            "baseline {} tidak dapat diverifikasi (fail-closed).",
            metric.as_str()
        )
    })?;
    Ok(QualityGateScore {
        metric,
        test_score,
        baseline_score,
    })
}
