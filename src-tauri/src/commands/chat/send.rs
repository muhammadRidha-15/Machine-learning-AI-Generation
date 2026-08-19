// filepath: src/commands/chat/send.rs

use tauri::State;
use crate::state::AppState;
use crate::models::{ChatResult, StepContext};
use crate::ai::prompts::render_prompt;
use crate::ai::router::TaskType;
use crate::utils::json::extract_json;
use crate::utils::lock::LockExt;

#[tauri::command]
pub async fn cmd_send_chat(
    app: tauri::AppHandle,
    message: String,
    steps_context: Vec<StepContext>,
    target_columns: Vec<String>,
    goal_mode: String,
    state: State<'_, AppState>,
) -> Result<ChatResult, String> {
    if message.trim().is_empty() {
        return Err("Pesan tidak boleh kosong".to_string());
    }

    let dataset_info = {
        let profile_guard = state.dataset_profile.lock_safe()?;
        if let Some(ref prof) = *profile_guard {
            format!(
                "Dataset aktif: {} baris, {} kolom. Kolom: {:?}. Tipe masalah: {:?}.",
                prof.shape.first().unwrap_or(&0),
                prof.shape.get(1).unwrap_or(&0),
                prof.columns,
                prof.problem_type
            )
        } else {
            "Belum ada dataset yang diupload.".to_string()
        }
    };

    let steps_str = steps_context.iter().enumerate().map(|(i, s)| {
        let decision = s.user_decision.as_deref().unwrap_or("-");
        let technique = s.technique.as_deref().unwrap_or("default");
        let script_snippet = match &s.generated_script {
            Some(sc) if !sc.trim().is_empty() => {
                let first_line = sc.lines().find(|l| !l.trim().is_empty()).unwrap_or("");
                format!(" | script: `{}`", first_line)
            }
            _ => String::new(),
        };
        format!("  {}. [{}] {} ({}) — teknik: {}, keputusan: {}{}",
            i+1, s.status, s.step_name, s.step_type, technique, decision, script_snippet)
    }).collect::<Vec<_>>().join("\n");

    let target_cols_str = target_columns.join(", ");

    let system_prompt = render_prompt(
        "chat/send-chat.system.md",
        &[
            ("dataset_info", dataset_info),
            ("target_columns", target_cols_str),
            ("goal_mode", goal_mode),
            ("steps_context", steps_str),
        ],
    )?;
    let user_prompt = render_prompt(
        "chat/send-chat.user.md",
        &[("message", message)],
    )?;

    let router = state.ai_router.lock_safe()?.clone();

    let response = router
        .route(TaskType::ChatQA, &user_prompt, &system_prompt)
        .await
        .map_err(|e| format!("AI routing error: {}", e))?;

    state.track_usage_and_emit(&app, response.prompt_tokens, response.completion_tokens);

    let chat_result: ChatResult = extract_json(&response.content)?;

    Ok(chat_result)
}
