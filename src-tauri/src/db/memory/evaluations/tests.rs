// filepath: src/db/memory/evaluations/tests.rs

use super::*;
use crate::db::memory::templates::PipelineTemplate;
use crate::db::Database;
use rusqlite::params;
use std::path::Path;

fn db() -> Database {
    Database::open(Path::new(":memory:")).expect("open in-memory db")
}

fn record<'a>(test_score: Option<f64>, baseline_score: Option<f64>) -> EvaluationRecord<'a> {
    EvaluationRecord {
        origin: "interactive",
        arm: None,
        dataset_fp: Some("fp"),
        dataset_name: Some("data.csv"),
        problem_type: Some("classification"),
        candidate_id: None,
        template_id: None,
        template_version: None,
        render_mode: None,
        fallback_used: false,
        fallback_reason: None,
        feature_version: Some("v1"),
        split_kind: None,
        test_size_bucket: None,
        cv_folds: None,
        seed: None,
        metric_name: Some("f1_weighted"),
        metric_direction: Some("maximize"),
        cv_score: None,
        test_score,
        baseline_score,
        constant_prediction: false,
        token_input: Some(1200),
        token_output: Some(300),
        llm_calls: Some(2),
        ast_retry_count: 0,
        review_calls: None,
        review_token_input: None,
        review_token_output: None,
        review_duration_ms: None,
        review_candidates: None,
    }
}

fn active_template(db: &Database) -> PipelineTemplate {
    let template = db
        .insert_template("scaling", "pass", "{}", "[]")
        .expect("insert template");
    db.activate_template(template.id, template.version)
        .expect("activate template");
    template
}

