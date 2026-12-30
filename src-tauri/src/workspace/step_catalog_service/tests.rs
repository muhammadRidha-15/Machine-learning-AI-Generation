// filepath: src/workspace/step_catalog_service/tests.rs

use std::io::{Read, Write};
use std::net::TcpListener;
use std::path::Path;
use std::sync::Arc;
use std::thread;

use super::*;
use crate::ai::memory::template_retrieval::{retrieve_step_template, TemplateRetrieval};
use crate::db::Database;
use crate::models::{PlannedStep, SessionInfo};
use crate::sidecar::client::PythonSidecarClient;
use crate::workspace::project_archive::{
    read_project_archive, write_project_archive, ProjectArchiveInput,
};
use crate::workspace::step_catalog::{CatalogOrigin, StepPhase};

fn start_validate_sidecar(valid: bool) -> (String, thread::JoinHandle<()>) {
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind mock validate sidecar");
    let addr = listener.local_addr().expect("addr");
    let handle = thread::spawn(move || {
        if let Ok((mut stream, _)) = listener.accept() {
            let mut buf = [0u8; 4096];
            let _ = stream.read(&mut buf);
            let body = if valid {
                r#"{"valid":true,"reasons":[]}"#
            } else {
                r#"{"valid":false,"reasons":[{"code":"forbidden_import","message":"import os dilarang"}]}"#
            };
            let _ = write!(
                stream,
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body.len(),
                body
            );
        }
    });
    (format!("http://{addr}"), handle)
}

fn setup_state_with_candidate(csv_path: Option<&str>) -> AppState {
    let db = Database::open(Path::new(":memory:")).expect("open memory db");
    db.create_session("sess-1", "data.csv").expect("create session");
    db.upsert_session_catalog_step(
        "sess-1",
        &SessionCatalogStep {
            step_type: "currency_normalize".into(),
            display_name: "Normalisasi Mata Uang".into(),
            phase: StepPhase::PostSplitFeature,
            description: "Mengonversi string mata uang menjadi angka float.".into(),
            default_technique: Some("regex strip".into()),
            origin: "candidate".into(),
        },
    )
    .expect("insert session candidate");

    let steps = vec![
        PlannedStep {
            id: "st-cand".into(),
            step_type: "currency_normalize".into(),
            step_name: "Normalisasi Mata Uang".into(),
            step_order: 1,
            reason: "Bersihkan simbol Rp".into(),
            user_decision: None,
            recommended_technique: None,
            technique_reason: None,
            generated_script: Some("df['price'] = df['price'].astype(float)".into()),
            parameters: None,
            memory_used: None,
            columns_affected: None,
        },
        PlannedStep {
            id: "st-eval".into(),
            step_type: "evaluation".into(),
            step_name: "Evaluasi".into(),
            step_order: 2,
            reason: "Evaluasi".into(),
            user_decision: None,
            recommended_technique: None,
            technique_reason: None,
            generated_script: Some("print('Accuracy: 0.85')".into()),
            parameters: None,
            memory_used: None,
            columns_affected: None,
        },
    ];
    db.create_pipeline_steps("sess-1", &steps).expect("create steps");
    db.update_step_status("st-cand", "success").expect("candidate success");

    let state = AppState::test_state(db).expect("test state");
    state
        .session
        .restore_import(
            csv_path.unwrap_or("data.csv").to_string(),
            None,
            None,
            SessionInfo {
                id: "sess-1".into(),
                dataset_name: "data.csv".into(),
            },
            None,
        )
        .expect("restore session");
    state.session.set_target_column("target".into()).expect("target");
    state
}

fn record_eval(state: &AppState, metrics: serde_json::Value) {
    let db = state.db().expect("db");
    db.update_step_status("st-eval", "success").expect("eval success");
    db.save_step_execution_output("st-eval", &serde_json::json!({ "metrics": metrics }))
        .expect("save eval output");
}

