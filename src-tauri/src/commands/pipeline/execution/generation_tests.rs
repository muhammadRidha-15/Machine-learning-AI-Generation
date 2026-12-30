// filepath: src/commands/pipeline/execution/generation_tests.rs

use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{json, Value};
use sha2::Digest;

use super::*;
use crate::ai::router9_client::NineRouterClient;
use crate::db::Database;
use crate::sidecar::client::PythonSidecarClient;

fn fake_http(
    responses: Vec<(&'static str, Value)>,
) -> (String, std::thread::JoinHandle<Vec<Value>>) {
    fake_http_with_status(
        responses
            .into_iter()
            .map(|(path, response)| (path, 200, response))
            .collect(),
    )
}

fn fake_http_with_status(
    responses: Vec<(&'static str, u16, Value)>,
) -> (String, std::thread::JoinHandle<Vec<Value>>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    listener.set_nonblocking(true).unwrap();
    let worker = std::thread::spawn(move || {
        responses.into_iter().map(|(path, status, response)| {
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
            let mut stream = loop {
                match listener.accept() {
                    Ok((stream, _)) => break stream,
                    Err(e) if e.kind() == std::io::ErrorKind::WouldBlock && std::time::Instant::now() < deadline =>
                        std::thread::sleep(std::time::Duration::from_millis(5)),
                    Err(error) => panic!("Missing request to {path}: {error}"),
                }
            };
            stream.set_nonblocking(false).unwrap();
            stream.set_read_timeout(Some(std::time::Duration::from_secs(5))).unwrap();
            let mut reader = BufReader::new(&mut stream);
            let mut line = String::new();
            reader.read_line(&mut line).unwrap();
            assert_eq!(line.split_whitespace().nth(1), Some(path));
            let mut size = 0;
            loop {
                line.clear();
                reader.read_line(&mut line).unwrap();
                if line.trim().is_empty() { break; }
                if let Some((key, value)) = line.split_once(':') {
                    if key.eq_ignore_ascii_case("content-length") { size = value.trim().parse().unwrap(); }
                }
            }
            let mut bytes = vec![0; size];
            reader.read_exact(&mut bytes).unwrap();
            let body = response.to_string();
            let reason = if status == 200 { "OK" } else { "Error" };
            write!(stream, "HTTP/1.1 {status} {reason}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", body.len(), body).unwrap();
            if size == 0 { Value::Null } else { serde_json::from_slice(&bytes).unwrap() }
        }).collect()
    });
    (url, worker)
}

fn setup() -> (AppState, DatasetProfile) {
    let db = Database::open(std::path::Path::new(":memory:")).unwrap();
    db.conn.execute_batch("INSERT INTO pipeline_steps (id,step_type) VALUES
        ('template','scaling'),('no-match','training'),('rejected','encoding'),('invalid-ai','training');").unwrap();
    for (step, code) in [("scaling", "x = 1"), ("encoding", "x = 2")] {
        let template = db.insert_template(step, code, "{}", "[]").unwrap();
        db.activate_template(template.id, template.version).unwrap();
        db.conn.execute("INSERT INTO experience_evaluations (origin, template_id, template_version, problem_type, feature_version, status, test_score)
            VALUES ('seed', ?1, ?2, 'classification', 'v1', 'verified', 0.9)", (template.id, template.version)).unwrap();
    }
    let state = AppState::test_state(db).unwrap();
    state
        .session
        .set_dataset_access_mode(Some(DatasetAccessMode::StructureOnly))
        .unwrap();
    let profile = crate::ai::dataset_access::test_support::profile_with_sample_sentinel();
    (state, profile)
}

#[tokio::test]
async fn encoding_rerun_replays_only_predecessors_and_commits_only_on_success() {
    const LOAD: &str = "df['Gender'] = 'F'";
    const ENCODE: &str = "df = df.drop(columns=['Gender'])";
    for success in [false, true] {
        let (mut state, profile) = setup();
        let old_history = [LOAD, ENCODE, "model = None"].map(|code| json!({
            "code": code,
            "code_sha256": format!("{:x}", sha2::Sha256::digest(code.as_bytes())),
            "status": "success", "validated": true, "replayable": true
        }));
        let (url, requests) = fake_http(vec![
            ("/health", json!({})),
            ("/session/old/replay-manifest", json!({"dataset":{"sha256":"dataset"}, "steps":old_history})),
            ("/health", json!({})),
            ("/session/create", json!({"session_id":"tmp"})),
            ("/health", json!({})),
            ("/session/tmp/replay", json!({"success":true})),
            ("/health", json!({})),
            ("/session/tmp/execute", json!({"success":success})),
            (if success { "/session/old" } else { "/session/tmp" }, json!({})),
        ]);
        state.python_client = Arc::new(PythonSidecarClient::new(&url));
        let db = state.db().unwrap();
        db.create_session("s", "source.csv").unwrap();
        for (id, order, code) in [("load", 1, LOAD), ("encoding", 2, ENCODE), ("training", 3, "model = None")] {
            db.conn.execute(
                "INSERT INTO pipeline_steps (id,session_id,step_order,step_type,step_name,status,user_decision,generated_script)
                 VALUES (?1,'s',?2,?1,?1,'success','approved',?3)", (id, order, code),
            ).unwrap();
        }
        let steps = db.get_project_steps("s").unwrap();
        drop(db);
        state.session.store_upload("source.csv".into(), Some("old".into()), profile,
            crate::models::SessionInfo { id: "s".into(), dataset_name: "source.csv".into() }).unwrap();
        state.session.update_after_step(None, Some("processed.csv".into())).unwrap();
        let context = crate::sidecar::client::SidecarContext {
            request_id: uuid::Uuid::new_v4(), execution_id: uuid::Uuid::new_v4(),
        };
        let guard = state.register_step_cancel("rerun-test");
        let result = rerun::execute(&state, &guard, "s", &steps, 2, "encoding", ENCODE, &context).await.unwrap();
        let requests = requests.join().unwrap();
        assert_eq!(requests[3]["csv_path"], "source.csv");
        assert_eq!(requests[5]["manifest"]["steps"], json!([old_history[0]]));
        assert_eq!(requests[7]["code"], ENCODE);
        assert_eq!(step_execution_succeeded(&result), success);
        assert_eq!(state.session.get_python_session_id().unwrap().as_deref(), Some(if success { "tmp" } else { "old" }));
        let after = state.db().unwrap().get_project_steps("s").unwrap();
        assert_eq!(after[2].status, if success { "pending" } else { "success" });
        assert_eq!(after[2].generated_script, steps[2].generated_script);
    }
}

fn packages() -> Value {
    json!({"packages":[],"python_version":"3","environment_path":"local"})
}

fn validation_allowlist() -> Value {
    json!([
        "pandas", "numpy", "sklearn", "matplotlib", "seaborn", "scipy", "math", "json", "warnings",
        "re", "string", "unicodedata", "collections", "imblearn", "xgboost", "stopwordsiso",
        "Sastrawi", "vaderSentiment", "emoji", "shap", "optuna"
    ])
}

#[tokio::test]
async fn mixed_steps_select_template_first_and_persist_fallback_before_execution() {
    let (mut state, profile) = setup();
    let (sidecar, sidecar_requests) = fake_http(vec![
        ("/health", json!({})),
        ("/packages/list", packages()),
        ("/validate", json!({"valid":true})),
        ("/execute/step", json!({"success":true})),
        ("/health", json!({})),
        ("/packages/list", packages()),
        // First AI generation also resolves the available-libraries prompt hint.
        ("/health", json!({})),
        ("/packages/list", packages()),
        ("/validate", json!({"valid":true})),
        ("/execute/step", json!({"success":true})),
        ("/health", json!({})),
        ("/packages/list", packages()),
        ("/validate", json!({"valid":false})),
        ("/validate", json!({"valid":true})),
        ("/health", json!({})),
        ("/packages/list", packages()),
        ("/validate", json!({"valid":false,"reasons":[{"message":"Pemanggilan 'globals' tidak diizinkan (baris 2)."}]})),
        ("/validate", json!({"valid":false,"reasons":[{"message":"Pemanggilan 'globals' tidak diizinkan (baris 2)."}]})),
        ("/validate", json!({"valid":false,"reasons":[{"message":"Pemanggilan 'globals' tidak diizinkan (baris 2)."}]})),
        ("/validate", json!({"valid":false,"reasons":[{"message":"Pemanggilan 'globals' tidak diizinkan (baris 2)."}]})),
        ("/validate", json!({"valid":false,"reasons":[{"message":"Pemanggilan 'globals' tidak diizinkan (baris 2)."}]})),
        ("/validate", json!({"valid":false,"reasons":[{"message":"Pemanggilan 'globals' tidak diizinkan (baris 2)."}]})),
    ]);
    state.python_client = Arc::new(PythonSidecarClient::new(&sidecar));
    // A valid template succeeds even without a configured provider.
    let prepared = prepare_step_code(
        |_, _| panic!("template used AI"),
        &state,
        "template",
        "scaling",
        &profile,
    )
    .await
    .unwrap();
    assert_eq!(
        (prepared.script.as_str(), prepared.provider_used.as_str()),
        ("x = 1", "template")
    );

    assert!(step_execution_succeeded(
        &run_prepared(&state, "scaling", &prepared).await
    ));

    let (provider, provider_requests) = fake_http(vec![
        (
            "/chat/completions",
            json!({"choices":[{"message":{"content":"x = 3"}}],"usage":{"prompt_tokens":27}}),
        ),
        (
            "/chat/completions",
            json!({"choices":[{"message":{"content":"x = 4"}}],"usage":{"completion_tokens":9}}),
        ),
        (
            "/chat/completions",
            json!({"choices":[{"message":{"content":"x ="}}]}),
        ),
        (
            "/chat/completions",
            json!({"choices":[{"message":{"content":"x ="}}]}),
        ),
        (
            "/chat/completions",
            json!({"choices":[{"message":{"content":"x ="}}]}),
        ),
        (
            "/chat/completions",
            json!({"choices":[{"message":{"content":"x ="}}]}),
        ),
        (
            "/chat/completions",
            json!({"choices":[{"message":{"content":"x ="}}]}),
        ),
        (
            "/chat/completions",
            json!({"choices":[{"message":{"content":"x ="}}]}),
        ),
    ]);
    let mut client = NineRouterClient::new("local-test".into());
    client.base_url = provider;
    state.ai_router().unwrap().nine_router = Some(client);
    for (id, step, code) in [
        ("no-match", "training", "x = 3"),
        ("rejected", "encoding", "x = 4"),
    ] {
        let prepared = prepare_step_code(|_, _| {}, &state, id, step, &profile)
            .await
            .unwrap();
        assert_eq!(
            (prepared.script.as_str(), prepared.provider_used.as_str()),
            (code, "9router")
        );
        if id == "no-match" {
            assert!(step_execution_succeeded(
                &run_prepared(&state, step, &prepared).await
            ));
        }
    }
    assert!(
        prepare_step_code(|_, _| {}, &state, "invalid-ai", "training", &profile)
            .await
            .is_err()
    );
    let requests = sidecar_requests.join().unwrap();
    let validated: Vec<_> = requests
        .iter()
        .filter_map(|request| request["code"].as_str())
        .collect();
    assert_eq!(validated, ["x = 1", "x = 3", "x = 2", "x = 4", "x =", "x =", "x =", "x =", "x =", "x ="]);
    assert_eq!(
        requests
            .iter()
            .filter(|request| request["script"].as_str().is_some())
            .count(),
        2
    );
    assert_eq!(provider_requests.join().unwrap().len(), 8);

    let db = state.db().unwrap();
    type Fields = (
        String,
        Option<i64>,
        Option<String>,
        Option<i64>,
        Option<i64>,
        i64,
        i64,
        Option<String>,
    );
    let provenance = |id| {
        db.conn.query_row(
        "SELECT render_mode,template_version,fallback_reason,token_input,token_output,llm_calls,ast_retry_count,generated_script FROM pipeline_steps WHERE id=?1", [id],
        |row| Ok::<Fields, _>((row.get(0)?,row.get(1)?,row.get(2)?,row.get(3)?,row.get(4)?,row.get(5)?,row.get(6)?,row.get(7)?)),
    ).unwrap()
    };
    assert_eq!(
        provenance("template"),
        (
            "template".into(),
            Some(1),
            None,
            Some(0),
            Some(0),
            0,
            0,
            Some("x = 1".into())
        )
    );
    assert_eq!(
        provenance("no-match"),
        (
            "ai".into(),
            None,
            Some("no_match".into()),
            Some(27),
            None,
            1,
            0,
            Some("x = 3".into())
        )
    );
    assert_eq!(
        provenance("rejected"),
        (
            "ai".into(),
            Some(1),
            Some("validation_failed".into()),
            None,
            Some(9),
            1,
            0,
            Some("x = 4".into())
        )
    );
    assert_eq!(
        provenance("invalid-ai"),
        (
            "ai".into(),
            None,
            Some("no_match".into()),
            None,
            None,
            6,
            5,
            None
        )
    );
    let last_error = db.get_step_last_error("invalid-ai").unwrap().unwrap();
    assert!(last_error.contains("globals") && last_error.contains("baris 2"));
}

#[tokio::test]
async fn ast_retry_succeeds_with_concise_feedback_and_accumulated_usage() {
    let (mut state, profile) = setup();
    let (sidecar, sidecar_requests) = fake_http(vec![
        ("/health", json!({})),
        ("/packages/list", packages()),
        ("/health", json!({})),
        ("/packages/list", packages()),
        (
            "/validate",
            json!({
                "valid": false,
                "reasons": [{"message": "Impor 'os' tidak diizinkan (baris 1)."}],
                "allowed_imports": validation_allowlist()
            }),
        ),
        (
            "/validate",
            json!({
                "valid": false,
                "reasons": [{"message": "Pemanggilan 'globals' tidak diizinkan (baris 2)."}],
                "allowed_imports": validation_allowlist()
            }),
        ),
        ("/validate", json!({"valid": true})),
    ]);
    state.python_client = Arc::new(PythonSidecarClient::new(&sidecar));
    let (provider, provider_requests) = fake_http(vec![
        (
            "/chat/completions",
            json!({"choices":[{"message":{"content":"import os\nx = 1"}}],"usage":{"prompt_tokens":10,"completion_tokens":2}}),
        ),
        (
            "/chat/completions",
            json!({"choices":[{"message":{"content":"y = 1\nz = globals()"}}],"usage":{"prompt_tokens":20,"completion_tokens":3}}),
        ),
        (
            "/chat/completions",
            json!({"choices":[{"message":{"content":"model = 1"}}],"usage":{"prompt_tokens":30,"completion_tokens":4}}),
        ),
    ]);
    let mut client = NineRouterClient::new("local-test".into());
    client.base_url = provider;
    state.ai_router().unwrap().nine_router = Some(client);
    state
        .db()
        .unwrap()
        .save_step_last_error("no-match", "stale error")
        .unwrap();
    let tracked = Arc::new(Mutex::new(Vec::new()));
    let tracked_ref = tracked.clone();
    let prepared = prepare_step_code(
        move |input, output| tracked_ref.lock().unwrap().push((input, output)),
        &state,
        "no-match",
        "training",
        &profile,
    )
    .await
    .unwrap();
    assert_eq!(prepared.script, "model = 1");
    assert_eq!(
        *tracked.lock().unwrap(),
        vec![(10, 2), (20, 3), (30, 4)]
    );

    let requests = provider_requests.join().unwrap();
    assert_eq!(requests.len(), 3);
    let prompt = |index: usize| {
        requests[index]["messages"]
            .as_array()
            .unwrap()
            .last()
            .unwrap()["content"]
            .as_str()
            .unwrap()
            .to_string()
    };
    let initial = prompt(0);
    assert!(!initial.contains("Perbaikan Validasi AST"));
    let first_retry = prompt(1);
    assert!(first_retry.contains("Percobaan perbaikan AST ke-1 dari 5"));
    assert!(first_retry.contains("   1: import os"));
    assert!(first_retry.contains("Impor 'os' tidak diizinkan (baris 1)."));
    for allowed in [
        "pandas",
        "numpy",
        "sklearn",
        "matplotlib",
        "seaborn",
        "scipy",
        "math",
        "json",
        "warnings",
        "re",
        "imblearn",
        "xgboost",
        "shap",
    ] {
        assert!(first_retry.contains(allowed), "missing allowlist item {allowed}");
    }
    let second_retry = prompt(2);
    assert!(second_retry.contains("Percobaan perbaikan AST ke-2 dari 5"));
    assert!(second_retry.contains("   2: z = globals()"));
    assert!(second_retry.contains("Pemanggilan 'globals' tidak diizinkan (baris 2)."));
    assert!(!second_retry.contains("import os"));
    assert!(!second_retry.contains("Impor 'os' tidak diizinkan"));

    let sidecar = sidecar_requests.join().unwrap();
    let validated: Vec<_> = sidecar
        .iter()
        .filter_map(|request| request["code"].as_str())
        .collect();
    assert_eq!(
        validated,
        ["import os\nx = 1", "y = 1\nz = globals()", "model = 1"]
    );
    let db = state.db().unwrap();
    let stored: (
        Option<String>,
        Option<i64>,
        Option<i64>,
        i64,
        i64,
        Option<String>,
    ) = db
        .conn
        .query_row(
            "SELECT generated_script, token_input, token_output, llm_calls, ast_retry_count, last_error
             FROM pipeline_steps WHERE id = 'no-match'",
            [],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                    row.get(5)?,
                ))
            },
        )
        .unwrap();
    assert_eq!(
        stored,
        (
            Some("model = 1".into()),
            Some(60),
            Some(9),
            3,
            2,
            None
        )
    );
}

fn legacy_ai_sidecar(validations: Vec<Value>) -> (String, std::thread::JoinHandle<Vec<Value>>) {
    let mut responses = vec![
        ("/health", json!({})),
        ("/packages/list", packages()),
        ("/health", json!({})),
        ("/packages/list", packages()),
    ];
    let mut validations = validations.into_iter();
    responses.push(("/validate", validations.next().expect("first validation")));
    responses.extend(validations.map(|validation| ("/validate", validation)));
    fake_http(responses)
}

#[tokio::test]
async fn empty_ai_script_retries_with_validator_allowlist() {
    let (mut state, profile) = setup();
    let (sidecar, sidecar_requests) = legacy_ai_sidecar(vec![
        json!({"valid": true, "allowed_imports": validation_allowlist()}),
        json!({"valid": true, "allowed_imports": validation_allowlist()}),
    ]);
    state.python_client = Arc::new(PythonSidecarClient::new(&sidecar));
    let (provider, provider_requests) = fake_http(vec![
        (
            "/chat/completions",
            json!({"choices":[{"message":{"content":""}}],"usage":{"prompt_tokens":7,"completion_tokens":1}}),
        ),
        (
            "/chat/completions",
            json!({"choices":[{"message":{"content":"model = 1"}}],"usage":{"prompt_tokens":9,"completion_tokens":2}}),
        ),
    ]);
    let mut client = NineRouterClient::new("local-test".into());
    client.base_url = provider;
    state.ai_router().unwrap().nine_router = Some(client);

    let prepared = prepare_step_code(|_, _| {}, &state, "no-match", "training", &profile)
        .await
        .expect("valid script after empty attempt");
    assert_eq!(prepared.script, "model = 1");

    let requests = provider_requests.join().unwrap();
    assert_eq!(requests.len(), 2);
    let retry_prompt = requests[1]["messages"]
        .as_array()
        .unwrap()
        .last()
        .unwrap()["content"]
        .as_str()
        .unwrap();
    assert!(retry_prompt.contains("Percobaan perbaikan AST ke-1 dari 5"));
    assert!(retry_prompt.contains("Skrip AI kosong."));
    assert!(retry_prompt.contains("imblearn"));
    let sidecar = sidecar_requests.join().unwrap();
    let validated: Vec<_> = sidecar
        .iter()
        .filter_map(|request| request["code"].as_str())
        .collect();
    assert_eq!(validated, ["", "model = 1"]);
    let db = state.db().unwrap();
    let stored: (Option<String>, i64, i64, Option<String>) = db
        .conn
        .query_row(
            "SELECT generated_script, llm_calls, ast_retry_count, last_error
             FROM pipeline_steps WHERE id = 'no-match'",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .unwrap();
    assert_eq!(
        stored,
        (Some("model = 1".into()), 2, 1, None)
    );
}

#[tokio::test]
async fn partial_usage_stays_null_while_calls_remain_exact() {
    let (mut state, profile) = setup();
    let (sidecar, _sidecar_requests) = legacy_ai_sidecar(vec![
        json!({"valid": false, "reasons": [{"message": "Impor 'os' tidak diizinkan (baris 1)."}]}),
        json!({"valid": true}),
    ]);
    state.python_client = Arc::new(PythonSidecarClient::new(&sidecar));
    let (provider, provider_requests) = fake_http(vec![
        (
            "/chat/completions",
            json!({"choices":[{"message":{"content":"import os\nx = 1"}}],"usage":{"prompt_tokens":11}}),
        ),
        (
            "/chat/completions",
            json!({"choices":[{"message":{"content":"model = 2"}}],"usage":{"prompt_tokens":13,"completion_tokens":7}}),
        ),
    ]);
    let mut client = NineRouterClient::new("local-test".into());
    client.base_url = provider;
    state.ai_router().unwrap().nine_router = Some(client);
    let tracked = Arc::new(Mutex::new(Vec::new()));
    let tracked_ref = tracked.clone();
    let prepared = prepare_step_code(
        move |input, output| tracked_ref.lock().unwrap().push((input, output)),
        &state,
        "no-match",
        "training",
        &profile,
    )
    .await
    .unwrap();
    assert_eq!(prepared.script, "model = 2");
    {
        let seen = tracked.lock().unwrap();
        assert_eq!(seen.len(), 2);
        assert_eq!(seen[0].0, 11);
        assert!(seen[0].1 > 0);
        assert_eq!(seen[1], (13, 7));
    }
    assert_eq!(provider_requests.join().unwrap().len(), 2);
    let db = state.db().unwrap();
    let stored: (Option<i64>, Option<i64>, i64, i64, Option<String>) = db
        .conn
        .query_row(
            "SELECT token_input, token_output, llm_calls, ast_retry_count, generated_script
             FROM pipeline_steps WHERE id = 'no-match'",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?)),
        )
        .unwrap();
    assert_eq!(
        stored,
        (Some(24), None, 2, 1, Some("model = 2".into()))
    );
}

#[tokio::test]
async fn validation_transport_failure_fails_fast_without_ast_retry() {
    let (mut state, profile) = setup();
    let (sidecar, sidecar_requests) = fake_http_with_status(vec![
        ("/health", 200, json!({})),
        ("/packages/list", 200, packages()),
        ("/health", 200, json!({})),
        ("/packages/list", 200, packages()),
        ("/validate", 500, json!({"detail": "boom"})),
    ]);
    state.python_client = Arc::new(PythonSidecarClient::new(&sidecar));
    let (provider, provider_requests) = fake_http(vec![(
        "/chat/completions",
        json!({"choices":[{"message":{"content":"model = 1"}}],"usage":{"prompt_tokens":10,"completion_tokens":4}}),
    )]);
    let mut client = NineRouterClient::new("local-test".into());
    client.base_url = provider;
    state.ai_router().unwrap().nine_router = Some(client);
    let error = prepare_step_code(|_, _| {}, &state, "no-match", "training", &profile)
        .await
        .err()
        .expect("validation transport failure must fail generation");
    assert!(error.contains("Validasi skrip AI gagal"), "{error}");
    assert_eq!(provider_requests.join().unwrap().len(), 1);
    let sidecar = sidecar_requests.join().unwrap();
    assert_eq!(
        sidecar
            .iter()
            .filter(|request| request["code"].as_str().is_some())
            .count(),
        1
    );
    let db = state.db().unwrap();
    let stored: (Option<String>, Option<i64>, Option<i64>, i64, i64) = db
        .conn
        .query_row(
            "SELECT generated_script, token_input, token_output, llm_calls, ast_retry_count
             FROM pipeline_steps WHERE id = 'no-match'",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?)),
        )
        .unwrap();
    assert_eq!(stored, (None, Some(10), Some(4), 1, 0));
    let last_error = db.get_step_last_error("no-match").unwrap().unwrap();
    assert!(last_error.contains("HTTP 500") && last_error.contains("boom"), "{last_error}");
}

#[tokio::test]
async fn provider_failure_fails_fast_and_persists_failed_call() {
    let (mut state, profile) = setup();
    let (sidecar, sidecar_requests) = fake_http(vec![
        ("/health", json!({})),
        ("/packages/list", packages()),
        ("/health", json!({})),
        ("/packages/list", packages()),
    ]);
    state.python_client = Arc::new(PythonSidecarClient::new(&sidecar));
    let (provider, provider_requests) = fake_http_with_status(vec![(
        "/chat/completions",
        500,
        json!({"error": "boom"}),
    )]);
    let mut client = NineRouterClient::new("local-test".into());
    client.base_url = provider;
    state.ai_router().unwrap().nine_router = Some(client);
    let error = prepare_step_code(|_, _| {}, &state, "no-match", "training", &profile)
        .await
        .err()
        .expect("provider failure must fail generation");
    assert!(error.starts_with("AI error:"), "{error}");
    assert_eq!(provider_requests.join().unwrap().len(), 1);
    let sidecar = sidecar_requests.join().unwrap();
    assert_eq!(
        sidecar
            .iter()
            .filter(|request| request["code"].as_str().is_some())
            .count(),
        0
    );
    let db = state.db().unwrap();
    let stored: (Option<String>, Option<i64>, Option<i64>, i64, i64) = db
        .conn
        .query_row(
            "SELECT generated_script, token_input, token_output, llm_calls, ast_retry_count
             FROM pipeline_steps WHERE id = 'no-match'",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?)),
        )
        .unwrap();
    assert_eq!(stored, (None, None, None, 1, 0));
    let last_error = db.get_step_last_error("no-match").unwrap().unwrap();
    assert!(last_error.starts_with("AI error:"), "{last_error}");
}

#[tokio::test]
async fn parameter_validation_failure_after_valid_ast_does_not_retry() {
    let (mut state, profile) = setup();
    let (sidecar, sidecar_requests) = legacy_ai_sidecar(vec![json!({"valid": true})]);
    state.python_client = Arc::new(PythonSidecarClient::new(&sidecar));
    let content = json!({
        "code": "model = 1",
        "parameters": [{"key": "bad"}]
    })
    .to_string();
    let (provider, provider_requests) = fake_http(vec![(
        "/chat/completions",
        json!({"choices":[{"message":{"content":content}}],"usage":{"prompt_tokens":8,"completion_tokens":3}}),
    )]);
    let mut client = NineRouterClient::new("local-test".into());
    client.base_url = provider;
    state.ai_router().unwrap().nine_router = Some(client);
    let error = prepare_step_code(|_, _| {}, &state, "no-match", "training", &profile)
        .await
        .err()
        .expect("invalid parameters must fail generation");
    assert!(error.contains("Parameter 'bad'"), "{error}");
    assert_eq!(provider_requests.join().unwrap().len(), 1);
    let sidecar = sidecar_requests.join().unwrap();
    assert_eq!(
        sidecar
            .iter()
            .filter(|request| request["code"].as_str().is_some())
            .count(),
        1
    );
    let db = state.db().unwrap();
    let stored: (Option<String>, i64, i64) = db
        .conn
        .query_row(
            "SELECT generated_script, llm_calls, ast_retry_count
             FROM pipeline_steps WHERE id = 'no-match'",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .unwrap();
    assert_eq!(stored, (None, 1, 0));
}

#[tokio::test]
async fn exhausted_ast_retries_mark_step_failed_without_execution() {
    let (mut state, profile) = setup();
    {
        let db = state.db().unwrap();
        db.create_session("s", "source.csv").unwrap();
        db.conn
            .execute(
                "UPDATE pipeline_steps SET session_id = 's', step_order = 1,
                    step_name = 'training', status = 'pending' WHERE id = 'no-match'",
                [],
            )
            .unwrap();
    }
    state
        .session
        .store_upload(
            "source.csv".into(),
            None,
            profile,
            crate::models::SessionInfo {
                id: "s".into(),
                dataset_name: "source.csv".into(),
            },
        )
        .unwrap();
    state
        .session
        .set_dataset_access_mode(Some(DatasetAccessMode::StructureOnly))
        .unwrap();
    let rejection = json!({
        "valid": false,
        "reasons": [{"message": "Pemanggilan 'globals' tidak diizinkan (baris 2)."}]
    });
    let (sidecar, sidecar_requests) = legacy_ai_sidecar(vec![rejection; 6]);
    state.python_client = Arc::new(PythonSidecarClient::new(&sidecar));
    let (provider, provider_requests) = fake_http(
        (0..6)
            .map(|_| {
                (
                    "/chat/completions",
                    json!({
                        "choices": [{"message": {"content": "y = 1\nz = globals()"}}],
                        "usage": {"prompt_tokens": 5, "completion_tokens": 2}
                    }),
                )
            })
            .collect(),
    );
    let mut client = NineRouterClient::new("local-test".into());
    client.base_url = provider;
    state.ai_router().unwrap().nine_router = Some(client);

    let result = run_step_core(
        &state,
        "no-match".into(),
        "training".into(),
        None,
        |_, _| {},
        |_| panic!("rejected script must never be emitted"),
        |_| {},
    )
    .await;
    let (result, record) = result.expect("repairable prepare failure should return a StepResult");
    assert!(record.is_none());
    assert!(!result.success);
    assert!(result.allow_automatic_repair, "AI step must offer automatic repair");
    assert!(result.stderr.contains("setelah 5x percobaan ulang"), "{}", result.stderr);
    assert_eq!(result.provider_used, "ai");
    assert_eq!(provider_requests.join().unwrap().len(), 6);
    let sidecar = sidecar_requests.join().unwrap();
    let validated: Vec<_> = sidecar
        .iter()
        .filter_map(|request| request["code"].as_str())
        .collect();
    assert_eq!(validated.len(), 6);
    assert!(sidecar
        .iter()
        .all(|request| request["script"].as_str().is_none()));
    let db = state.db().unwrap();
    assert_eq!(db.get_step_status("no-match").unwrap(), "failed");
    let stored: (Option<String>, Option<i64>, Option<i64>, i64, i64) = db
        .conn
        .query_row(
            "SELECT generated_script, token_input, token_output, llm_calls, ast_retry_count
             FROM pipeline_steps WHERE id = 'no-match'",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?)),
        )
        .unwrap();
    assert_eq!(stored, (None, Some(30), Some(12), 6, 5));
    let last_error = db.get_step_last_error("no-match").unwrap().unwrap();
    assert!(last_error.contains("globals") && last_error.contains("baris 2"));
    assert_eq!(db.session_ast_retry_count("s").unwrap(), 5);
}

fn hanging_provider() -> (String, Arc<AtomicUsize>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let hits = Arc::new(AtomicUsize::new(0));
    let hits_for_thread = hits.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { break };
            hits_for_thread.fetch_add(1, Ordering::SeqCst);
            let mut buffer = [0u8; 4096];
            let _ = stream.read(&mut buffer);
            std::thread::sleep(Duration::from_secs(5));
            let body = "{}";
            let _ = write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", body.len(), body);
        }
    });
    (url, hits)
}

