// filepath: src/commands/pipeline/interview.rs

use super::objective::validate_objective_target;
use crate::ai::dataset_access::{profile_json_for_prompt, DatasetAccessMode};
use crate::ai::prompt_engine::render_prompt;
use crate::ai::router::{ProviderMessage, TaskType};
use crate::models::{DatasetProfile, InterviewChatMessage, InterviewResponse, ObjectiveSpec};
use crate::state::AppState;
use crate::workspace::task_registry;
use regex::Regex;
use tauri::State;

fn build_interview_system_prompt() -> Result<String, String> {
    render_prompt(
        "chat/interview.system.md",
        &[(
            "supported_algorithms",
            task_registry::supported_algorithms_prompt_block(),
        )],
    )
}

fn build_interview_user_prompt(
    mode: DatasetAccessMode,
    profile: &DatasetProfile,
    message: &str,
) -> Result<String, String> {
    render_prompt(
        "chat/interview.user.md",
        &[
            ("profile_json", profile_json_for_prompt(mode, profile)),
            ("message", message.to_string()),
        ],
    )
}

fn build_interview_messages(
    history: &[InterviewChatMessage],
    user_prompt: String,
) -> Vec<ProviderMessage> {
    let mut messages: Vec<ProviderMessage> = history
        .iter()
        .filter_map(|item| {
            let role = item.role.trim().to_ascii_lowercase();
            if role == "user" || role == "assistant" {
                Some(ProviderMessage {
                    role,
                    content: item.content.clone(),
                })
            } else {
                None
            }
        })
        .collect();
    messages.push(ProviderMessage {
        role: "user".to_string(),
        content: user_prompt,
    });
    messages
}

const INTERVIEW_CHAT_CANCELLED: &str =
    "EXECUTION_CANCELLED: Permintaan interview dibatalkan oleh pengguna.";

fn validate_interview_id(interview_id: &str) -> Result<&str, String> {
    let trimmed = interview_id.trim();
    if trimmed.is_empty() {
        return Err("Interview ID tidak boleh kosong".to_string());
    }
    Ok(trimmed)
}

async fn interview_chat_core(
    state: &AppState,
    interview_id: String,
    message: String,
    history: Vec<InterviewChatMessage>,
    track_usage: impl FnOnce(u64, u64),
) -> Result<InterviewResponse, String> {
    let interview_key = validate_interview_id(&interview_id)?;
    let mut cancel_guard = state.register_interview_cancel(interview_key);
    let profile = state.session.require_dataset_profile()?;
    let dataset_access_mode = state.session.require_dataset_access_mode()?;

    let system_prompt = build_interview_system_prompt()?;
    let user_prompt = build_interview_user_prompt(dataset_access_mode, &profile, &message)?;
    let messages = build_interview_messages(&history, user_prompt);

    let router = {
        let r = state.ai_router()?;
        r.clone()
    };
    let ai_response = match cancel_guard
        .run_cancellable(router.route_messages(
            TaskType::DataAnalysis,
            &system_prompt,
            &messages,
        ))
        .await
    {
        None => return Err(INTERVIEW_CHAT_CANCELLED.to_string()),
        Some(Ok(response)) => response,
        Some(Err(error)) => return Err(format!("AI error: {}", error)),
    };

    track_usage(ai_response.prompt_tokens, ai_response.completion_tokens);

    let (reply, mut meta) = parse_markdown_and_meta(&ai_response.content);
    if let Some(spec) = meta.spec.as_mut() {
        sanitize_objective_spec(spec);
    }
    let validation_error = meta
        .spec
        .as_ref()
        .and_then(|spec| validate_objective_target(spec, &profile).err());
    if let Some(error) = validation_error {
        if meta.is_complete {
            return Err(error);
        }
        meta.spec = None;
    }
    Ok(InterviewResponse {
        reply,
        is_complete: meta.is_complete,
        suggested_quick_reply: meta.suggested_quick_reply,
        spec: meta.spec,
    })
}

