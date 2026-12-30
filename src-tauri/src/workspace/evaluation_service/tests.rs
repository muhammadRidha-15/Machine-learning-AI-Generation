// filepath: src/workspace/evaluation_service/tests.rs

use std::path::Path;

use serde_json::json;

use super::*;
use crate::db::Database;
use crate::models::{DatasetProfile, PlannedStep, SessionInfo};

fn profile() -> DatasetProfile {
    DatasetProfile {
        shape: vec![20, 2],
        columns: vec!["feature".to_string(), "target".to_string()],
        dtypes: json!({}),
        missing_values: json!({}),
        missing_ratio: json!({}),
        numeric_cols: vec!["feature".to_string()],
        categorical_cols: vec![],
        text_cols: vec![],
        unique_counts: json!({}),
        sample: json!([]),
        problem_type: Some("classification".to_string()),
        target_candidates: vec!["target".to_string()],
    }
}

fn evaluation_step(order: i32) -> PlannedStep {
    PlannedStep {
        id: "st-eval".to_string(),
        step_type: "evaluation".to_string(),
        step_name: "Evaluasi".to_string(),
        step_order: order,
        reason: "Evaluasi".to_string(),
        technique_reason: None,
        recommended_technique: None,
        user_decision: None,
        generated_script: Some("print('ok')".to_string()),
        parameters: None,
        memory_used: None,
        columns_affected: None,
    }
}

/// Metrik dari stdout nyata skrip evaluasi, bukan JSON sintetis.
fn stdout_metrics(stdout: &str) -> serde_json::Value {
    crate::commands::pipeline::execution::extract_metrics_from_stdout(stdout)
        .expect("stdout evaluasi harus menghasilkan metrik")
}

/// Step preprocessing approve yang memberi pipeline jalur promosi
/// `procedural_memory` saat evaluasi berstatus `verified`.
fn prep_step(order: i32) -> PlannedStep {
    PlannedStep {
        id: "st-prep".to_string(),
        step_type: "currency_normalize".to_string(),
        step_name: "Normalisasi".to_string(),
        step_order: order,
        reason: "Bersihkan simbol".to_string(),
        technique_reason: None,
        recommended_technique: None,
        user_decision: None,
        generated_script: Some("df['price'] = df['price'].astype(float)".to_string()),
        parameters: None,
        memory_used: None,
        columns_affected: None,
    }
}

fn state_with(metrics: serde_json::Value) -> AppState {
    state_of(metrics, &[evaluation_step(1)])
}

fn state_of(metrics: serde_json::Value, steps: &[PlannedStep]) -> AppState {
    let db = Database::open(Path::new(":memory:")).expect("open test database");
    db.create_session("s1", "data.csv").expect("create session");
    db.create_pipeline_steps("s1", steps).expect("create steps");
    for step in steps.iter().filter(|step| step.id != "st-eval") {
        db.update_step_status(&step.id, "success").expect("prep success");
        db.update_step_decision(&step.id, "approved").expect("approve prep");
    }
    db.update_step_status("st-eval", "success").expect("eval success");
    db.save_step_execution_output("st-eval", &json!({ "metrics": metrics }))
        .expect("save eval output");
    let state = AppState::test_state(db).expect("create test state");
    state
        .session
        .store_upload(
            "data.csv".to_string(),
            None,
            profile(),
            SessionInfo {
                id: "s1".to_string(),
                dataset_name: "data.csv".to_string(),
            },
        )
        .expect("seed active workspace");
    state
}

