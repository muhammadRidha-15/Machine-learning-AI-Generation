// filepath: src-tauri/src/workspace/pipeline_preview_tests.rs
use super::*;
use crate::{db::Database, models::SessionInfo};
use std::path::Path;

fn fixture() -> (AppState, ObjectiveSpec) {
    let state =
        AppState::test_state(Database::open(Path::new(":memory:")).expect("db")).expect("state");
    let spec: ObjectiveSpec = serde_json::from_value(serde_json::json!({
        "objective_text": "Predict target", "problem_type": "classification", "target_column": "target",
        "algorithm": "XGBoost", "training_mode": "multi", "multi_model_candidates": ["XGBoost", "Logistic Regression"]
    })).expect("spec");
    state
        .db()
        .expect("db")
        .create_session("s", "data.csv")
        .expect("session");
    state
        .db()
        .expect("db")
        .save_session_objective("s", &spec)
        .expect("objective");
    state
        .session
        .set_current_session(Some(SessionInfo {
            id: "s".into(),
            dataset_name: "data.csv".into(),
        }))
        .expect("active");
    state
        .session
        .set_objective_spec(spec.clone())
        .expect("spec");
    (state, spec)
}

fn training() -> Vec<PlannedStep> {
    vec![serde_json::from_value(serde_json::json!({
        "id": "new", "step_type": "training", "step_name": "Train", "step_order": 0, "reason": "Wait for Jalankan"
    })).expect("step")]
}

fn stage(state: &AppState, spec: &ObjectiveSpec) -> AppState {
    let mut staged = state.clone();
    staged.session = state.session.detached().expect("detached");
    staged
        .session
        .set_objective_spec(spec.clone())
        .expect("spec");
    staged
}

#[test]
fn normalizes_latest_strategy_without_overwriting_objective_or_targets() {
    let (_, active) = fixture();
    let mut draft = active.clone();
    draft.algorithm = Some("Random Forest".into());
    draft.training_mode = Some("single".into());
    draft.objective_text = "Stale or forged objective".into();
    draft.target_column = "different".into();
    let single = normalize_strategy(&active, draft).expect("single");
    assert_eq!(single.algorithm.as_deref(), Some("Random Forest"));
    assert_eq!(single.training_mode.as_deref(), Some("single"));
    assert_eq!(single.objective_text, active.objective_text);
    assert_eq!(single.target_column, active.target_column);
    let mut draft = single.clone();
    draft.training_mode = Some("multi".into());
    draft.multi_model_candidates = Some(vec![
        " Random Forest ".into(),
        "Logistic Regression".into(),
        "Random Forest".into(),
    ]);
    let multi = normalize_strategy(&single, draft).expect("multi");
    assert_eq!(
        multi.multi_model_candidates,
        Some(vec!["Logistic Regression".into(), "Random Forest".into()])
    );
    assert!(!strategy_matches(&single, &multi));
}

#[test]
fn rejects_missing_algorithm_invalid_mode_and_duplicate_or_empty_candidates() {
    let (_, active) = fixture();
    for candidate in [
        vec![" ".into(), "Random Forest".into()],
        vec!["Random Forest".into(), "Random Forest".into()],
    ] {
        let mut draft = active.clone();
        draft.multi_model_candidates = Some(candidate);
        assert!(normalize_strategy(&active, draft).is_err());
    }
    let mut draft = active.clone();
    draft.algorithm = None;
    assert!(normalize_strategy(&active, draft).is_err());
    let mut draft = active.clone();
    draft.training_mode = Some("invalid".into());
    assert!(normalize_strategy(&active, draft).is_err());
}

#[test]
fn publishes_spec_and_receipt_atomically_without_confirming_or_starting_training() {
    let (state, mut spec) = fixture();
    let before = context(&state).expect("context");
    spec.algorithm = Some("Random Forest".into());
    spec.training_mode = Some("single".into());
    let result = publish(
        &state,
        &stage(&state, &spec),
        "s",
        &before.fingerprint,
        spec,
        training(),
    )
    .expect("preview");
    assert_eq!(
        state
            .session
            .get_objective_spec()
            .expect("spec")
            .expect("some")
            .algorithm,
        result.spec.algorithm
    );
    assert_eq!(
        state
            .db()
            .expect("db")
            .session_objective("s")
            .expect("stored")
            .expect("spec")
            .training_mode
            .as_deref(),
        Some("single")
    );
    assert!(state
        .db()
        .expect("db")
        .get_session_steps("s")
        .expect("steps")
        .is_empty());
    assert_eq!(
        state
            .db()
            .expect("db")
            .training_started("s")
            .expect("latch"),
        Some(false)
    );
    assert_ne!(before.fingerprint, result.context.fingerprint);
    assert_eq!(
        result.context.fingerprint,
        context(&state).expect("context").fingerprint
    );
}

#[test]
fn rolls_back_objective_and_keeps_active_memory_when_algorithm_write_fails() {
    let (state, mut spec) = fixture();
    let before = context(&state).expect("context");
    state.db().expect("db").conn.execute_batch("CREATE TRIGGER fail_preview BEFORE UPDATE OF algorithm ON sessions BEGIN SELECT RAISE(ABORT, 'Disk penuh'); END;").expect("trigger");
    spec.algorithm = Some("Random Forest".into());
    spec.training_mode = Some("single".into());
    assert!(publish(
        &state,
        &stage(&state, &spec),
        "s",
        &before.fingerprint,
        spec,
        training()
    )
    .is_err());
    assert_eq!(
        state
            .db()
            .expect("db")
            .session_objective("s")
            .expect("stored")
            .expect("spec")
            .algorithm
            .as_deref(),
        Some("XGBoost")
    );
    assert_eq!(
        context(&state).expect("context").fingerprint,
        before.fingerprint
    );
}

#[test]
fn rejects_stale_or_empty_previews_and_cannot_bypass_an_active_pipeline() {
    let (state, mut spec) = fixture();
    let before = context(&state).expect("context");
    spec.algorithm = Some("Random Forest".into());
    let staged = stage(&state, &spec);
    assert!(publish(
        &state,
        &staged,
        "s",
        &before.fingerprint,
        spec.clone(),
        vec![]
    )
    .is_err());
    assert!(publish(&state, &staged, "s", "stale", spec.clone(), training()).is_err());
    state
        .db()
        .expect("db")
        .save_initial_pipeline("s", "XGBoost", "manual", &training())
        .expect("active pipeline");
    let current = context(&state).expect("context");
    assert!(publish(&state, &staged, "s", &current.fingerprint, spec, training()).is_err());
    assert_eq!(
        state
            .session
            .get_objective_spec()
            .expect("spec")
            .expect("some")
            .algorithm
            .as_deref(),
        Some("XGBoost")
    );
}

#[test]
fn unchanged_retry_preserves_training_results_and_the_receipt() {
    let (state, spec) = fixture();
    state
        .session
        .set_last_training_result(serde_json::json!({"accuracy": 0.9}))
        .expect("result");
    state
        .db()
        .expect("db")
        .mark_training_started("s")
        .expect("latch");
    let before = context(&state).expect("context");
    let result = publish(
        &state,
        &stage(&state, &spec),
        "s",
        &before.fingerprint,
        spec,
        training(),
    )
    .expect("preview");
    assert_eq!(result.context.fingerprint, before.fingerprint);
    assert!(state
        .session
        .get_last_training_result()
        .expect("result")
        .is_some());
}