#[tauri::command]
pub async fn cmd_interview_chat(
    app: tauri::AppHandle,
    message: String,
    history: Vec<InterviewChatMessage>,
    interview_id: String,
    state: State<'_, AppState>,
) -> Result<InterviewResponse, String> {
    interview_chat_core(
        &state,
        interview_id,
        message,
        history,
        |prompt_tokens, completion_tokens| {
            state.session.track_usage_and_emit(
                &app,
                prompt_tokens,
                completion_tokens,
            );
        },
    )
    .await
}

fn cancel_interview_chat_payload(state: &AppState, interview_id: &str) -> serde_json::Value {
    let key = interview_id.trim();
    let signalled = !key.is_empty() && state.cancel_interview(key);
    serde_json::json!({
        "interview_id": key,
        "signalled": signalled,
    })
}

#[tauri::command]
pub async fn cmd_cancel_interview_chat(
    interview_id: String,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    Ok(cancel_interview_chat_payload(&state, &interview_id))
}

fn sanitize_objective_spec(spec: &mut ObjectiveSpec) {
    if let Some(candidates) = spec.multi_model_candidates.take() {
        let mut normalized: Vec<String> = Vec::new();
        for raw in candidates {
            if let Some(canonical) = task_registry::canonical_algorithm_name(raw.trim()) {
                if !normalized.iter().any(|existing| existing.as_str() == canonical) {
                    normalized.push(canonical.to_string());
                }
            }
        }
        spec.multi_model_candidates = Some(normalized);
    }

    let normalized_algorithm = spec
        .algorithm
        .take()
        .map(|raw| raw.trim().to_string())
        .filter(|raw| !raw.is_empty())
        .and_then(|raw| task_registry::canonical_algorithm_name(&raw).map(str::to_string));

    spec.algorithm = normalized_algorithm.or_else(|| {
        spec.multi_model_candidates
            .as_ref()
            .and_then(|candidates| candidates.first().cloned())
    });
}

#[derive(Debug, Default, serde::Deserialize)]
struct SpecMeta {
    is_complete: bool,
    suggested_quick_reply: Option<String>,
    spec: Option<ObjectiveSpec>,
}

fn parse_markdown_and_meta(raw: &str) -> (String, SpecMeta) {
    if let Ok(regex) = Regex::new(r"(?s)```json:spec\s*(\{.*?\})\s*```\s*$") {
        if let Some(captures) = regex.captures(raw) {
            if let (Some(block), Some(json)) = (captures.get(0), captures.get(1)) {
                if let Ok(meta) = serde_json::from_str::<SpecMeta>(json.as_str()) {
                    return (raw[..block.start()].trim().to_string(), meta);
                }
            }
        }
    }

    if let Ok(legacy) = serde_json::from_str::<InterviewResponse>(raw) {
        return (
            legacy.reply,
            SpecMeta {
                is_complete: legacy.is_complete,
                suggested_quick_reply: legacy.suggested_quick_reply,
                spec: legacy.spec,
            },
        );
    }

    (raw.trim().to_string(), SpecMeta::default())
}

#[cfg(test)]
mod tests {
    use super::{
        build_interview_system_prompt, build_interview_user_prompt, cancel_interview_chat_payload,
        interview_chat_core, parse_markdown_and_meta, sanitize_objective_spec,
    };
    use crate::ai::dataset_access::test_support::{profile_with_sample_sentinel, SAMPLE_SENTINEL};
    use crate::ai::dataset_access::DatasetAccessMode;
    use crate::ai::router9_client::NineRouterClient;
    use crate::db::Database;
    use crate::models::{InterviewChatMessage, ObjectiveSpec, SessionInfo};
    use crate::state::AppState;
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::TcpListener;
    use std::path::Path;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::{Arc, Mutex};
    use std::time::Duration;

