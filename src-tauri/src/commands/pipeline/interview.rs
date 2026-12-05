// filepath: src/commands/pipeline/interview.rs

use crate::ai::dataset_access::{profile_json_for_prompt, DatasetAccessMode};
use crate::ai::prompt_engine::{render_prompt, render_step_prompt};
use crate::ai::router::TaskType;
use crate::models::{DatasetProfile, InterviewChatMessage, InterviewResponse, ObjectiveSpec};
use crate::state::AppState;
use regex::Regex;
use tauri::State;

fn build_interview_user_prompt(
    mode: DatasetAccessMode,
    profile: &DatasetProfile,
    history_json: &str,
    message: &str,
) -> Result<String, String> {
    render_prompt(
        "chat/interview.user.md",
        &[
            ("profile_json", profile_json_for_prompt(mode, profile)),
            ("history_json", history_json.to_string()),
            ("message", message.to_string()),
        ],
    )
}

#[tauri::command]
pub async fn cmd_interview_chat(
    app: tauri::AppHandle,
    message: String,
    history: Vec<InterviewChatMessage>,
    state: State<'_, AppState>,
) -> Result<InterviewResponse, String> {
    let profile = state.session.require_dataset_profile()?;
    let dataset_access_mode = state.session.require_dataset_access_mode()?;
    let history_json = serde_json::to_string_pretty(&history).unwrap_or_default();

    let system_prompt = render_step_prompt("chat/interview.system.md", "engineering", &[])?;
    let user_prompt = build_interview_user_prompt(
        dataset_access_mode,
        &profile,
        &history_json,
        &message,
    )?;

    let router = {
        let r = state.ai_router()?;
        r.clone()
    };

    let ai_response = router
        .route(TaskType::DataAnalysis, &user_prompt, &system_prompt)
        .await
        .map_err(|e| format!("AI error: {}", e))?;

    state.session.track_usage_and_emit(
        &app,
        ai_response.prompt_tokens,
        ai_response.completion_tokens,
    );

    let (reply, meta) = parse_markdown_and_meta(&ai_response.content);
    Ok(InterviewResponse {
        reply,
        is_complete: meta.is_complete,
        suggested_quick_reply: meta.suggested_quick_reply,
        spec: meta.spec,
    })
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
    use super::{build_interview_user_prompt, parse_markdown_and_meta};
    use crate::ai::dataset_access::test_support::{profile_with_sample_sentinel, SAMPLE_SENTINEL};
    use crate::ai::dataset_access::DatasetAccessMode;

    #[test]
    fn structure_only_interview_prompt_omits_sample_rows() {
        let profile = profile_with_sample_sentinel();
        let structure =
            build_interview_user_prompt(DatasetAccessMode::StructureOnly, &profile, "[]", "Halo")
                .expect("structure prompt");
        let sample =
            build_interview_user_prompt(DatasetAccessMode::SampleData, &profile, "[]", "Halo")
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