#[tokio::test]
async fn verified_finalize_records_template_provenance_and_review_cost() {
    // Rantai runtime nyata: `F1-Macro` di stdout -> `f1_macro` -> verified.
    let state = state_with(stdout_metrics(
        "Accuracy: 0.8800
F1-Macro: 0.8800
Baseline F1-Macro: 0.5000
",
    ));
    {
        let db = state.db().expect("db");
        db.conn
            .execute_batch(
                "INSERT INTO pipeline_templates (id, step_type, version, status, code_template, params_schema, capabilities, fingerprint)
                 VALUES (7, 'scaling', 2, 'active', 'pass', '{}', '[]', 'fp');
                 UPDATE pipeline_steps
                    SET template_id = 7, template_version = 2, render_mode = 'template',
                        fallback_used = 0, token_input = 1000, token_output = 200, llm_calls = 2,
                        ast_retry_count = 5
                  WHERE id = 'st-eval';
                 INSERT INTO step_parameter_review_selections
                    (step_id, script_hash, selected_ids_json, llm_calls, token_input, token_output, duration_ms)
                 VALUES ('st-eval', 'h', '[\"a\",\"b\"]', 1, NULL, NULL, 42);",
            )
            .expect("seed provenance");
    }

    let finalized = finalize_current_session(&state)
        .await
        .expect("finalize");

    assert!(finalized.recorded);
    let improvement = finalized.score_improvement.expect("verified improvement");
    assert!((improvement - 0.38).abs() < 1e-9);

    let db = state.db().expect("db");
    let row: (i64, i64, String, Option<f64>, i64, Option<i64>, Option<i64>, i64, i64, String, Option<i64>, Option<i64>, i64, i64) = db
        .conn
        .query_row(
            "SELECT template_id, template_version, status, test_score,
                    review_calls, review_token_input, review_token_output,
                    review_duration_ms, review_candidates,
                    metric_name, token_input, token_output, llm_calls, ast_retry_count
             FROM experience_evaluations",
            [],
            |row| {
                Ok((
                    row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?,
                    row.get(5)?, row.get(6)?, row.get(7)?, row.get(8)?,
                    row.get(9)?, row.get(10)?, row.get(11)?, row.get(12)?, row.get(13)?,
                ))
            },
        )
        .expect("evaluation row");
    // Pemeriksaan parameter tanpa laporan token tetap `llm_calls` nyata, token `NULL`.
    assert_eq!(row.0, 7);
    assert_eq!(row.1, 2);
    assert_eq!(row.2, "verified");
    assert_eq!(row.3, Some(0.88));
    assert_eq!(row.4, 1);
    assert_eq!((row.5, row.6), (None, None));
    assert_eq!(row.7, 42);
    assert_eq!(row.8, 2);
    // Biaya review terpisah: token generasi asli tetap utuh walau review tidak melapor token.
    assert_eq!(row.9, "f1_macro");
    assert_eq!((row.10, row.11, row.12, row.13), (Some(1000), Some(200), 2, 5));

    let baseline_score: Option<f64> = db
        .conn
        .query_row(
            "SELECT baseline_score FROM experience_evaluations",
            [],
            |row| row.get(0),
        )
        .expect("baseline score recorded");
    assert_eq!(baseline_score, Some(0.5));
}

#[tokio::test]
async fn constant_prediction_is_low_quality_even_when_score_exceeds_baseline() {
    let state = state_of(
        json!({
            "f1_macro": 0.95,
            "baseline_score": 0.4869,
            "baseline_metric": "f1_macro",
            "unique_predictions": 1,
            "confusion_matrix": [[0, 228], [0, 4226]]
        }),
        &[prep_step(1), evaluation_step(2)],
    );

    let finalized = finalize_current_session(&state).await.expect("finalize");

    assert_eq!(finalized.score_improvement, None);
    let db = state.db().expect("db");
    let row: (String, Option<f64>, Option<f64>) = db
        .conn
        .query_row(
            "SELECT status, test_score, baseline_score FROM experience_evaluations",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .expect("evaluation row");
    assert_eq!(row, ("low_quality".to_string(), Some(0.95), Some(0.4869)));
    let procedurals: i64 = db
        .conn
        .query_row("SELECT COUNT(*) FROM procedural_memory", [], |row| row.get(0))
        .expect("count procedural");
    assert_eq!(procedurals, 0);
}

#[tokio::test]
async fn repeated_finalize_with_identical_content_does_not_duplicate_rows() {
    let state = state_with(json!({ "f1_macro": 0.88, "baseline_score": 0.60 }));

    let first = finalize_current_session(&state).await.expect("first finalize");
    let second = finalize_current_session(&state).await.expect("second finalize");

    assert!(first.recorded);
    assert!(!second.recorded);
    assert_eq!(second.episodic_id, first.episodic_id);

    let db = state.db().expect("db");
    for table in ["experience_evaluations", "episodic_memory"] {
        let count: i64 = db
            .conn
            .query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| row.get(0))
            .expect("count rows");
        assert_eq!(count, 1, "{table} tidak boleh tergandakan");
    }
}

#[tokio::test]
async fn low_quality_finalize_keeps_null_improvement_and_no_procedural_memory() {
    // `roc_auc` bukan metrik gerbang (`DEC-050`) sehingga tidak pernah dipromosikan.
    for metrics in [
        json!({ "f1_macro": 0.60, "baseline_score": 0.60 }),
        json!({ "roc_auc": 0.95, "baseline_score": 0.60 }),
    ] {
        let state = state_of(metrics, &[prep_step(1), evaluation_step(2)]);

        let finalized = finalize_current_session(&state).await.expect("finalize");

        assert_eq!(finalized.score_improvement, None);
        let procedurals: i64 = state
            .db()
            .expect("db")
            .conn
            .query_row("SELECT COUNT(*) FROM procedural_memory", [], |row| row.get(0))
            .expect("count procedural");
        assert_eq!(procedurals, 0);
    }
}