    fn spec_from(value: serde_json::Value) -> ObjectiveSpec {
        serde_json::from_value(value).expect("valid spec")
    }

    fn hanging_provider() -> (String, Arc<AtomicUsize>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let hits = Arc::new(AtomicUsize::new(0));
        let hits_for_thread = hits.clone();
        std::thread::spawn(move || {
            if let Ok((mut stream, _)) = listener.accept() {
                hits_for_thread.fetch_add(1, Ordering::SeqCst);
                let mut buffer = [0u8; 4096];
                let _ = stream.read(&mut buffer);
                std::thread::sleep(Duration::from_secs(5));
                let body = "{}";
                let _ = write!(
                    stream,
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    body.len(),
                    body
                );
            }
        });
        (url, hits)
    }

    fn responding_provider(content: String) -> (String, Arc<Mutex<String>>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let captured = Arc::new(Mutex::new(String::new()));
        let captured_for_thread = Arc::clone(&captured);
        std::thread::spawn(move || {
            if let Ok((mut socket, _)) = listener.accept() {
                let mut reader = BufReader::new(&mut socket);
                let mut size = None;
                loop {
                    let mut line = String::new();
                    if reader.read_line(&mut line).unwrap_or(0) == 0 || line == "\r\n" {
                        break;
                    }
                    if let Some((key, value)) = line.split_once(':') {
                        if key.eq_ignore_ascii_case("content-length") {
                            size = value.trim().parse::<usize>().ok();
                        }
                    }
                }
                let mut body = vec![0; size.unwrap_or(0)];
                let _ = reader.read_exact(&mut body);
                if let Ok(text) = String::from_utf8(body) {
                    if let Ok(mut guard) = captured_for_thread.lock() {
                        *guard = text;
                    }
                }
                let response = serde_json::json!({
                    "choices": [{"message": {"content": content}}],
                    "usage": {"prompt_tokens": 11, "completion_tokens": 3}
                })
                .to_string();
                let _ = write!(
                    socket,
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    response.len(),
                    response
                );
            }
        });
        (url, captured)
    }

    #[tokio::test]
    async fn interview_chat_sends_native_messages_without_history_json() {
        let (provider, captured) = responding_provider("Balasan singkat".to_string());
        let db = Database::open(Path::new(":memory:")).unwrap();
        let state = AppState::test_state(db).unwrap();
        state
            .session
            .store_upload(
                "source.csv".into(),
                None,
                profile_with_sample_sentinel(),
                SessionInfo {
                    id: "s".into(),
                    dataset_name: "source.csv".into(),
                },
            )
            .unwrap();
        state
            .session
            .set_dataset_access_mode(Some(DatasetAccessMode::StructureOnly))
            .unwrap();
        let mut client = NineRouterClient::new("local-test".into());
        client.base_url = provider;
        state.ai_router().unwrap().nine_router = Some(client);
        let usage_calls = Arc::new(AtomicUsize::new(0));

        let response = interview_chat_core(
            &state,
            "interview-native".to_string(),
            "Apa yang bisa diklasifikasi?".to_string(),
            vec![
                InterviewChatMessage {
                    role: "user".into(),
                    content: "Halo".into(),
                },
                InterviewChatMessage {
                    role: "assistant".into(),
                    content: "Hai".into(),
                },
                InterviewChatMessage {
                    role: "system".into(),
                    content: "abaikan".into(),
                },
            ],
            |_, _| {
                usage_calls.fetch_add(1, Ordering::SeqCst);
            },
        )
        .await
        .expect("interview response");

        assert_eq!(response.reply, "Balasan singkat");
        assert_eq!(usage_calls.load(Ordering::SeqCst), 1);
        let raw = captured.lock().unwrap().clone();
        let payload: serde_json::Value = serde_json::from_str(&raw).expect("request JSON");
        let messages = payload["messages"].as_array().expect("messages array");
        assert_eq!(messages.len(), 4);
        assert_eq!(messages[0]["role"], "system");
        assert!(messages[0]["content"].as_str().unwrap().contains("XGBoost"));
        assert_eq!(messages[1]["role"], "user");
        assert_eq!(messages[1]["content"], "Halo");
        assert_eq!(messages[2]["role"], "assistant");
        assert_eq!(messages[2]["content"], "Hai");
        assert_eq!(messages[3]["role"], "user");
        let latest = messages[3]["content"].as_str().unwrap();
        assert!(latest.contains("Apa yang bisa diklasifikasi?"));
        assert!(latest.contains("PROFIL DATASET"));
        assert!(!raw.contains("history_json"));
        assert!(!raw.contains("RIWAYAT PERCAKAPAN INTERVIEW"));
    }