fn provider_once_then_hang(content: &'static str) -> (String, Arc<AtomicUsize>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let hits = Arc::new(AtomicUsize::new(0));
    let hits_for_thread = hits.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { break };
            let hit = hits_for_thread.fetch_add(1, Ordering::SeqCst) + 1;
            stream.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
            let mut reader = BufReader::new(&mut stream);
            let mut line = String::new();
            let _ = reader.read_line(&mut line);
            let mut size = 0;
            loop {
                line.clear();
                if reader.read_line(&mut line).unwrap_or(0) == 0 || line.trim().is_empty() {
                    break;
                }
                if let Some((key, value)) = line.split_once(':') {
                    if key.eq_ignore_ascii_case("content-length") {
                        size = value.trim().parse().unwrap_or(0);
                    }
                }
            }
            let mut bytes = vec![0u8; size];
            let _ = reader.read_exact(&mut bytes);
            drop(reader);
            if hit == 1 {
                let body = json!({
                    "choices": [{"message": {"content": content}}],
                    "usage": {"prompt_tokens": 3}
                })
                .to_string();
                let _ = write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", body.len(), body);
            } else {
                std::thread::sleep(Duration::from_secs(5));
                let body = "{}";
                let _ = write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", body.len(), body);
            }
        }
    });
    (url, hits)
}