#[test]
fn template_step_failure_is_recorded_as_low_quality_without_scores() {
    let state = state_with(json!({}));
    {
        let db = state.db().expect("db");
        db.conn
            .execute_batch(
                "INSERT INTO pipeline_templates (id, step_type, version, status, code_template, params_schema, capabilities, fingerprint)
                 VALUES (5, 'scaling', 1, 'active', 'pass', '{}', '[]', 'fp');
                 UPDATE pipeline_steps SET template_id = 5, template_version = 1, render_mode = 'template'
                  WHERE id = 'st-eval';",
            )
            .expect("seed template provenance");
    }

    record_template_step_failure(&state, "st-eval").expect("record failure");

    let db = state.db().expect("db");
    let row: (i64, String, Option<f64>, Option<f64>) = db
        .conn
        .query_row(
            "SELECT template_id, status, test_score, baseline_score FROM experience_evaluations",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .expect("failure row");
    assert_eq!(row, (5, "low_quality".to_string(), None, None));
}

/// Wrapper perintah finalisasi tetap menulis rekaman verified, memori
/// prosedural, dan metrik episodic dari pipeline lengkap.
#[tokio::test]
async fn finalize_wrapper_records_verified_evaluation_and_gates_procedural_memory() {
    let state = state_of(
        json!({ "f1_macro": 0.88, "baseline_score": 0.60 }),
        &[prep_step(1), evaluation_step(2)],
    );

    crate::commands::pipeline::export::finalize_session_inner(None, None, &state)
        .await
        .expect("finalize session");

    let db = state.db().expect("db");
    let row: (String, String, Option<f64>, String) = db
        .conn
        .query_row(
            "SELECT origin, metric_name, test_score, status FROM experience_evaluations",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .expect("evaluation record");
    assert_eq!(
        row,
        ("interactive".to_string(), "f1_macro".to_string(), Some(0.88), "verified".to_string())
    );

    let improvement: f64 = db
        .conn
        .query_row(
            "SELECT avg_improvement FROM procedural_memory WHERE step_type = 'currency_normalize'",
            [],
            |row| row.get(0),
        )
        .expect("procedural memory written only for verified pipeline");
    assert!((improvement - 0.28).abs() < 1e-9);

    let metric: Option<String> = db
        .conn
        .query_row("SELECT final_score_metric FROM episodic_memory", [], |row| row.get(0))
        .expect("episodic memory");
    assert_eq!(metric.as_deref(), Some("f1_macro"));
}

/// Step yang jatuh ke AI fallback tidak dikreditkan ke template dan
/// kegagalannya bukan bukti circuit breaker template.
#[test]
fn fallback_steps_are_not_credited_to_the_template() {
    let state = state_with(json!({ "f1_macro": 0.88, "baseline_score": 0.60 }));
    {
        let db = state.db().expect("db");
        db.conn
            .execute_batch(
                "INSERT INTO pipeline_templates (id, step_type, version, status, code_template, params_schema, capabilities, fingerprint)
                 VALUES (9, 'scaling', 3, 'active', 'pass', '{}', '[]', 'fp');
                 UPDATE pipeline_steps
                    SET template_id = 9, template_version = 3, render_mode = 'ai',
                        fallback_used = 1
                  WHERE id = 'st-eval';",
            )
            .expect("seed fallback provenance");
    }

    record_template_step_failure(&state, "st-eval").expect("failure is a no-op");

    let db = state.db().expect("db");
    let rows: i64 = db
        .conn
        .query_row("SELECT COUNT(*) FROM experience_evaluations", [], |row| row.get(0))
        .expect("count evaluations");
    assert_eq!(rows, 0);
    assert_eq!(db.session_template_usage("s1").expect("usage"), vec![]);
}

/// Review parameter yang tidak memilih kandidat tetap tercatat biayanya;
/// `review_candidates` = 0 dan token `NULL` bila provider tidak melapor token.
#[tokio::test]
async fn review_without_selected_candidates_keeps_cost_and_zero_candidates() {
    let state = state_with(json!({ "f1_macro": 0.88, "baseline_score": 0.60 }));
    {
        let db = state.db().expect("db");
        db.conn
            .execute_batch(
                "INSERT INTO step_parameter_review_selections
                    (step_id, script_hash, selected_ids_json, llm_calls, token_input, token_output, duration_ms)
                 VALUES ('st-eval', 'h', '[]', 1, NULL, NULL, 7);",
            )
            .expect("seed review usage");
    }

    let finalized = finalize_current_session(&state).await.expect("finalize");
    assert!(finalized.recorded);

    let row: (i64, Option<i64>, Option<i64>, i64, i64) = state
        .db()
        .expect("db")
        .conn
        .query_row(
            "SELECT review_calls, review_token_input, review_token_output,
                    review_duration_ms, review_candidates
             FROM experience_evaluations",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?)),
        )
        .expect("evaluation row");
    assert_eq!(row, (1, None, None, 7, 0));
}