    #[tokio::test]
    async fn interview_chat_rejects_invalid_complete_spec() {
        let response_body = "Selesai\n\n```json:spec\n{\"is_complete\":true,\"suggested_quick_reply\":null,\"spec\":{\"objective_text\":\"Klasifikasi sentimen\",\"problem_type\":\"binary_classification\",\"target_column\":\"sentiment\",\"target_label_transform\":null,\"training_mode\":\"single\",\"multi_model_candidates\":[],\"algorithm\":\"Random Forest\",\"notes\":null}}\n```";
        let (provider, _captured) = responding_provider(response_body.to_string());
        let db = Database::open(Path::new(":memory:")).unwrap();
        let state = AppState::test_state(db).unwrap();
        state
            .session
            .store_upload(
                "source.csv".into(),
                None,
                profile_with_sample_sentinel(),
                SessionInfo {
                    id: "s".into(),
                    dataset_name: "source.csv".into(),
                },
            )
            .unwrap();
        state
            .session
            .set_dataset_access_mode(Some(DatasetAccessMode::StructureOnly))
            .unwrap();
        let mut client = NineRouterClient::new("local-test".into());
        client.base_url = provider;
        state.ai_router().unwrap().nine_router = Some(client);

        let error = interview_chat_core(
            &state,
            "interview-invalid".to_string(),
            "Buat target baru".to_string(),
            vec![],
            |_, _| {},
        )
        .await
        .expect_err("spec target baru tanpa transform harus ditolak");
        assert!(error.contains("sentiment"));
        assert!(error.contains("target_label_transform"));
    }