#[tokio::test]
async fn promotion_enforces_confirmation_evaluation_baseline_ast_and_archiving() {
    let state = setup_state_with_candidate(None);

    state
        .db()
        .expect("db")
        .update_step_decision("st-cand", "approved")
        .expect("approve");
    assert!(
        state
            .db()
            .expect("db")
            .list_active_custom_step_catalog()
            .expect("list")
            .is_empty(),
        "Approve di tengah pipeline tidak boleh menulis ke custom_step_catalog global"
    );

    let err = promote_session_catalog_step_inner(&state, "currency_normalize", false)
        .await
        .expect_err("must require user confirmation");
    assert!(err.contains("Konfirmasi eksplisit"));

    let err = promote_session_catalog_step_inner(&state, "missing_values", true)
        .await
        .expect_err("must reject alias collision");
    assert!(err.contains("bertabrakan"));

    let err = promote_session_catalog_step_inner(&state, "currency_normalize", true)
        .await
        .expect_err("must reject before evaluation");
    assert!(err.contains("evaluation belum selesai"));

    record_eval(
        &state,
        serde_json::json!({ "f1_macro": 0.60, "baseline_score": 0.60 }),
    );
    let (url, handle) = start_validate_sidecar(true);
    let mut state = state;
    state.python_client = Arc::new(PythonSidecarClient::new(&url));
    let err = promote_session_catalog_step_inner(&state, "currency_normalize", true)
        .await
        .expect_err("must reject score <= baseline");
    handle.join().expect("sidecar join");
    assert!(err.contains("quality gate"));

    record_eval(
        &state,
        serde_json::json!({ "f1_macro": 0.88, "baseline_score": 0.60 }),
    );
    let (bad_url, bad_handle) = start_validate_sidecar(false);
    state.python_client = Arc::new(PythonSidecarClient::new(&bad_url));
    let err = promote_session_catalog_step_inner(&state, "currency_normalize", true)
        .await
        .expect_err("must reject AST failure");
    bad_handle.join().expect("bad sidecar join");
    assert!(err.contains("validasi AST gagal"));

    let (ok_url, ok_handle) = start_validate_sidecar(true);
    state.python_client = Arc::new(PythonSidecarClient::new(&ok_url));
    let promoted = promote_session_catalog_step_inner(&state, "currency_normalize", true)
        .await
        .expect("promotion succeeds");
    ok_handle.join().expect("ok sidecar join");
    assert_eq!(promoted.step_type, "currency_normalize");
    assert_eq!(promoted.origin, CatalogOrigin::Custom);
    assert_eq!(promoted.status, "active");

    let dup = promote_session_catalog_step_inner(&state, "currency_normalize", true)
        .await
        .expect_err("duplicate promotion rejected");
    assert!(dup.contains("sudah aktif"));

    assert!(archive_step_catalog_entry_inner(&state, "scaling").is_err());
    archive_step_catalog_entry_inner(&state, "currency_normalize").expect("archive custom");
    assert!(state
        .db()
        .expect("db")
        .list_active_custom_step_catalog()
        .expect("list active")
        .is_empty());
}

#[test]
fn quality_gate_never_mixes_metrics_or_falls_back_to_supplementary_metrics() {
    // f1_weighted / accuracy / roc_auc saja -> fail-closed, bukan pengganti f1_macro.
    for metrics in [
        serde_json::json!({ "f1_weighted": 0.9, "baseline_score": 0.5 }),
        serde_json::json!({ "accuracy": 0.8, "baseline_score": 0.5 }),
        serde_json::json!({ "roc_auc": 0.95, "baseline_score": 0.5 }),
    ] {
        let err = resolve_quality_gate_score(&metrics)
            .expect_err("must fail closed without f1_macro");
        // Pesan bersifat netral (modul dipakai lintas domain); konteks promosi
        // ditambahkan pemanggil di `step_catalog_service`.
        assert!(err.contains("f1_macro"), "{err}");
    }

    // Distribusi/class_counts saja bukan baseline artifact: fail-closed.
    let err = resolve_quality_gate_score(
        &serde_json::json!({ "f1_macro": 0.8, "class_counts": { "A": 6, "B": 4 } }),
    )
    .expect_err("class counts are not a dummy artifact baseline");
    assert!(err.contains("fail-closed"), "{err}");

    let gate = resolve_quality_gate_score(&serde_json::json!({
        "f1_macro": 0.8,
        "baseline_score": 0.4869,
        "baseline_metric": "f1_macro",
        "baseline_strategy": "dummy_most_frequent",
        "class_counts": { "A": 6, "B": 4 }
    }))
    .expect("f1_macro gate from artifact baseline");
    assert_eq!(gate.metric, TestMetric::F1Macro);
    assert!((gate.baseline_score - 0.4869).abs() < 1e-9);
    assert!(gate.passes());

    let alias = resolve_quality_gate_score(
        &serde_json::json!({ "f1_macro": 0.8, "dummy_f1_macro": 0.4869 }),
    )
    .expect("dummy_f1_macro alias");
    assert!((alias.baseline_score - 0.4869).abs() < 1e-9);

    // baseline_metric yang tidak cocok menolak baseline_score eksplisit.
    let err = resolve_quality_gate_score(
        &serde_json::json!({ "f1_macro": 0.8, "baseline_score": 0.4, "baseline_metric": "f1_weighted" }),
    )
    .expect_err("mismatched baseline metric rejected");
    assert!(err.contains("fail-closed"));

    let constant = resolve_quality_gate_score(&serde_json::json!({
        "f1_macro": 0.9,
        "baseline_score": 0.4869,
        "confusion_matrix": [[0, 228], [0, 4226]]
    }))
    .expect("constant prediction gate");
    assert!(constant.constant_prediction);
    assert!(!constant.passes());
}

