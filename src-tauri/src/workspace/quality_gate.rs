// filepath: src/workspace/quality_gate.rs
//! Gerbang kualitas evaluasi (`DEC-051`): `f1_macro` model dibandingkan ketat
//! terhadap baseline `DummyClassifier(strategy="most_frequent")` yang di-fit pada
//! `y_train` dan dinilai pada `y_test` (`TICK-967`). Modul ini satu-satunya pemilik
//! resolusi skor/baseline, dipakai promosi katalog step (`step_catalog_service`) dan
//! rekaman `experience_evaluations` (`TICK-939`).

use serde_json::Value;

/// Jenis metrik uji yang boleh dibandingkan dengan baseline-nya sendiri.
///
/// `TICK-966`: macro F1 adalah satu-satunya metrik gerbang; `f1_weighted`,
/// `accuracy`, dan `roc_auc` pelengkap (fail-closed bila `f1_macro` absen).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TestMetric {
    F1Macro,
}

impl TestMetric {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::F1Macro => "f1_macro",
        }
    }
}

#[derive(Debug)]
pub(crate) struct QualityGateScore {
    pub(crate) metric: TestMetric,
    pub(crate) test_score: f64,
    pub(crate) baseline_score: f64,
    /// Model memprediksi satu kelas saja (konstan) pada data uji.
    pub(crate) constant_prediction: bool,
}

impl QualityGateScore {
    /// Lolos hanya jika model bukan prediksi konstan dan skornya lebih tinggi
    /// secara ketat dari baseline dummy pada metrik yang sama.
    pub(crate) fn passes(&self) -> bool {
        !self.constant_prediction && self.test_score > self.baseline_score
    }
}

fn finite_metric(metrics: &Value, key: &str) -> Option<f64> {
    metrics
        .get(key)
        .and_then(Value::as_f64)
        .filter(|v| v.is_finite())
}

/// Skor uji resmi dari payload metrik nyata: hanya `f1_macro`.
///
/// `f1_weighted`, `accuracy`, `f1` generik, dan `roc_auc` tidak pernah dipakai
/// sebagai skor gerbang (fail-closed).
pub(crate) fn resolve_test_metric(metrics: &Value) -> Option<(TestMetric, f64)> {
    finite_metric(metrics, "f1_macro").map(|score| (TestMetric::F1Macro, score))
}

/// Baseline dummy dari artifact evaluasi (`TICK-967`), fail-closed.
///
/// Baseline wajib berasal dari output evaluasi (hasil `DummyClassifier` pada
/// `y_test`), bukan proporsi CSV atau `class_counts` sumber. `baseline_metric`
/// yang tidak cocok menolak baseline; alias `dummy_f1_macro` diterima.
pub(crate) fn resolve_baseline_score(metrics: &Value, metric: TestMetric) -> Option<f64> {
    let metric_matches = match metrics.get("baseline_metric") {
        None => true,
        Some(value) => value.as_str() == Some(metric.as_str()),
    };
    if !metric_matches {
        return None;
    }
    ["baseline_score", "dummy_f1_macro"]
        .iter()
        .find_map(|key| finite_metric(metrics, key))
}

/// Confusion matrix sklearn (`rows = y_true`, `columns = y_pred`) dengan hanya
/// satu kolom prediksi non-nol berarti semua prediksi jatuh ke satu kelas.
fn confusion_matrix_is_constant(matrix: &Value) -> bool {
    let Some(rows) = matrix.as_array() else {
        return false;
    };
    if rows.is_empty() {
        return false;
    }
    let mut predicted_nonzero: Vec<bool> = Vec::new();
    for row in rows {
        let Some(cells) = row.as_array() else {
            return false;
        };
        if predicted_nonzero.len() < cells.len() {
            predicted_nonzero.resize(cells.len(), false);
        }
        for (index, cell) in cells.iter().enumerate() {
            if cell.as_f64().is_some_and(|value| value > 0.0) {
                predicted_nonzero[index] = true;
            }
        }
    }
    predicted_nonzero.iter().filter(|&&value| value).count() == 1
}

/// Deteksi prediksi konstan/identik dummy dari artifact evaluasi.
pub(crate) fn is_constant_prediction(metrics: &Value) -> bool {
    if metrics
        .get("constant_prediction")
        .and_then(Value::as_bool)
        == Some(true)
    {
        return true;
    }
    if finite_metric(metrics, "unique_predictions").is_some_and(|value| value == 1.0) {
        return true;
    }
    metrics
        .get("confusion_matrix")
        .is_some_and(confusion_matrix_is_constant)
}