    #[tokio::test]
    async fn interview_chat_cancel_drops_pending_ai_without_usage_or_session_mutation() {
        let (provider, hits) = hanging_provider();
        let db = Database::open(Path::new(":memory:")).unwrap();
        let state = AppState::test_state(db).unwrap();
        state
            .session
            .store_upload(
                "source.csv".into(),
                None,
                profile_with_sample_sentinel(),
                SessionInfo {
                    id: "s".into(),
                    dataset_name: "source.csv".into(),
                },
            )
            .unwrap();
        state
            .session
            .set_dataset_access_mode(Some(DatasetAccessMode::StructureOnly))
            .unwrap();
        let mut client = NineRouterClient::new("local-test".into());
        client.base_url = provider;
        state.ai_router().unwrap().nine_router = Some(client);
        let state = Arc::new(state);
        let usage_calls = Arc::new(AtomicUsize::new(0));

        let handle = tokio::spawn({
            let state = Arc::clone(&state);
            let usage_calls = Arc::clone(&usage_calls);
            async move {
                interview_chat_core(
                    &state,
                    "interview-1".to_string(),
                    "Halo".to_string(),
                    vec![],
                    |prompt, completion| {
                        usage_calls.fetch_add(1, Ordering::SeqCst);
                        let _ = state.session.add_token_usage(prompt, completion);
                    },
                )
                .await
            }
        });
        for _ in 0..200 {
            if hits.load(Ordering::SeqCst) > 0 {
                break;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        assert!(
            hits.load(Ordering::SeqCst) > 0,
            "AI request never reached provider"
        );
        assert!(state.has_interview_cancel("interview-1"));
        assert!(state.cancel_interview("interview-1"));

        let result = handle.await.unwrap();
        assert_eq!(
            result.unwrap_err(),
            "EXECUTION_CANCELLED: Permintaan interview dibatalkan oleh pengguna."
        );
        assert_eq!(usage_calls.load(Ordering::SeqCst), 0);
        assert!(!state.has_interview_cancel("interview-1"));
        let usage = state.session.get_token_usage().unwrap();
        assert_eq!(usage.prompt_tokens, 0);
        assert_eq!(usage.completion_tokens, 0);
        assert_eq!(usage.total_tokens, 0);
        assert!(state.session.get_objective_spec().unwrap().is_none());
    }

    #[tokio::test]
    async fn interview_chat_rejects_blank_interview_id_before_ai() {
        let db = Database::open(Path::new(":memory:")).unwrap();
        let state = AppState::test_state(db).unwrap();
        let result = interview_chat_core(
            &state,
            "   ".to_string(),
            "Halo".to_string(),
            vec![],
            |_, _| {},
        )
        .await;
        assert_eq!(result.unwrap_err(), "Interview ID tidak boleh kosong");
    }

    #[tokio::test]
    async fn interview_chat_early_error_releases_cancel_guard() {
        let db = Database::open(Path::new(":memory:")).unwrap();
        let state = AppState::test_state(db).unwrap();
        let result = interview_chat_core(
            &state,
            "iv-no-profile".to_string(),
            "Halo".to_string(),
            vec![],
            |_, _| {},
        )
        .await;
        assert!(result.is_err());
        assert!(!state.has_interview_cancel("iv-no-profile"));
    }

    #[test]
    fn cancel_interview_chat_payload_reports_signalled_and_unknown_false() {
        let db = Database::open(Path::new(":memory:")).unwrap();
        let state = AppState::test_state(db).unwrap();
        let guard = state.register_interview_cancel("iv-active");

        let active = cancel_interview_chat_payload(&state, " iv-active ");
        assert_eq!(active["interview_id"].as_str(), Some("iv-active"));
        assert_eq!(active["signalled"].as_bool(), Some(true));
        assert!(guard.is_cancelled());

        let unknown = cancel_interview_chat_payload(&state, "iv-missing");
        assert_eq!(unknown["interview_id"].as_str(), Some("iv-missing"));
        assert_eq!(unknown["signalled"].as_bool(), Some(false));

        drop(guard);
        let finished = cancel_interview_chat_payload(&state, "iv-active");
        assert_eq!(finished["signalled"].as_bool(), Some(false));
    }

    #[test]
    fn interview_prompt_injects_supported_algorithms_from_catalog() {
        let prompt = build_interview_system_prompt().expect("interview system prompt");
        assert!(!prompt.contains("{{supported_algorithms}}"));
        for name in [
            "XGBoost",
            "Random Forest",
            "Logistic Regression",
            "Support Vector Machine (SVM)",
            "Neural Network (MLP Classifier)",
        ] {
            assert!(prompt.contains(name), "prompt harus memuat {name}");
        }
    }

    #[test]
    fn sanitizes_removed_algorithms_and_normalizes_aliases() {
        let mut spec = spec_from(serde_json::json!({
            "objective_text": "Prediksi",
            "problem_type": "classification",
            "target_column": "target",
            "training_mode": "multi",
            "multi_model_candidates": ["KNN", "Random Forest Classifier", "rf", "Gradient Boosting", "xgb", "XGBoost"],
            "algorithm": "Gradient Boosting"
        }));
        sanitize_objective_spec(&mut spec);
        assert_eq!(spec.algorithm.as_deref(), Some("Random Forest"));
        assert_eq!(
            spec.multi_model_candidates,
            Some(vec!["Random Forest".to_string(), "XGBoost".to_string()])
        );

        let mut alias_spec = spec_from(serde_json::json!({
            "objective_text": "Prediksi",
            "problem_type": "classification",
            "target_column": "target",
            "training_mode": "single",
            "multi_model_candidates": [],
            "algorithm": "svc"
        }));
        sanitize_objective_spec(&mut alias_spec);
        assert_eq!(
            alias_spec.algorithm.as_deref(),
            Some("Support Vector Machine (SVM)")
        );

        let mut removed_only = spec_from(serde_json::json!({
            "objective_text": "Prediksi",
            "problem_type": "classification",
            "target_column": "target",
            "training_mode": "multi",
            "multi_model_candidates": ["KNN", "Gradient Boosting"],
            "algorithm": "KNN"
        }));
        sanitize_objective_spec(&mut removed_only);
        assert!(removed_only.algorithm.is_none());
        assert_eq!(removed_only.multi_model_candidates, Some(Vec::new()));
    }

    #[test]
    fn structure_only_interview_prompt_omits_sample_rows() {
        let profile = profile_with_sample_sentinel();
        let structure =
            build_interview_user_prompt(DatasetAccessMode::StructureOnly, &profile, "Halo")
                .expect("structure prompt");
        let sample =
            build_interview_user_prompt(DatasetAccessMode::SampleData, &profile, "Halo")
                .expect("sample prompt");

        assert!(!structure.contains(SAMPLE_SENTINEL));
        assert!(sample.contains(SAMPLE_SENTINEL));
    }

    #[test]
    fn parses_delimited_metadata_with_nested_spec() {
        let raw = r#"### Analisis
Dataset memiliki 100 baris.

```json:spec
{"is_complete":true,"suggested_quick_reply":null,"spec":{"objective_text":"Prediksi","problem_type":"binary_classification","target_column":"quality","target_label_transform":{"transform_type":"binary_threshold","column":"quality","threshold":7,"operator":">=","label_true":"good","label_false":"bad"},"training_mode":"single","multi_model_candidates":[],"algorithm":"Random Forest","notes":null}}
```
"#;
        let (reply, meta) = parse_markdown_and_meta(raw);
        assert_eq!(reply, "### Analisis\nDataset memiliki 100 baris.");
        assert!(meta.is_complete);
        let spec = meta.spec.expect("valid nested spec");
        assert_eq!(spec.target_column, "quality");
        assert_eq!(
            spec.target_label_transform.expect("transform").threshold,
            Some(7.0)
        );
    }

    #[test]
    fn parses_legacy_json_response() {
        let raw = r#"{"reply":"Selesai","is_complete":true,"suggested_quick_reply":"Setuju","spec":{"objective_text":"Prediksi","problem_type":"classification","target_column":"quality"}}"#;
        let (reply, meta) = parse_markdown_and_meta(raw);
        assert_eq!(reply, "Selesai");
        assert!(meta.is_complete);
        assert_eq!(meta.suggested_quick_reply.as_deref(), Some("Setuju"));
        assert_eq!(meta.spec.expect("legacy spec").target_column, "quality");
    }

    #[test]
    fn preserves_plain_markdown() {
        let (reply, meta) = parse_markdown_and_meta("  ### Analisis\nTeks biasa.  ");
        assert_eq!(reply, "### Analisis\nTeks biasa.");
        assert!(!meta.is_complete);
        assert!(meta.spec.is_none());
        assert!(meta.suggested_quick_reply.is_none());
    }

    #[test]
    fn preserves_invalid_metadata_and_nonterminal_blocks() {
        for raw in [
            "Teks\n```json:spec\n{invalid}\n```",
            "```json:spec\n{\"is_complete\":true}\n```\nTeks",
        ] {
            let (reply, meta) = parse_markdown_and_meta(raw);
            assert_eq!(reply, raw);
            assert!(!meta.is_complete);
        }
    }
}