fn gated_fake_http(
    responses: Vec<(&'static str, Value)>,
    gate_path: &'static str,
) -> (
    String,
    std::sync::mpsc::Receiver<()>,
    std::sync::mpsc::Sender<()>,
    std::thread::JoinHandle<Vec<Value>>,
) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    listener.set_nonblocking(true).unwrap();
    let (started_tx, started_rx) = std::sync::mpsc::channel();
    let (release_tx, release_rx) = std::sync::mpsc::channel();
    let worker = std::thread::spawn(move || {
        responses.into_iter().map(|(path, response)| {
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
            let mut stream = loop {
                match listener.accept() {
                    Ok((stream, _)) => break stream,
                    Err(e) if e.kind() == std::io::ErrorKind::WouldBlock && std::time::Instant::now() < deadline =>
                        std::thread::sleep(std::time::Duration::from_millis(5)),
                    Err(error) => panic!("Missing request to {path}: {error}"),
                }
            };
            stream.set_nonblocking(false).unwrap();
            stream.set_read_timeout(Some(std::time::Duration::from_secs(5))).unwrap();
            let mut reader = BufReader::new(&mut stream);
            let mut line = String::new();
            reader.read_line(&mut line).unwrap();
            assert_eq!(line.split_whitespace().nth(1), Some(path));
            let mut size = 0;
            loop {
                line.clear();
                reader.read_line(&mut line).unwrap();
                if line.trim().is_empty() { break; }
                if let Some((key, value)) = line.split_once(':') {
                    if key.eq_ignore_ascii_case("content-length") { size = value.trim().parse().unwrap(); }
                }
            }
            let mut bytes = vec![0; size];
            reader.read_exact(&mut bytes).unwrap();
            drop(reader);
            if path == gate_path {
                let _ = started_tx.send(());
                let _ = release_rx.recv();
            }
            let body = response.to_string();
            write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", body.len(), body).unwrap();
            if size == 0 { Value::Null } else { serde_json::from_slice(&bytes).unwrap() }
        }).collect()
    });
    (url, started_rx, release_tx, worker)
}

