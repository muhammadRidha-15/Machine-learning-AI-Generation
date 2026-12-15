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
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    listener.set_nonblocking(true).unwrap();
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
            let body = response.to_string();
            write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", body.len(), body).unwrap();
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
        ("/validate", json!({"valid":false})),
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
    assert_eq!(validated, ["x = 1", "x = 3", "x = 2", "x = 4", "x ="]);
    assert_eq!(provider_requests.join().unwrap().len(), 3);

    let db = state.db().unwrap();
    type Fields = (
        String,
        Option<i64>,
        Option<String>,
        Option<i64>,
        Option<i64>,
        i64,
        Option<String>,
    );
    let provenance = |id| {
        db.conn.query_row(
        "SELECT render_mode,template_version,fallback_reason,token_input,token_output,llm_calls,generated_script FROM pipeline_steps WHERE id=?1", [id],
        |row| Ok::<Fields, _>((row.get(0)?,row.get(1)?,row.get(2)?,row.get(3)?,row.get(4)?,row.get(5)?,row.get(6)?)),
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
            1,
            None
        )
    );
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