/// Menetapkan skor uji + baseline dummy untuk jenis metrik yang sama (fail-closed).
///
/// `f1_weighted`, `accuracy`, `f1` generik, `roc_auc`, dan `sessions.final_accuracy`
/// mentah tidak pernah dipakai sebagai skor gerbang. Pesan error netral karena modul
/// ini dipakai lintas domain; pemanggil menambahkan konteksnya masing-masing.
pub(crate) fn resolve_quality_gate_score(metrics: &Value) -> Result<QualityGateScore, String> {
    let (metric, test_score) = resolve_test_metric(metrics).ok_or_else(|| {
        "metrik evaluasi tidak memuat skor uji valid 'f1_macro'.".to_string()
    })?;
    let baseline_score = resolve_baseline_score(metrics, metric).ok_or_else(|| {
        format!(
            "baseline {} tidak dapat diverifikasi (fail-closed).",
            metric.as_str()
        )
    })?;
    Ok(QualityGateScore {
        metric,
        test_score,
        baseline_score,
        constant_prediction: is_constant_prediction(metrics),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn baseline_uses_explicit_dummy_artifact_not_csv_or_class_counts() {
        let metrics = json!({
            "f1_macro": 0.70,
            "baseline_score": 0.4869,
            "baseline_metric": "f1_macro",
            "baseline_strategy": "dummy_most_frequent",
            "dummy_f1_macro": 0.4869,
            "class_counts": {"normal": 4226, "high": 228}
        });

        let gate = resolve_quality_gate_score(&metrics).expect("explicit dummy baseline");

        assert_eq!(gate.metric, TestMetric::F1Macro);
        assert!((gate.baseline_score - 0.4869).abs() < 1e-9);
        assert!(gate.passes());
    }

    #[test]
    fn baseline_absent_or_from_class_counts_only_fails_closed() {
        for metrics in [
            json!({ "f1_macro": 0.80 }),
            json!({ "f1_macro": 0.80, "class_counts": {"A": 6, "B": 4} }),
            json!({
                "f1_macro": 0.80,
                "baseline_score": 0.40,
                "baseline_metric": "f1_weighted"
            }),
        ] {
            let error = resolve_quality_gate_score(&metrics)
                .expect_err("baseline artifact wajib fail-closed");
            assert!(error.contains("fail-closed"), "{error}");
        }
    }

    #[test]
    fn dummy_f1_macro_alias_is_accepted() {
        let metrics = json!({ "f1_macro": 0.80, "dummy_f1_macro": 0.4869 });

        let gate = resolve_quality_gate_score(&metrics).expect("alias baseline");

        assert!((gate.baseline_score - 0.4869).abs() < 1e-9);
    }

    #[test]
    fn detects_constant_predictions_from_flags_or_confusion_matrix() {
        assert!(is_constant_prediction(&json!({ "constant_prediction": true })));
        assert!(is_constant_prediction(&json!({ "unique_predictions": 1 })));
        assert!(is_constant_prediction(
            &json!({ "confusion_matrix": [[0, 228], [0, 4226]] })
        ));
        assert!(!is_constant_prediction(
            &json!({ "confusion_matrix": [[180, 48], [100, 4126]] })
        ));
        assert!(!is_constant_prediction(&json!({ "unique_predictions": 2 })));
    }

    #[test]
    fn gate_requires_strictly_greater_score_and_rejects_constant_model() {
        let equal = resolve_quality_gate_score(&json!({
            "f1_macro": 0.4869,
            "baseline_score": 0.4869
        }))
        .expect("equal score gate");
        assert!(!equal.passes());

        let better = resolve_quality_gate_score(&json!({
            "f1_macro": 0.60,
            "baseline_score": 0.4869
        }))
        .expect("better score gate");
        assert!(better.passes());

        let constant = resolve_quality_gate_score(&json!({
            "f1_macro": 0.90,
            "baseline_score": 0.4869,
            "confusion_matrix": [[0, 228], [0, 4226]]
        }))
        .expect("constant gate");
        assert!(constant.constant_prediction);
        assert!(!constant.passes());
    }
}