#[tokio::test]
async fn promotion_uses_artifact_baseline_and_ignores_csv_distribution() {
    let csv_path =
        std::env::temp_dir().join(format!("baseline-test-{}.csv", uuid::Uuid::new_v4()));
    // Distribusi CSV 60/40 (baseline analitik lama 0.375), sengaja berbeda dari artifact dummy.
    std::fs::write(
        &csv_path,
        "x,target\n1,A\n2,A\n3,A\n4,A\n5,A\n6,A\n7,B\n8,B\n9,B\n10,B\n",
    )
    .expect("write csv");

    let mut state = setup_state_with_candidate(Some(&csv_path.to_string_lossy()));
    record_eval(
        &state,
        serde_json::json!({
            "f1_macro": 0.45,
            "baseline_score": 0.4869,
            "baseline_metric": "f1_macro",
            "baseline_strategy": "dummy_most_frequent"
        }),
    );
    let (url, handle) = start_validate_sidecar(true);
    state.python_client = Arc::new(PythonSidecarClient::new(&url));
    let err = promote_session_catalog_step_inner(&state, "currency_normalize", true)
        .await
        .expect_err("artifact baseline 0.4869 wins over lower CSV estimate");
    handle.join().expect("join");
    assert!(err.contains("tidak melampaui baseline"), "{err}");

    record_eval(
        &state,
        serde_json::json!({
            "f1_macro": 0.55,
            "baseline_score": 0.4869,
            "baseline_metric": "f1_macro",
            "baseline_strategy": "dummy_most_frequent"
        }),
    );
    let (url, handle) = start_validate_sidecar(true);
    state.python_client = Arc::new(PythonSidecarClient::new(&url));
    let promoted = promote_session_catalog_step_inner(&state, "currency_normalize", true)
        .await
        .expect("promotion passes above artifact dummy baseline");
    handle.join().expect("join");
    assert_eq!(promoted.step_type, "currency_normalize");

    let _ = std::fs::remove_file(csv_path);
}

#[tokio::test]
async fn promotion_rejects_missing_baseline_even_when_csv_present() {
    let csv_path =
        std::env::temp_dir().join(format!("baseline-missing-{}.csv", uuid::Uuid::new_v4()));
    std::fs::write(
        &csv_path,
        "x,target\n1,A\n2,A\n3,A\n4,A\n5,A\n6,A\n7,B\n8,B\n9,B\n10,B\n",
    )
    .expect("write csv");

    let mut state = setup_state_with_candidate(Some(&csv_path.to_string_lossy()));
    record_eval(&state, serde_json::json!({ "f1_macro": 0.72 }));
    let (url, handle) = start_validate_sidecar(true);
    state.python_client = Arc::new(PythonSidecarClient::new(&url));

    let err = promote_session_catalog_step_inner(&state, "currency_normalize", true)
        .await
        .expect_err("missing dummy artifact baseline must fail closed");
    handle.join().expect("join");
    assert!(err.contains("fail-closed"), "{err}");

    let _ = std::fs::remove_file(csv_path);
}

