// filepath: src/commands/pipeline/chat_code_apply.rs
//! TICK-951: terapkan blok kode perbaikan dari chat ke StepCard setelah lolos validasi AST.
//! Tidak pernah menjalankan step otomatis (Human-in-the-Loop).

use tauri::{Emitter, State};

use crate::sidecar::client::ScriptValidation;
use crate::state::AppState;

const STEP_EVENT_SCRIPT_READY: &str = "step:script_ready";

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ApplyChatCodeOutcome {
    pub step_id: String,
    pub script: String,
}

/// Validasi input sebelum menyentuh DB atau sidecar.
pub(crate) fn validate_apply_inputs(step_id: &str, script: &str) -> Result<(), String> {
    if step_id.trim().is_empty() {
        return Err("Step ID tidak boleh kosong.".to_string());
    }
    if script.trim().is_empty() {
        return Err("Kode yang akan diterapkan tidak boleh kosong.".to_string());
    }
    Ok(())
}

/// Tolak target yang tidak boleh ditimpa kode chat.
pub(crate) fn guard_apply_target(
    step_type: &str,
    render_mode: Option<&str>,
) -> Result<(), String> {
    if step_type == "load_data" {
        return Err("Kode chat tidak dapat diterapkan ke langkah load_data.".to_string());
    }
    if render_mode == Some("template") {
        return Err("Langkah bertipe template tidak dapat ditimpa oleh kode chat.".to_string());
    }
    Ok(())
}

/// Inti command: validasi AST dulu, baru tulis `user_edit` + status `pending`.
pub(crate) async fn apply_chat_code_to_step_core(
    state: &AppState,
    step_id: &str,
    script: &str,
) -> Result<ApplyChatCodeOutcome, String> {
    let _operation = state.workspace_operation()?;
    validate_apply_inputs(step_id, script)?;

    let active_session = state
        .session
        .get_current_session()?
        .ok_or_else(|| "Tidak ada sesi aktif untuk menerapkan kode.".to_string())?;

    let (step_type, render_mode, step_session_id) = {
        let db = state.db()?;
        db.get_step_apply_target(step_id)
            .map_err(|error| format!("Gagal membaca step: {error}"))?
            .ok_or_else(|| format!("Step tidak ditemukan: {step_id}"))?
    };
    if step_session_id.as_deref() != Some(active_session.id.as_str()) {
        return Err("Step tidak berada pada sesi aktif.".to_string());
    }
    guard_apply_target(&step_type, render_mode.as_deref())?;

    match state
        .python_client
        .validate_script_outcome("", script, Some(&step_type))
        .await
    {
        ScriptValidation::Valid { .. } => {}
        ScriptValidation::Rejected { message, .. } => {
            return Err(format!("Validasi AST gagal: {message}"));
        }
        ScriptValidation::Transport(message) => {
            return Err(format!(
                "Validasi AST gagal: sidecar validasi tidak dapat dihubungi: {message}"
            ));
        }
    }

    {
        let db = state.db()?;
        db.save_applied_chat_user_step_script(step_id, script)
            .map_err(|error| format!("Gagal menyimpan script step: {error}"))?;
    }

    Ok(ApplyChatCodeOutcome {
        step_id: step_id.to_string(),
        script: script.to_string(),
    })
}