#[tokio::test]
async fn run_step_cancel_during_ai_prepare_skips_kernel_and_restores_previous_status() {
    let (mut state, profile) = setup();
    {
        let db = state.db().unwrap();
        db.create_session("s", "source.csv").unwrap();
        db.conn.execute(
            "INSERT INTO pipeline_steps (id, session_id, step_order, step_type, step_name, status, generated_script)
             VALUES ('ai-step', 's', 1, 'training', 'training', 'failed', NULL)",
            [],
        ).unwrap();
    }
    state.session.store_upload(
        "source.csv".into(),
        None,
        profile,
        crate::models::SessionInfo { id: "s".into(), dataset_name: "source.csv".into() },
    ).unwrap();
    state.session.set_dataset_access_mode(Some(DatasetAccessMode::StructureOnly)).unwrap();
    let (sidecar, _sidecar_requests) = fake_http(vec![
        ("/health", json!({})),
        ("/packages/list", packages()),
        ("/health", json!({})),
        ("/packages/list", packages()),
    ]);
    state.python_client = Arc::new(PythonSidecarClient::new(&sidecar));
    let (provider, hits) = hanging_provider();
    let mut client = NineRouterClient::new("local-test".into());
    client.base_url = provider;
    state.ai_router().unwrap().nine_router = Some(client);
    let state = Arc::new(state);

    let handle = tokio::spawn({
        let state = Arc::clone(&state);
        async move {
            run_step_core(&state, "ai-step".into(), "training".into(), None, |_, _| {}, |_| Ok(()), |_| {}).await
        }
    });
    for _ in 0..200 {
        if hits.load(Ordering::SeqCst) > 0 { break; }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    assert!(hits.load(Ordering::SeqCst) > 0, "AI request never reached provider");
    assert_eq!(state.cancel_step("ai-step"), (true, false, None));
    let (result, record) = handle.await.unwrap().expect("cancel should return a StepResult");
    assert!(record.is_none());
    assert_eq!(result.error_code.as_deref(), Some("EXECUTION_CANCELLED"));
    assert!(!result.success);
    assert!(!state.has_step_cancel("ai-step"));
    assert!(state.workspace_operation().is_ok(), "workspace_operation lock leaked");
    let db = state.db().unwrap();
    assert_eq!(db.get_step_status("ai-step").unwrap(), "failed");
    assert_eq!(db.get_step_script("ai-step").unwrap(), None);
}

#[tokio::test]
async fn cancel_during_parameter_review_restores_generated_script_and_status() {
    let (mut state, profile) = setup();
    {
        let db = state.db().unwrap();
        db.create_session("s", "source.csv").unwrap();
        db.conn.execute(
            "UPDATE pipeline_steps SET session_id='s', step_order=1, step_name='training',
                status='pending', generated_script='old_model = 1', render_mode='template',
                template_id=1, template_version=1
             WHERE id='no-match'",
            [],
        ).unwrap();
    }
    state.session.store_upload(
        "source.csv".into(),
        None,
        profile,
        crate::models::SessionInfo { id: "s".into(), dataset_name: "source.csv".into() },
    ).unwrap();
    state.session.set_dataset_access_mode(Some(DatasetAccessMode::StructureOnly)).unwrap();
    let (sidecar, sidecar_requests) = fake_http(vec![
        ("/validate", json!({"valid": false, "reasons": [{"message": "stale template"}]})),
        ("/health", json!({})),
        ("/packages/list", packages()),
        ("/validate", json!({"valid": true})),
        ("/validate/parameter-literals", json!({"max_depth": 876543})),
    ]);
    state.python_client = Arc::new(PythonSidecarClient::new(&sidecar));
    let (provider, hits) = provider_once_then_hang("model = RandomForestClassifier(max_depth=876543)");
    let mut client = NineRouterClient::new("local-test".into());
    client.base_url = provider;
    state.ai_router().unwrap().nine_router = Some(client);
    let state = Arc::new(state);

    let handle = tokio::spawn({
        let state = Arc::clone(&state);
        async move {
            run_step_core(&state, "no-match".into(), "training".into(), None, |_, _| {}, |_| Ok(()), |_| {}).await
        }
    });
    for _ in 0..200 {
        if hits.load(Ordering::SeqCst) >= 2 { break; }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    assert!(hits.load(Ordering::SeqCst) >= 2, "parameter review never reached provider");
    assert_eq!(state.cancel_step("no-match"), (true, false, None));
    let (result, record) = handle.await.unwrap().expect("cancel should return a StepResult");
    assert!(record.is_none());
    assert_eq!(result.error_code.as_deref(), Some("EXECUTION_CANCELLED"));
    assert!(!result.success);
    assert!(!state.has_step_cancel("no-match"));
    assert!(state.workspace_operation().is_ok(), "workspace_operation lock leaked");
    let db = state.db().unwrap();
    assert_eq!(db.get_step_status("no-match").unwrap(), "pending");
    assert_eq!(db.get_step_script("no-match").unwrap().as_deref(), Some("old_model = 1"));
    assert_eq!(db.step_render_mode("no-match").unwrap().as_deref(), Some("template"));
    drop(db);
    sidecar_requests.join().unwrap();
}

#[tokio::test]
async fn cancel_during_rerun_targets_temporary_kernel_and_keeps_old_session() {
    const LOAD: &str = "df['Gender'] = 'F'";
    const ENCODE: &str = "df = df.drop(columns=['Gender'])";
    let (mut state, profile) = setup();
    let old_history = [LOAD, ENCODE, "model = None"].map(|code| json!({
        "code": code,
        "code_sha256": format!("{:x}", sha2::Sha256::digest(code.as_bytes())),
        "status": "success", "validated": true, "replayable": true
    }));
    let (url, started, release, requests) = gated_fake_http(
        vec![
            ("/health", json!({})),
            ("/session/old/replay-manifest", json!({"dataset":{"sha256":"dataset"}, "steps":old_history})),
            ("/health", json!({})),
            ("/session/create", json!({"session_id":"tmp"})),
            ("/health", json!({})),
            ("/session/tmp/replay", json!({"success":true})),
            ("/health", json!({})),
            ("/session/tmp/execute", json!({"success":true})),
            ("/session/tmp", json!({})),
        ],
        "/session/tmp/execute",
    );
    state.python_client = Arc::new(PythonSidecarClient::new(&url));
    {
        let db = state.db().unwrap();
        db.create_session("s", "source.csv").unwrap();
        for (id, order, code) in [("load", 1, LOAD), ("encoding", 2, ENCODE), ("training", 3, "model = None")] {
            db.conn.execute(
                "INSERT INTO pipeline_steps (id,session_id,step_order,step_type,step_name,status,user_decision,generated_script)
                 VALUES (?1,'s',?2,?1,?1,'success','approved',?3)", (id, order, code),
            ).unwrap();
        }
    }
    state.session.store_upload(
        "source.csv".into(),
        Some("old".into()),
        profile,
        crate::models::SessionInfo { id: "s".into(), dataset_name: "source.csv".into() },
    ).unwrap();
    state.session.update_after_step(None, Some("processed.csv".into())).unwrap();
    let state = Arc::new(state);
    let guard = state.register_step_cancel("rerun-step");
    let handle = tokio::spawn({
        let state = Arc::clone(&state);
        async move {
            let steps = state.db().unwrap().get_project_steps("s").unwrap();
            let context = crate::sidecar::client::SidecarContext {
                request_id: uuid::Uuid::new_v4(),
                execution_id: uuid::Uuid::new_v4(),
            };
            rerun::execute(&state, &guard, "s", &steps, 2, "encoding", ENCODE, &context).await
        }
    });
    for _ in 0..500 {
        if started.try_recv().is_ok() { break; }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    assert_eq!(
        state.cancel_step("rerun-step"),
        (true, false, Some("tmp".to_string()))
    );
    release.send(()).unwrap();
    let outcome = handle.await.unwrap();
    assert!(
        outcome.as_ref().err().is_some_and(|error| error.contains("EXECUTION_CANCELLED")),
        "unexpected outcome: {outcome:?}"
    );
    requests.join().unwrap();
    assert_eq!(state.session.get_python_session_id().unwrap().as_deref(), Some("old"));
    assert!(!state.has_step_cancel("rerun-step"));
    let db = state.db().unwrap();
    assert_eq!(db.get_step_status("training").unwrap(), "success");
    assert_eq!(db.get_step_script("training").unwrap().as_deref(), Some("model = None"));
}

async fn run_prepared(state: &AppState, step: &str, prepared: &PreparedStep) -> Value {
    let context = crate::sidecar::client::SidecarContext {
        request_id: uuid::Uuid::new_v4(),
        execution_id: uuid::Uuid::new_v4(),
    };
    let guard = state.register_step_cancel("run-prepared");
    execute_step_script(state, &guard, step, &prepared.script, "fixture.csv", &context)
        .await
        .unwrap()
}

#[tokio::test]
async fn review_only_sends_metadata_and_reuses_selections_after_failure() {
    let (_, profile) = setup();
    let path = std::env::temp_dir().join(format!("review-{}.db", uuid::Uuid::new_v4()));
    let db = Database::open(&path).unwrap();
    db.conn
        .execute(
            "INSERT INTO pipeline_steps (id, step_type) VALUES ('no-match', 'training')",
            [],
        )
        .unwrap();
    let mut state = AppState::test_state(db).unwrap();
    state
        .session
        .set_dataset_access_mode(Some(DatasetAccessMode::StructureOnly))
        .unwrap();
    let source = "from sklearn.ensemble import RandomForestClassifier
model = RandomForestClassifier(max_depth=876543)";
    state
        .db()
        .unwrap()
        .save_generated_step(
            "no-match",
            Some(source),
            &StepProvenance {
                mode: Some("ai"),
                ..Default::default()
            },
        )
        .unwrap();
    let (sidecar, sidecar_requests) = fake_http(vec![
        ("/validate", json!({"valid":true})),
        ("/validate/parameter-literals", json!({"max_depth":876543})),
        ("/execute/step", json!({"success":false})),
        ("/validate", json!({"valid":true})),
        ("/execute/step", json!({"success":true})),
        ("/validate/parameter-literals", json!({"max_depth":876543})),
    ]);
    state.python_client = Arc::new(PythonSidecarClient::new(&sidecar));
    let (provider, provider_requests) = fake_http(vec![(
        "/chat/completions",
        json!({"choices":[{"message":{"content":"[1]"}}]}),
    )]);
    let mut client = NineRouterClient::new("local-test".into());
    client.base_url = provider;
    state.ai_router().unwrap().nine_router = Some(client);
    let usage = Mutex::new(0);
    for success in [false, true] {
        let step = prepare_step_code(|_, _| {}, &state, "no-match", "training", &profile)
            .await
            .unwrap();
        let pending = parameter_review::review(
            |_, _| *usage.lock().unwrap() += 1,
            &state,
            "no-match",
            "training",
            &step.script,
            step.parameters.clone(),
        )
        .await;
        let raw = run_prepared(&state, "training", &step).await;
        assert_eq!(step_execution_succeeded(&raw), success);
        let saved = reconcile_executed_parameters(
            &state,
            "no-match",
            &step.script,
            step_execution_succeeded(&raw),
            &raw,
            pending,
        )
        .await
        .unwrap();
        let db = state.db().unwrap();
        let cache: (String, Option<i64>, Option<i64>) = db.conn.query_row("SELECT selected_ids_json, token_input, token_output FROM step_parameter_review_selections", [], |row| Ok((row.get(0)?,row.get(1)?,row.get(2)?))).unwrap();
        assert_eq!(cache, ("[1]".into(), None, None));
        if success {
            assert_eq!(saved.unwrap()[0].value, json!(876543));
        } else {
            assert!(saved.is_none());
            let reopened = Database::open(&path).unwrap();
            assert!(reopened.get_step_parameters("no-match").unwrap().is_empty());
            assert_eq!(
                reopened
                    .completed_parameter_review("no-match", source)
                    .unwrap(),
                Some(vec![1])
            );
            assert!(reopened
                .completed_parameter_review("no-match", "other version")
                .unwrap()
                .is_none());
        }
    }
    assert_eq!(*usage.lock().unwrap(), 1);
    sidecar_requests.join().unwrap();
    let requests = provider_requests.join().unwrap();
    let metadata: Value =
        serde_json::from_str(requests[0]["messages"][1]["content"].as_str().unwrap()).unwrap();
    assert_eq!(
        metadata,
        json!({"step_type":"training","candidates":[{"id":1,"name":"max_depth","type":"number"}]})
    );
    let db = state.db().unwrap();
    db.save_user_step_script("no-match", "x = 5").unwrap();
    assert_eq!(
        db.step_render_mode("no-match").unwrap().as_deref(),
        Some("user_edit")
    );
    assert!(db
        .completed_parameter_review("no-match", "x = 5")
        .unwrap()
        .is_none());
    drop(db);
    drop(state);
    std::fs::remove_file(path).unwrap();
}

#[tokio::test]
async fn no_safe_candidate_is_cached_without_calling_provider() {
    let (state, _) = setup();
    let script = "x = 1";
    let id = "no-match";
    state
        .db()
        .unwrap()
        .save_generated_step(
            id,
            Some(script),
            &StepProvenance {
                mode: Some("ai"),
                ..Default::default()
            },
        )
        .unwrap();
    for _ in 0..2 {
        let pending = parameter_review::review(
            |_, _| panic!("no candidates"),
            &state,
            id,
            "outlier",
            script,
            None,
        )
        .await
        .unwrap();
        assert!(pending.verified(&state, id, script).await.is_none());
    }
    assert_eq!(
        state
            .db()
            .unwrap()
            .completed_parameter_review(id, script)
            .unwrap(),
        Some(vec![])
    );
}

#[tokio::test]
async fn template_failure_blocks_repair_and_cached_rejection_skips_template_lookup() {
    let (mut state, profile) = setup();
    state
        .db()
        .unwrap()
        .save_generated_step(
            "template",
            Some("x = 1"),
            &StepProvenance {
                mode: Some("template"),
                template: Some((1, 1)),
                ..Default::default()
            },
        )
        .unwrap();
    let (sidecar, sidecar_requests) = fake_http(vec![
        ("/validate", json!({"valid":true})),
        ("/execute/step", json!({"success":false})),
        ("/validate", json!({"valid":false})),
        // AI generation resolves the available-libraries prompt hint first.
        ("/health", json!({})),
        ("/packages/list", packages()),
        ("/validate", json!({"valid":true})),
        ("/execute/step", json!({"success":true})),
    ]);
    state.python_client = Arc::new(PythonSidecarClient::new(&sidecar));
    let step = prepare_step_code(
        |_, _| panic!("template used provider"),
        &state,
        "template",
        "scaling",
        &profile,
    )
    .await
    .unwrap();
    assert!(parameter_review::review(
        |_, _| panic!("template used review"),
        &state,
        "template",
        "scaling",
        &step.script,
        None
    )
    .await
    .is_none());
    let raw = run_prepared(&state, "scaling", &step).await;
    let result = map_sidecar_execution_result(
        &raw,
        step_execution_succeeded(&raw),
        step.script,
        step.provider_used,
        step.origin,
        None,
        None,
    );
    assert!(!result.success && !result.allow_automatic_repair);

    let (provider, requests) = fake_http(vec![(
        "/chat/completions",
        json!({"choices":[{"message":{"content":"x = 5"}}]}),
    )]);
    let mut client = NineRouterClient::new("local-test".into());
    client.base_url = provider;
    state.ai_router().unwrap().nine_router = Some(client);
    let step = prepare_step_code(|_, _| {}, &state, "template", "scaling", &profile)
        .await
        .unwrap();
    assert_eq!(step.script, "x = 5");
    assert!(step_execution_succeeded(
        &run_prepared(&state, "scaling", &step).await
    ));
    assert_eq!(sidecar_requests.join().unwrap()[6]["script"], "x = 5");
    assert_eq!(requests.join().unwrap().len(), 1);
    let db = state.db().unwrap();
    let row: (String, i64) = db
        .conn
        .query_row(
            "SELECT fallback_reason, template_version FROM pipeline_steps WHERE id='template'",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .unwrap();
    assert_eq!(row, ("validation_failed".into(), 1));
}

#[tokio::test]
async fn encoding_step_sends_step_type_to_validate_and_session_execute() {
    const TRAIN_ONLY: &str = "import pandas as pd\nis_train = df['split_set'] == 'train'\nfreq_map = df.loc[is_train, 'city'].value_counts(normalize=True)\ndf['city_freq'] = df['city'].map(freq_map).fillna(0)\ndf = df.drop(columns=['city'])";
    let (mut state, profile) = setup();
    {
        let db = state.db().unwrap();
        db.create_session("s", "source.csv").unwrap();
        db.conn
            .execute(
                "UPDATE pipeline_steps SET session_id = 's', step_order = 1,
                    step_name = 'encoding', status = 'pending', generated_script = ?1,
                    render_mode = 'template'
                 WHERE id = 'rejected'",
                [TRAIN_ONLY],
            )
            .unwrap();
    }
    state
        .session
        .store_upload(
            "source.csv".into(),
            None,
            profile,
            crate::models::SessionInfo {
                id: "s".into(),
                dataset_name: "source.csv".into(),
            },
        )
        .unwrap();
    state.session.set_python_session_id(Some("sid".into())).unwrap();
    let (sidecar, requests) = fake_http(vec![
        ("/validate", json!({"valid": true})),
        ("/health", json!({})),
        ("/session/sid/execute", json!({"success": true})),
    ]);
    state.python_client = Arc::new(PythonSidecarClient::new(&sidecar));

    let (result, record) = run_step_core(
        &state,
        "rejected".into(),
        "encoding".into(),
        None,
        |_, _| {},
        |_| Ok(()),
        |_| {},
    )
    .await
    .expect("encoding step should run through kernel");
    assert!(result.success, "{}", result.stderr);
    assert_eq!(result.generated_script, TRAIN_ONLY);
    assert_eq!(record, Some((true, true)));
    let requests = requests.join().unwrap();
    assert_eq!(requests.len(), 3);
    assert_eq!(requests[0]["step_type"], "encoding");
    assert_eq!(requests[0]["code"], TRAIN_ONLY);
    assert_eq!(requests[2]["step_type"], "encoding");
    assert_eq!(requests[2]["code"], TRAIN_ONLY);
}

#[tokio::test]
async fn evaluation_step_parses_uniform_metrics_and_finalizes_with_macro_f1() {
    const SCRIPT: &str = "print('evaluation')";
    const STDOUT: &str = "Accuracy: 0.8800
Precision (macro): 0.7900
Recall (macro): 0.8000
F1-Macro: 0.7950
Precision (weighted): 0.8850
Recall (weighted): 0.8800
F1-Score (weighted): 0.8820
Precision (per class): {\"normal\": 0.94, \"fraud\": 0.64}
Recall (per class): {\"normal\": 0.93, \"fraud\": 0.67}
F1 (per class): {\"normal\": 0.935, \"fraud\": 0.655}
PR-AUC: {\"normal\": 0.98, \"fraud\": 0.81, \"macro\": 0.895, \"weighted\": 0.963}
Confusion Matrix: [[186, 14], [10, 20]]
Baseline F1-Macro: 0.5000
Unique Predictions: 2
";
    let (mut state, profile) = setup();
    {
        let db = state.db().unwrap();
        db.create_session("s", "source.csv").unwrap();
        db.conn
            .execute(
                "INSERT INTO pipeline_steps (id, session_id, step_order, step_type, step_name, status, generated_script)
                 VALUES ('eval', 's', 1, 'evaluation', 'evaluation', 'pending', ?1)",
                [SCRIPT],
            )
            .unwrap();
    }
    state
        .session
        .store_upload(
            "source.csv".into(),
            None,
            profile,
            crate::models::SessionInfo {
                id: "s".into(),
                dataset_name: "source.csv".into(),
            },
        )
        .unwrap();
    state.session.set_target_column("target".into()).unwrap();
    state.session.set_python_session_id(Some("sid".into())).unwrap();
    let (sidecar, requests) = fake_http(vec![
        ("/health", json!({})),
        ("/session/sid/execute", json!({"success": true, "stdout": STDOUT})),
    ]);
    state.python_client = Arc::new(PythonSidecarClient::new(&sidecar));

    let (result, record) = run_step_core(
        &state,
        "eval".into(),
        "evaluation".into(),
        None,
        |_, _| {},
        |_| Ok(()),
        |_| {},
    )
    .await
    .expect("evaluation step should run through kernel");
    assert!(result.success, "{}", result.stderr);
    assert_eq!(record.map(|(success, _)| success), Some(true));

    // `cmd_run_step` menandai step sukses lalu memanggil finalize otomatis.
    state.db().unwrap().update_step_status("eval", "success").unwrap();
    let finalized = crate::workspace::evaluation_service::finalize_current_session(&state)
        .await
        .expect("finalize evaluation");
    assert!(finalized.recorded);
    let improvement = finalized.score_improvement.expect("verified improvement");
    assert!((improvement - 0.295).abs() < 1e-9, "{improvement}");

    let summary = state
        .db()
        .unwrap()
        .get_step_execution_summary_by_type("s", "evaluation")
        .unwrap()
        .expect("evaluation summary");
    let execution_output = summary.execution_output.expect("execution output");
    let metrics = execution_output["metrics"].clone();
    for key in [
        "f1_macro",
        "precision_macro",
        "recall_macro",
        "precision_per_class",
        "recall_per_class",
        "f1_per_class",
        "pr_auc",
        "accuracy",
        "f1_weighted",
        "confusion_matrix",
    ] {
        assert!(metrics.get(key).is_some(), "metric {key} hilang: {metrics}");
    }
    assert_eq!(metrics["f1_macro"], 0.795);
    assert_eq!(metrics["f1_weighted"], 0.882);
    assert_eq!(metrics["pr_auc"]["macro"], 0.895);
    assert_eq!(metrics["confusion_matrix"], json!([[186, 14], [10, 20]]));
    assert_eq!(execution_output["baseline_score"], 0.5);
    assert_eq!(execution_output["dummy_f1_macro"], 0.5);
    assert_eq!(execution_output["baseline_metric"], "f1_macro");
    assert_eq!(execution_output["baseline_strategy"], "dummy_most_frequent");

    let row: (String, Option<f64>, Option<f64>, String) = state
        .db()
        .unwrap()
        .conn
        .query_row(
            "SELECT metric_name, test_score, baseline_score, status FROM experience_evaluations WHERE origin = 'interactive'",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .expect("evaluation row");
    assert_eq!(
        row,
        (
            "f1_macro".to_string(),
            Some(0.795),
            Some(0.5),
            "verified".to_string()
        )
    );

    let requests = requests.join().unwrap();
    assert_eq!(requests.len(), 2);
    assert_eq!(requests[1]["step_type"], "evaluation");
}

async fn run_evaluation_and_finalize(
    stdout: &str,
) -> (String, Option<f64>, Option<f64>, Option<f64>, Value) {
    const SCRIPT: &str = "print('evaluation')";
    let (mut state, profile) = setup();
    {
        let db = state.db().unwrap();
        db.create_session("s", "source.csv").unwrap();
        db.conn
            .execute(
                "INSERT INTO pipeline_steps (id, session_id, step_order, step_type, step_name, status, generated_script)
                 VALUES ('eval', 's', 1, 'evaluation', 'evaluation', 'pending', ?1)",
                [SCRIPT],
            )
            .unwrap();
    }
    state
        .session
        .store_upload(
            "source.csv".into(),
            None,
            profile,
            crate::models::SessionInfo {
                id: "s".into(),
                dataset_name: "source.csv".into(),
            },
        )
        .unwrap();
    state.session.set_target_column("target".into()).unwrap();
    state.session.set_python_session_id(Some("sid".into())).unwrap();
    let (sidecar, requests) = fake_http(vec![
        ("/health", json!({})),
        ("/session/sid/execute", json!({"success": true, "stdout": stdout})),
    ]);
    state.python_client = Arc::new(PythonSidecarClient::new(&sidecar));

    let (result, _) = run_step_core(
        &state,
        "eval".into(),
        "evaluation".into(),
        None,
        |_, _| {},
        |_| Ok(()),
        |_| {},
    )
    .await
    .expect("evaluation step should run through kernel");
    assert!(result.success, "{}", result.stderr);
    state.db().unwrap().update_step_status("eval", "success").unwrap();

    let finalized = crate::workspace::evaluation_service::finalize_current_session(&state)
        .await
        .expect("finalize evaluation");
    assert!(finalized.recorded);
    let execution_output = state
        .db()
        .unwrap()
        .get_step_execution_summary_by_type("s", "evaluation")
        .unwrap()
        .expect("evaluation summary")
        .execution_output
        .expect("execution output");
    let row: (String, Option<f64>, Option<f64>) = state
        .db()
        .unwrap()
        .conn
        .query_row(
            "SELECT status, test_score, baseline_score FROM experience_evaluations WHERE origin = 'interactive'",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .expect("evaluation row");
    let requests = requests.join().unwrap();
    assert_eq!(requests.len(), 2);
    (
        row.0,
        row.1,
        row.2,
        finalized.score_improvement,
        execution_output,
    )
}

#[tokio::test]
async fn stress_threshold_constant_normal_not_verified_and_better_model_verified() {
    // `Social_media_impact_on_life.csv`: >= 27 -> 228 high / 4226 normal / 46 dropped;
    // > 27 -> 181 high / 4273 normal / 46 dropped.
    let cases = [
        (
            ">= 27",
            "Accuracy: 0.9488\nF1-Macro: 0.4869\nBaseline F1-Macro: 0.4869\nUnique Predictions: 1\nConfusion Matrix: [[0, 228], [0, 4226]]\n",
            "Accuracy: 0.9000\nF1-Macro: 0.7000\nBaseline F1-Macro: 0.4869\nUnique Predictions: 2\nConfusion Matrix: [[150, 78], [200, 4026]]\n",
            0.4869,
            0.4869,
            0.70,
        ),
        (
            "> 27",
            "Accuracy: 0.9594\nF1-Macro: 0.4896\nBaseline F1-Macro: 0.4896\nUnique Predictions: 1\nConfusion Matrix: [[0, 181], [0, 4273]]\n",
            "Accuracy: 0.9100\nF1-Macro: 0.7100\nBaseline F1-Macro: 0.4896\nUnique Predictions: 2\nConfusion Matrix: [[120, 61], [180, 4093]]\n",
            0.4896,
            0.4896,
            0.71,
        ),
    ];

    for (label, constant_stdout, better_stdout, constant_score, baseline, better_score) in cases {
        let (status, test_score, recorded_baseline, improvement, output) =
            run_evaluation_and_finalize(constant_stdout).await;
        assert_eq!(status, "low_quality", "threshold {label}: selalu normal bukan verified");
        assert_eq!(test_score, Some(constant_score), "threshold {label}");
        assert_eq!(recorded_baseline, Some(baseline), "threshold {label}");
        assert_eq!(improvement, None, "threshold {label}");
        assert_eq!(output["baseline_score"], baseline, "threshold {label}");
        assert_eq!(output["dummy_f1_macro"], baseline, "threshold {label}");
        assert_eq!(output["baseline_metric"], "f1_macro", "threshold {label}");
        assert_eq!(
            output["baseline_strategy"], "dummy_most_frequent",
            "threshold {label}"
        );

        let (status, test_score, recorded_baseline, improvement, _) =
            run_evaluation_and_finalize(better_stdout).await;
        assert_eq!(status, "verified", "threshold {label}: model lebih baik verified");
        assert_eq!(test_score, Some(better_score), "threshold {label}");
        assert_eq!(recorded_baseline, Some(baseline), "threshold {label}");
        assert!(
            improvement.is_some_and(|value| value > 0.0),
            "threshold {label}: improvement positif"
        );
    }
}