#[tokio::test]
async fn frozen_benchmark_mode_hides_custom_entries_and_rejects_promotion() {
    let state = setup_state_with_candidate(None);
    {
        let db = state.db().expect("db");
        db.promote_session_catalog_step_entry(
            "sess-1",
            &SessionCatalogStep {
                step_type: "custom_extra".into(),
                display_name: "Custom Extra".into(),
                phase: StepPhase::PreSplit,
                description: "Extra".into(),
                default_technique: None,
                origin: "candidate".into(),
            },
        )
        .expect("seed active custom");
    }

    let frozen = state.with_catalog_mode(CatalogMode::FrozenBenchmark);
    let visible = list_visible_step_catalog_inner(&frozen).expect("list frozen");
    assert!(
        !visible.iter().any(|e| e.step_type == "custom_extra"),
        "FrozenBenchmark tidak boleh memuat entri custom_step_catalog global"
    );
    let err = promote_session_catalog_step_inner(&frozen, "currency_normalize", true)
        .await
        .expect_err("FrozenBenchmark must reject promotion");
    assert!(err.contains("FrozenBenchmark"));
    assert!(archive_step_catalog_entry_inner(&frozen, "custom_extra").is_err());
}

#[tokio::test]
async fn finalize_promotes_approved_successful_candidate_above_baseline_only() {
    let mut state = setup_state_with_candidate(None);
    state
        .db()
        .expect("db")
        .update_step_decision("st-cand", "approved")
        .expect("approve");
    record_eval(
        &state,
        serde_json::json!({ "f1_macro": 0.90, "baseline_score": 0.60 }),
    );
    let (url, handle) = start_validate_sidecar(true);
    state.python_client = Arc::new(PythonSidecarClient::new(&url));

    assert_eq!(promote_eligible_session_candidates(&state, "sess-1").await, 1);
    handle.join().expect("join");
    assert!(state
        .db()
        .expect("db")
        .get_custom_step_catalog_entry("currency_normalize")
        .expect("entry")
        .is_some_and(|entry| entry.status == "active"));

    // Skor <= baseline: tidak dipromosikan (kandidat sesi tetap ada, global dibersihkan).
    let state_low = setup_state_with_candidate(None);
    state_low
        .db()
        .expect("db")
        .update_step_decision("st-cand", "approved")
        .expect("approve");
    record_eval(
        &state_low,
        serde_json::json!({ "f1_macro": 0.60, "baseline_score": 0.60 }),
    );
    let (url_low, handle_low) = start_validate_sidecar(true);
    let mut state_low = state_low;
    state_low.python_client = Arc::new(PythonSidecarClient::new(&url_low));
    assert_eq!(
        promote_eligible_session_candidates(&state_low, "sess-1").await,
        0
    );
    handle_low.join().expect("join");
    assert!(state_low
        .db()
        .expect("db")
        .list_active_custom_step_catalog()
        .expect("list")
        .is_empty());

    // Mode FrozenBenchmark: tidak ada promosi otomatis.
    let state_frozen = setup_state_with_candidate(None)
        .with_catalog_mode(CatalogMode::FrozenBenchmark);
    state_frozen
        .db()
        .expect("db")
        .update_step_decision("st-cand", "approved")
        .expect("approve");
    record_eval(
        &state_frozen,
        serde_json::json!({ "f1_macro": 0.90, "baseline_score": 0.60 }),
    );
    assert_eq!(
        promote_eligible_session_candidates(&state_frozen, "sess-1").await,
        0
    );
    assert!(state_frozen
        .db()
        .expect("db")
        .list_active_custom_step_catalog()
        .expect("list")
        .is_empty());
}