#[tauri::command]
pub async fn cmd_apply_chat_code_to_step(
    step_id: String,
    script: String,
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let outcome = apply_chat_code_to_step_core(&state, &step_id, &script).await?;
    app.emit(
        STEP_EVENT_SCRIPT_READY,
        serde_json::json!({
            "step_id": outcome.step_id,
            "script": outcome.script,
        }),
    )
    .ok();
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::TcpListener;
    use std::path::Path;
    use std::sync::Arc;

    use serde_json::{json, Value};

    use super::*;
    use crate::db::Database;
    use crate::models::SessionInfo;
    use crate::sidecar::client::PythonSidecarClient;

    const UNREACHABLE_SIDECAR: &str = "http://127.0.0.1:1";

    fn fake_validate_server(status: u16, response: Value) -> (String, std::thread::JoinHandle<Vec<Value>>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        listener.set_nonblocking(true).unwrap();
        let worker = std::thread::spawn(move || {
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
            let mut stream = loop {
                match listener.accept() {
                    Ok((stream, _)) => break stream,
                    Err(error)
                        if error.kind() == std::io::ErrorKind::WouldBlock
                            && std::time::Instant::now() < deadline =>
                    {
                        std::thread::sleep(std::time::Duration::from_millis(5));
                    }
                    Err(error) => panic!("Missing /validate request: {error}"),
                }
            };
            stream.set_nonblocking(false).unwrap();
            stream
                .set_read_timeout(Some(std::time::Duration::from_secs(5)))
                .unwrap();
            let mut reader = BufReader::new(&mut stream);
            let mut line = String::new();
            reader.read_line(&mut line).unwrap();
            assert_eq!(line.split_whitespace().nth(1), Some("/validate"));
            let mut size = 0;
            loop {
                line.clear();
                reader.read_line(&mut line).unwrap();
                if line.trim().is_empty() {
                    break;
                }
                if let Some((key, value)) = line.split_once(':') {
                    if key.eq_ignore_ascii_case("content-length") {
                        size = value.trim().parse().unwrap();
                    }
                }
            }
            let mut bytes = vec![0; size];
            reader.read_exact(&mut bytes).unwrap();
            let body = response.to_string();
            let reason = if status == 200 { "OK" } else { "Error" };
            write!(
                stream,
                "HTTP/1.1 {status} {reason}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body.len(),
                body
            )
            .unwrap();
            vec![serde_json::from_slice(&bytes).unwrap()]
        });
        (url, worker)
    }

    fn setup_step_for_session(
        step_type: &str,
        render_mode: Option<&str>,
        old_script: &str,
        sidecar_url: &str,
        step_session_id: &str,
        active_session_id: Option<&str>,
    ) -> AppState {
        let db = Database::open(Path::new(":memory:")).unwrap();
        db.create_session("session-1", "dataset.csv").unwrap();
        if step_session_id != "session-1" {
            db.create_session(step_session_id, "other.csv").unwrap();
        }
        db.conn
            .execute(
                "INSERT INTO pipeline_steps (id, session_id, step_order, step_type, step_name, status,
                    generated_script, render_mode, last_error, runtime_summary, execution_output,
                    user_decision, decided_at, template_id, template_version, fallback_used,
                    fallback_reason, token_input, token_output, llm_calls, ast_retry_count, memory_used)
                 VALUES ('step-1', ?1, 1, ?2, 'Step', 'failed', ?3, ?4,
                    'KeyError: kolom tidak ada', '{\"row\":1}', '{\"ok\":true}',
                    'approved', CURRENT_TIMESTAMP, 5, 2, 1, 'fallback', 10, 20, 3, 2, 'prior')",
                rusqlite::params![step_session_id, step_type, old_script, render_mode],
            )
            .unwrap();
        let mut state = AppState::test_state(db).unwrap();
        if let Some(session_id) = active_session_id {
            state
                .session
                .set_current_session(Some(SessionInfo {
                    id: session_id.to_string(),
                    dataset_name: "dataset.csv".to_string(),
                }))
                .unwrap();
        }
        state.python_client = Arc::new(PythonSidecarClient::new(sidecar_url));
        state
    }

    fn setup_step(step_type: &str, render_mode: Option<&str>, sidecar_url: &str) -> AppState {
        setup_step_for_session(
            step_type,
            render_mode,
            "OLD = 1",
            sidecar_url,
            "session-1",
            Some("session-1"),
        )
    }

    fn snapshot(state: &AppState) -> (Option<String>, Option<String>, String) {
        let db = state.db().unwrap();
        (
            db.get_step_script("step-1").unwrap(),
            db.step_render_mode("step-1").unwrap(),
            db.get_step_status("step-1").unwrap(),
        )
    }

    fn stale_fields(
        state: &AppState,
    ) -> (
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<i64>,
        Option<i64>,
        Option<i64>,
        Option<String>,
        Option<i64>,
        Option<i64>,
        Option<i64>,
        Option<i64>,
        Option<String>,
    ) {
        let db = state.db().unwrap();
        db.conn
            .query_row(
                "SELECT last_error, runtime_summary, execution_output, user_decision, decided_at,
                        template_id, template_version, fallback_used, fallback_reason,
                        token_input, token_output, llm_calls, ast_retry_count, memory_used
                 FROM pipeline_steps WHERE id = 'step-1'",
                [],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                        row.get(5)?,
                        row.get(6)?,
                        row.get(7)?,
                        row.get(8)?,
                        row.get(9)?,
                        row.get(10)?,
                        row.get(11)?,
                        row.get(12)?,
                        row.get(13)?,
                    ))
                },
            )
            .unwrap()
    }

    fn assert_cleared(snapshot: &(
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<i64>,
        Option<i64>,
        Option<i64>,
        Option<String>,
        Option<i64>,
        Option<i64>,
        Option<i64>,
        Option<i64>,
        Option<String>,
    )) {
        assert_eq!(snapshot.0, None, "last_error cleared");
        assert_eq!(snapshot.1, None, "runtime_summary cleared");
        assert_eq!(snapshot.2, None, "execution_output cleared");
        assert_eq!(snapshot.3, None, "user_decision cleared");
        assert_eq!(snapshot.4, None, "decided_at cleared");
        assert_eq!(snapshot.5, None, "template_id cleared");
        assert_eq!(snapshot.6, None, "template_version cleared");
        assert_eq!(snapshot.7, Some(0), "fallback_used reset");
        assert_eq!(snapshot.8, None, "fallback_reason cleared");
        assert_eq!(snapshot.9, None, "token_input cleared");
        assert_eq!(snapshot.10, None, "token_output cleared");
        assert_eq!(snapshot.11, Some(0), "llm_calls reset");
        assert_eq!(snapshot.12, Some(0), "ast_retry_count reset");
        assert_eq!(snapshot.13.as_deref(), Some("prior"), "memory_used preserved");
    }

    #[tokio::test]
    async fn rejects_missing_step_without_contacting_sidecar() {
        let state = setup_step("scaling", None, UNREACHABLE_SIDECAR);
        let err = apply_chat_code_to_step_core(&state, "missing", "x = 1")
            .await
            .unwrap_err();
        assert!(err.contains("tidak ditemukan"), "unexpected: {err}");
    }

    #[tokio::test]
    async fn rejects_load_data_and_template_without_modifying_script() {
        let state = setup_step("load_data", None, UNREACHABLE_SIDECAR);
        let err = apply_chat_code_to_step_core(&state, "step-1", "x = 1")
            .await
            .unwrap_err();
        assert!(err.contains("load_data"), "unexpected: {err}");
        assert_eq!(
            snapshot(&state),
            (Some("OLD = 1".into()), None, "failed".into())
        );

        let state = setup_step("scaling", Some("template"), UNREACHABLE_SIDECAR);
        let err = apply_chat_code_to_step_core(&state, "step-1", "x = 1")
            .await
            .unwrap_err();
        assert!(err.contains("template"), "unexpected: {err}");
        assert_eq!(
            snapshot(&state),
            (
                Some("OLD = 1".into()),
                Some("template".into()),
                "failed".into()
            )
        );
    }

    #[tokio::test]
    async fn rejects_foreign_session_step_and_missing_active_session() {
        let state = setup_step_for_session(
            "scaling",
            None,
            "OLD = 1",
            UNREACHABLE_SIDECAR,
            "session-other",
            Some("session-1"),
        );
        let err = apply_chat_code_to_step_core(&state, "step-1", "x = 1")
            .await
            .unwrap_err();
        assert!(err.contains("sesi aktif"), "unexpected: {err}");
        assert_eq!(
            snapshot(&state),
            (Some("OLD = 1".into()), None, "failed".into())
        );

        let no_session = setup_step_for_session(
            "scaling",
            None,
            "OLD = 1",
            UNREACHABLE_SIDECAR,
            "session-1",
            None,
        );
        let err = apply_chat_code_to_step_core(&no_session, "step-1", "x = 1")
            .await
            .unwrap_err();
        assert!(err.contains("Tidak ada sesi aktif"), "unexpected: {err}");
        assert_eq!(
            snapshot(&no_session),
            (Some("OLD = 1".into()), None, "failed".into())
        );
    }

    #[tokio::test]
    async fn rejects_blank_inputs() {
        assert!(validate_apply_inputs("  ", "x = 1").is_err());
        assert!(validate_apply_inputs("step-1", " \n\t ").is_err());
        assert!(validate_apply_inputs("step-1", "x = 1").is_ok());
    }

    #[tokio::test]
    async fn ast_rejection_reports_reason_and_line_without_write() {
        let code = "import os\nos.remove('x')";
        let (url, worker) = fake_validate_server(
            200,
            json!({
                "valid": false,
                "reasons": [{"message": "Impor terlarang 'os' (baris 1)"}],
            }),
        );
        let state = setup_step("scaling", Some("ai"), &url);
        let err = apply_chat_code_to_step_core(&state, "step-1", code)
            .await
            .unwrap_err();
        assert!(err.contains("Validasi AST gagal"), "unexpected: {err}");
        assert!(err.contains("(baris 1)"), "unexpected: {err}");
        assert_eq!(
            snapshot(&state),
            (Some("OLD = 1".into()), Some("ai".into()), "failed".into())
        );
        let requests = worker.join().unwrap();
        assert_eq!(requests.len(), 1);
        assert_eq!(requests[0]["code"], json!(code));
    }

    #[tokio::test]
    async fn transport_failure_rejects_without_write() {
        let (url, worker) = fake_validate_server(500, json!({"detail": "boom"}));
        let state = setup_step("scaling", None, &url);
        let err = apply_chat_code_to_step_core(&state, "step-1", "x = 1")
            .await
            .unwrap_err();
        assert!(err.contains("tidak dapat dihubungi"), "unexpected: {err}");
        assert_eq!(
            snapshot(&state),
            (Some("OLD = 1".into()), None, "failed".into())
        );
        worker.join().unwrap();
    }

    #[tokio::test]
    async fn valid_script_saves_user_edit_pending_and_only_validates() {
        let code = "df['umur'] = df['umur'].fillna(df['umur'].median())\n";
        let (url, worker) = fake_validate_server(
            200,
            json!({"valid": true, "allowed_imports": ["pandas", "numpy"]}),
        );
        let state = setup_step("scaling", Some("ai"), &url);
        let outcome = apply_chat_code_to_step_core(&state, "step-1", code)
            .await
            .expect("valid code applies");
        assert_eq!(
            outcome,
            ApplyChatCodeOutcome {
                step_id: "step-1".into(),
                script: code.into(),
            }
        );
        assert_eq!(
            snapshot(&state),
            (Some(code.into()), Some("user_edit".into()), "pending".into())
        );
        {
            let db = state.db().unwrap();
            let (template_id, llm_calls, script): (Option<i64>, i64, Option<String>) = db
                .conn
                .query_row(
                    "SELECT template_id, llm_calls, generated_script FROM pipeline_steps WHERE id = 'step-1'",
                    [],
                    |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
                )
                .unwrap();
            assert_eq!(template_id, None);
            assert_eq!(llm_calls, 0);
            assert_eq!(script.as_deref(), Some(code));
        }
        assert_cleared(&stale_fields(&state));
        let requests = worker.join().unwrap();
        assert_eq!(requests.len(), 1, "only /validate is called, never execute");
        assert!(state.workspace_operation().is_ok(), "workspace lock released");
    }

    #[tokio::test]
    async fn identical_script_still_becomes_user_edit_pending_and_clears_stale_state() {
        let code = "df['umur'] = df['umur'].fillna(0)\n";
        let (url, worker) = fake_validate_server(200, json!({"valid": true}));
        let state = setup_step_for_session(
            "scaling",
            Some("ai"),
            code,
            &url,
            "session-1",
            Some("session-1"),
        );

        let outcome = apply_chat_code_to_step_core(&state, "step-1", code)
            .await
            .expect("identical script still applies");
        assert_eq!(outcome.script, code);
        assert_eq!(
            snapshot(&state),
            (
                Some(code.into()),
                Some("user_edit".into()),
                "pending".into()
            )
        );
        assert_cleared(&stale_fields(&state));
        let requests = worker.join().unwrap();
        assert_eq!(requests.len(), 1);
    }
}