fn stored(db: &Database) -> (Option<f64>, Option<f64>, String, Option<i64>) {
    db.conn
        .query_row(
            "SELECT test_score, baseline_score, status, token_input FROM experience_evaluations",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .expect("read evaluation")
}

#[test]
fn score_above_baseline_is_verified_and_persisted() {
    let db = db();
    let saved = db
        .record_experience_evaluation(&record(Some(0.82), Some(0.55)))
        .expect("record evaluation");

    assert_eq!(saved, EvaluationStatus::Verified);
    assert_eq!(
        stored(&db),
        (Some(0.82), Some(0.55), "verified".to_string(), Some(1200))
    );
}

#[test]
fn score_not_above_baseline_is_low_quality() {
    let db = db();
    let equal = db
        .record_experience_evaluation(&record(Some(0.55), Some(0.55)))
        .expect("record evaluation");
    let worse = db
        .record_experience_evaluation(&record(Some(0.4), Some(0.55)))
        .expect("record evaluation");

    assert_eq!(equal, EvaluationStatus::LowQuality);
    assert_eq!(worse, EvaluationStatus::LowQuality);
    assert_eq!(
        db.conn
            .query_row(
                "SELECT COUNT(*) FROM experience_evaluations WHERE status = 'verified'",
                [],
                |row| row.get::<_, i64>(0)
            )
            .expect("count verified"),
        0
    );
}

#[test]
fn unmeasured_evaluation_keeps_null_and_never_verified() {
    let db = db();
    let saved = db
        .record_experience_evaluation(&record(None, None))
        .expect("record evaluation");

    assert_eq!(saved, EvaluationStatus::LowQuality);
    let (test, baseline, status, _) = stored(&db);
    assert_eq!((test, baseline), (None, None));
    assert_eq!(status, "low_quality");
}

#[test]
fn evaluation_rows_are_append_only() {
    let db = db();
    db.record_experience_evaluation(&record(Some(0.8), Some(0.5)))
        .expect("record evaluation");

    assert!(db
        .conn
        .execute("UPDATE experience_evaluations SET status = 'verified'", [])
        .is_err());
    assert!(db.conn.execute("DELETE FROM experience_evaluations", []).is_err());
}

fn template_status(db: &Database, template: &PipelineTemplate) -> String {
    db.conn
        .query_row(
            "SELECT status FROM pipeline_templates WHERE id = ?1 AND version = ?2",
            params![template.id, template.version],
            |row| row.get(0),
        )
        .expect("template status")
}

#[test]
fn repeated_low_quality_demotes_active_template_once_threshold_reached() {
    let db = db();
    let template = active_template(&db);

    for attempt in 1..=TEMPLATE_DEMOTION_THRESHOLD {
        let mut row = record(Some(0.4), Some(0.55));
        row.template_id = Some(template.id);
        row.template_version = Some(template.version);
        db.record_experience_evaluation(&row).expect("record");
        let expected = if attempt == TEMPLATE_DEMOTION_THRESHOLD {
            "superseded"
        } else {
            "active"
        };
        assert_eq!(template_status(&db, &template), expected);
    }

    // Setelah demotion tidak ada template aktif: retrieval jatuh ke AI (`no_match`).
    assert_eq!(
        crate::ai::memory::template_retrieval::retrieve_step_template(
            &db,
            "scaling",
            "classification",
            "v1",
            &[]
        )
        .expect("retrieve"),
        crate::ai::memory::template_retrieval::TemplateRetrieval::NoMatch
    );
}

#[test]
fn verified_evaluation_resets_demotion_counter() {
    let db = db();
    let template = active_template(&db);

    for score in [0.4, 0.4] {
        let mut row = record(Some(score), Some(0.55));
        row.template_id = Some(template.id);
        row.template_version = Some(template.version);
        db.record_experience_evaluation(&row).expect("record");
    }
    let mut good = record(Some(0.9), Some(0.55));
    good.template_id = Some(template.id);
    good.template_version = Some(template.version);
    db.record_experience_evaluation(&good).expect("record");

    let mut again = record(Some(0.4), Some(0.55));
    again.template_id = Some(template.id);
    again.template_version = Some(template.version);
    db.record_experience_evaluation(&again).expect("record");

    assert_eq!(template_status(&db, &template), "active");
}

#[test]
fn non_finite_scores_are_recorded_as_null_and_low_quality() {
    let db = db();
    for (test, baseline) in [
        (Some(f64::INFINITY), Some(0.55)),
        (Some(f64::NEG_INFINITY), Some(0.55)),
        (Some(f64::NAN), Some(0.55)),
        (Some(0.9), Some(f64::INFINITY)),
        (Some(0.9), Some(f64::NAN)),
    ] {
        let mut row = record(test, baseline);
        row.cv_score = Some(f64::INFINITY);
        let saved = db.record_experience_evaluation(&row).expect("record");
        assert_eq!(saved, EvaluationStatus::LowQuality, "{test:?}/{baseline:?}");
        let (stored_test, stored_baseline, status, cv): (Option<f64>, Option<f64>, String, Option<f64>) =
            db.conn
                .query_row(
                    "SELECT test_score, baseline_score, status, cv_score
                     FROM experience_evaluations ORDER BY id DESC LIMIT 1",
                    [],
                    |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
                )
                .expect("read evaluation");
        assert_eq!(stored_test, test.filter(|value| value.is_finite()));
        assert_eq!(stored_baseline, baseline.filter(|value| value.is_finite()));
        assert_eq!(cv, None, "cv non-finite tidak boleh tersimpan");
        assert_eq!(status, "low_quality");
    }
}

#[test]
fn missing_baseline_keeps_score_but_never_verifies() {
    let db = db();
    assert_eq!(
        db.record_experience_evaluation(&record(Some(0.8), None))
            .expect("record"),
        EvaluationStatus::LowQuality
    );
    assert_eq!(stored(&db), (Some(0.8), None, "low_quality".to_string(), Some(1200)));
}

#[test]
fn benchmark_records_require_an_arm_and_interactive_rejects_one() {
    let db = db();
    let mut benchmark = record(Some(0.8), Some(0.5));
    benchmark.origin = "benchmark";
    benchmark.arm = Some("ai_only");
    assert_eq!(
        db.record_experience_evaluation(&benchmark).expect("benchmark"),
        EvaluationStatus::Verified
    );
    let arm: Option<String> = db
        .conn
        .query_row("SELECT arm FROM experience_evaluations", [], |row| row.get(0))
        .expect("arm stored");
    assert_eq!(arm.as_deref(), Some("ai_only"));

    let mut missing_arm = record(Some(0.8), Some(0.5));
    missing_arm.origin = "benchmark";
    assert!(db.record_experience_evaluation(&missing_arm).is_err());

    let mut interactive_arm = record(Some(0.8), Some(0.5));
    interactive_arm.arm = Some("ai_only");
    assert!(db.record_experience_evaluation(&interactive_arm).is_err());
}

#[test]
fn draft_templates_are_never_demoted() {
    let db = db();
    let draft = db
        .insert_template("scaling", "pass", "{}", "[]")
        .expect("insert draft template");

    for _ in 0..=TEMPLATE_DEMOTION_THRESHOLD {
        let mut row = record(Some(0.4), Some(0.55));
        row.template_id = Some(draft.id);
        row.template_version = Some(draft.version);
        db.record_experience_evaluation(&row).expect("record");
    }

    assert_eq!(template_status(&db, &draft), "draft");
}

#[test]
fn unmeasured_failures_count_toward_template_demotion() {
    let db = db();
    let template = active_template(&db);

    for _ in 0..TEMPLATE_DEMOTION_THRESHOLD {
        let mut row = record(None, None);
        row.template_id = Some(template.id);
        row.template_version = Some(template.version);
        db.record_experience_evaluation(&row).expect("record");
    }

    assert_eq!(template_status(&db, &template), "superseded");
}