#[test]
fn mlflow_archive_round_trip_restores_session_catalog_without_polluting_global_catalog() {
    let temp_dir = std::env::temp_dir().join(format!("mlflow-cat-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&temp_dir).expect("mkdir");
    let csv_path = temp_dir.join("data.csv");
    std::fs::write(&csv_path, "price,target\n10,1\n20,0\n").expect("write csv");
    let archive_path = temp_dir.join("project.mlflow");

    let db1 = Database::open(Path::new(":memory:")).expect("db1");
    db1.create_session("s1", "data.csv").expect("s1");
    db1.upsert_session_catalog_step(
        "s1",
        &SessionCatalogStep {
            step_type: "currency_normalize".into(),
            display_name: "Normalisasi Mata Uang".into(),
            phase: StepPhase::PreSplit,
            description: "Hapus simbol mata uang baris per baris.".into(),
            default_technique: Some("regex strip".into()),
            origin: "candidate".into(),
        },
    )
    .expect("upsert candidate");
    let exported_steps = vec![crate::models::ProjectStep {
        id: "step-1".into(),
        step_type: "currency_normalize".into(),
        step_name: "Normalisasi Mata Uang".into(),
        step_order: 1,
        reason: Some("Bersihkan simbol".into()),
        technique_reason: None,
        recommended_technique: Some("regex strip".into()),
        status: "success".into(),
        user_decision: Some("approved".into()),
        generated_script: Some("df['price'] = df['price'].astype(float)".into()),
        parameters: None,
        render_mode: None,
    }];
    let export_catalog = db1
        .collect_export_session_catalog("s1", &exported_steps)
        .expect("collect export catalog");
    assert_eq!(export_catalog.len(), 1);
    assert_eq!(export_catalog[0].origin, "candidate");

    write_project_archive(
        &archive_path,
        ProjectArchiveInput {
            training_started: Some(false),
            dataset_path: &csv_path,
            dataset_name: "data.csv",
            source_path_hint: "data.csv",
            algorithm: None,
            dataset_access_mode: None,
            session_step_catalog: export_catalog,
            objective: None,
            steps: exported_steps,
            execution_manifest: serde_json::json!({
                "execution_manifest_version": 1,
                "dataset": {},
                "steps": [{ "step_id": "step-1", "code": "df['price'] = df['price'].astype(float)" }],
                "artifacts": []
            }),
            artifact_lease: None,
        },
    )
    .expect("write archive");

    let restored = read_project_archive(&archive_path).expect("read archive");
    assert_eq!(restored.manifest.session.session_step_catalog.len(), 1);

    let mut db2 = Database::open(Path::new(":memory:")).expect("db2");
    db2.restore_project_session(
        "s2-imported",
        &restored.manifest.session.dataset_name,
        &csv_path.to_string_lossy(),
        Some("classification"),
        None,
        None,
        &restored.manifest.steps,
        &restored.manifest.session.session_step_catalog,
    )
    .expect("restore on db2");

    let restored_session_cat = db2
        .list_session_catalog_steps("s2-imported")
        .expect("list restored session catalog");
    assert_eq!(restored_session_cat.len(), 1);
    assert_eq!(restored_session_cat[0].step_type, "currency_normalize");
    assert_eq!(restored_session_cat[0].phase, StepPhase::PreSplit);
    assert_eq!(restored_session_cat[0].origin, "candidate");
    assert!(
        db2.list_active_custom_step_catalog()
            .expect("global catalog on db2")
            .is_empty(),
        "Membuka .mlflow tidak boleh mempromosikan kandidat ke custom_step_catalog global"
    );

    let legacy_session: crate::models::ProjectSession = serde_json::from_value(serde_json::json!({
        "dataset_name": "old.csv",
        "algorithm": "random_forest"
    }))
    .expect("deserialize legacy ProjectSession");
    assert!(legacy_session.session_step_catalog.is_empty());

    let _ = std::fs::remove_dir_all(temp_dir);
}

#[test]
fn template_retrieval_matches_canonical_step_and_returns_no_match_for_new_candidate() {
    let db = Database::open(Path::new(":memory:")).expect("open db");
    let tpl = db
        .insert_template("imputation", "df = df.fillna(0)", "{}", "[\"pandas\"]")
        .expect("insert template");
    db.activate_template(tpl.id, tpl.version).expect("activate");
    db.conn
        .execute(
            "INSERT INTO experience_evaluations (origin, arm, dataset_fp, problem_type, template_id, template_version, feature_version, metric_name, test_score, status)
             VALUES ('seed', 'memory_fallback', 'ds-1', 'classification', ?1, ?2, 'v1', 'f1_weighted', 0.85, 'verified')",
            rusqlite::params![tpl.id, tpl.version],
        )
        .expect("insert verified eval");

    let canonical_from_alias = canonicalize_step_type("missing_values");
    let hit = retrieve_step_template(&db, &canonical_from_alias, "classification", "v1", &["pandas"])
        .expect("retrieve canonical");
    assert_eq!(
        hit,
        TemplateRetrieval::Match {
            id: tpl.id,
            version: tpl.version
        }
    );

    let miss = retrieve_step_template(
        &db,
        &canonicalize_step_type("currency_normalize"),
        "classification",
        "v1",
        &["pandas"],
    )
    .expect("retrieve candidate");
    assert_eq!(miss, TemplateRetrieval::NoMatch);
}
