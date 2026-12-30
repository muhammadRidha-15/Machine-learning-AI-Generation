// filepath: src/commands/chat/context.rs
//! Pure prompt-context assembly, token budgeting, and priority truncation for chat.

use serde::{Deserialize, Serialize};
use crate::models::{DatasetProfile, StepContext};
use crate::ai::prompt_engine::render_prompt;

pub const MAX_TOKENS: usize = 12_000;
pub const MAX_CHARS: usize = 48_000;
pub const MAX_TURNS: usize = 5;
/// Batas maksimum konteks `last_error` step untuk auto-repair chat (UTF-8 bytes).
pub const MAX_STEP_ERROR_BYTES: usize = 2048;
const STEP_ERROR_TRUNCATED_MARKER: &str = "… [truncated]";

/// Batasi `last_error` step ke <= 2048 byte tanpa memotong karakter UTF-8.
pub fn cap_step_error_context(error: &str) -> Option<String> {
    let trimmed = error.trim();
    if trimmed.is_empty() {
        return None;
    }
    if trimmed.len() <= MAX_STEP_ERROR_BYTES {
        return Some(trimmed.to_string());
    }
    let budget = MAX_STEP_ERROR_BYTES.saturating_sub(STEP_ERROR_TRUNCATED_MARKER.len());
    let mut end = budget.min(trimmed.len());
    while end > 0 && !trimmed.is_char_boundary(end) {
        end -= 1;
    }
    Some(format!("{}{}", &trimmed[..end], STEP_ERROR_TRUNCATED_MARKER))
}

pub fn format_step_error_context(error: Option<&str>) -> String {
    match error {
        Some(text) if !text.trim().is_empty() => format!(
            "\nSTEP ERROR CONTEXT (auto-repair, last_error ≤ 2 KB):\n```\n{}\n```\n",
            text.trim()
        ),
        _ => String::new(),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ChatHistoryTurn {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PairedTurn {
    pub user: String,
    pub assistant: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AssembledChatContext {
    pub system_prompt: String,
    pub user_prompt: String,
    pub total_chars: usize,
    pub estimated_tokens: usize,
}

#[derive(Debug, Clone)]
pub struct ContextAssemblyInput<'a> {
    pub message: &'a str,
    pub steps_context: &'a [StepContext],
    pub target_columns: &'a [String],
    pub goal_mode: &'a str,
    pub recent_history: Option<&'a [ChatHistoryTurn]>,
    pub dataset_profile: Option<&'a DatasetProfile>,
    pub model_eval_info: Option<&'a str>,
    pub memory_items: &'a [(String, String)],
    pub step_error_info: Option<&'a str>,
}

/// Token estimation formula: total_chars / 4
pub fn estimate_tokens(total_chars: usize) -> usize {
    total_chars / 4
}

/// Pair consecutive user and assistant messages into complete conversation turns.
pub fn pair_history_turns(history: &[ChatHistoryTurn]) -> Vec<PairedTurn> {
    let mut pairs = Vec::new();
    let mut i = 0;
    while i < history.len() {
        if history[i].role.eq_ignore_ascii_case("user") {
            if i + 1 < history.len() && !history[i + 1].role.eq_ignore_ascii_case("user") {
                pairs.push(PairedTurn {
                    user: history[i].content.clone(),
                    assistant: history[i + 1].content.clone(),
                });
                i += 2;
                continue;
            }
        }
        i += 1;
    }
    pairs
}

/// Retain up to `max_turns` newest complete turns when available.
pub fn select_recent_paired_turns(history: &[ChatHistoryTurn], max_turns: usize) -> Vec<PairedTurn> {
    let all_pairs = pair_history_turns(history);
    if all_pairs.len() > max_turns {
        all_pairs[all_pairs.len() - max_turns..].to_vec()
    } else {
        all_pairs
    }
}

/// Format paired conversation history turns into prompt text.
pub fn format_chat_history(turns: &[PairedTurn]) -> String {
    if turns.is_empty() {
        "Belum ada riwayat percakapan sebelumnya dalam sesi ini.".to_string()
    } else {
        turns
            .iter()
            .map(|t| format!("User: {}\n\nAI Assistant: {}", t.user.trim(), t.assistant.trim()))
            .collect::<Vec<_>>()
            .join("\n\n")
    }
}

/// Format steps context, with optional script snippets.
pub fn format_steps_context(steps: &[StepContext], include_scripts: bool) -> String {
    steps
        .iter()
        .enumerate()
        .map(|(i, s)| {
            let decision = s.user_decision.as_deref().unwrap_or("-");
            let technique = s.technique.as_deref().unwrap_or("default");
            let script_snippet = if include_scripts {
                match &s.generated_script {
                    Some(sc) if !sc.trim().is_empty() => {
                        format!("\n      Existing Script:\n```python\n{}\n```", sc)
                    }
                    _ => String::from(" (no script generated yet)"),
                }
            } else {
                String::from(" (no script generated yet)")
            };
            format!(
                "  {}. [step_id: \"{}\"] [{}] {} ({}) — teknik: {}, keputusan: {}{}",
                i + 1,
                s.step_id,
                s.status,
                s.step_name,
                s.step_type,
                technique,
                decision,
                script_snippet
            )
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// Format dataset profile information, with optional column names.
pub fn format_dataset_info(profile: Option<&DatasetProfile>, include_columns: bool) -> String {
    if let Some(prof) = profile {
        let cols_repr = if include_columns {
            format!("{:?}", prof.columns)
        } else {
            "[truncated]".to_string()
        };
        format!(
            "Dataset aktif: {} baris, {} kolom. Kolom: {}. Tipe masalah: {:?}.",
            prof.shape.first().unwrap_or(&0),
            prof.shape.get(1).unwrap_or(&0),
            cols_repr,
            prof.problem_type
        )
    } else {
        "Belum ada dataset yang diupload.".to_string()
    }
}

/// Format memory items into prompt section.
pub fn format_chat_memory_context(memory_items: &[(String, String)], include_memory: bool) -> String {
    if !include_memory || memory_items.is_empty() {
        String::new()
    } else {
        let mut ctx_str = String::from("\nUser Memory & Preferences (Mem0-like):\n");
        for (key, value) in memory_items {
            ctx_str.push_str(&format!("- {}: {}\n", key, value));
        }
        ctx_str
    }
}

fn render_prompts(
    dataset_info: &str,
    target_cols_str: &str,
    goal_mode: &str,
    steps_str: &str,
    model_eval_info: &str,
    memory_str: &str,
    history_str: &str,
    step_error_str: &str,
    user_message: &str,
) -> Result<(String, String), String> {
    let system_prompt = render_prompt(
        "chat/send-chat.system.md",
        &[
            ("dataset_info", dataset_info.to_string()),
            ("target_columns", target_cols_str.to_string()),
            ("goal_mode", goal_mode.to_string()),
            ("steps_context", steps_str.to_string()),
            ("model_evaluation_info", model_eval_info.to_string()),
            ("chat_memory_context", memory_str.to_string()),
            ("chat_history", history_str.to_string()),
            ("step_error_context", step_error_str.to_string()),
        ],
    )?;
    let user_prompt = render_prompt(
        "chat/send-chat.user.md",
        &[("message", user_message.to_string())],
    )?;
    Ok((system_prompt, user_prompt))
}

fn prompt_stats(system_prompt: &str, user_prompt: &str) -> (usize, usize) {
    let chars = system_prompt.chars().count() + user_prompt.chars().count();
    let tokens = estimate_tokens(chars);
    (chars, tokens)
}

/// Pure context assembly and truncation helper with budgeting.
/// - Retains newest five turns when available
/// - Truncates scripts, columns, and memory in order, recalculating tokens after each pass
///   and stopping early once <= 12,000 tokens
/// - Fallback allocates up to 48,000 characters retaining fields in strict order of:
///   1. history (up to 48,000 chars)
///   2. steps
///   3. dataset profile
///   4. memory
///   removing complete units without slicing serialized data.
/// - Includes rendered static prompt and user message in every estimate; returns error
///   if final prompt exceeds budget.
pub fn assemble_chat_context(input: &ContextAssemblyInput<'_>) -> Result<AssembledChatContext, String> {
    let target_cols_str = input.target_columns.join(", ");
    let model_eval_info = input.model_eval_info.unwrap_or("Belum ada model yang dilatih.");

    let paired_turns = match input.recent_history {
        Some(h) if !h.is_empty() => select_recent_paired_turns(h, MAX_TURNS),
        _ => Vec::new(),
    };

    let history_str = format_chat_history(&paired_turns);

    let mut include_scripts = true;
    let mut include_columns = true;
    let mut include_memory = true;

    let steps_str = format_steps_context(input.steps_context, include_scripts);
    let dataset_info = format_dataset_info(input.dataset_profile, include_columns);
    let memory_str = format_chat_memory_context(input.memory_items, include_memory);
    let capped_step_error = input.step_error_info.and_then(cap_step_error_context);
    let step_error_str = format_step_error_context(capped_step_error.as_deref());

    let (sys_prompt, user_prompt) = render_prompts(
        &dataset_info,
        &target_cols_str,
        input.goal_mode,
        &steps_str,
        model_eval_info,
        &memory_str,
        &history_str,
        &step_error_str,
        input.message,
    )?;

    let (chars, tokens) = prompt_stats(&sys_prompt, &user_prompt);
    if tokens <= MAX_TOKENS {
        return Ok(AssembledChatContext {
            system_prompt: sys_prompt,
            user_prompt,
            total_chars: chars,
            estimated_tokens: tokens,
        });
    }

    // Pass 1: Truncate scripts
    include_scripts = false;
    let steps_str = format_steps_context(input.steps_context, include_scripts);
    let (p1_sys, _) = render_prompts(
        &dataset_info,
        &target_cols_str,
        input.goal_mode,
        &steps_str,
        model_eval_info,
        &memory_str,
        &history_str,
        &step_error_str,
        input.message,
    )?;
    let (p1_chars, p1_tokens) = prompt_stats(&p1_sys, &user_prompt);
    if p1_tokens <= MAX_TOKENS {
        return Ok(AssembledChatContext {
            system_prompt: p1_sys,
            user_prompt,
            total_chars: p1_chars,
            estimated_tokens: p1_tokens,
        });
    }

    // Pass 2: Truncate columns
    include_columns = false;
    let dataset_info = format_dataset_info(input.dataset_profile, include_columns);
    let (p2_sys, _) = render_prompts(
        &dataset_info,
        &target_cols_str,
        input.goal_mode,
        &steps_str,
        model_eval_info,
        &memory_str,
        &history_str,
        &step_error_str,
        input.message,
    )?;
    let (p2_chars, p2_tokens) = prompt_stats(&p2_sys, &user_prompt);
    if p2_tokens <= MAX_TOKENS {
        return Ok(AssembledChatContext {
            system_prompt: p2_sys,
            user_prompt,
            total_chars: p2_chars,
            estimated_tokens: p2_tokens,
        });
    }

    // Pass 3: Truncate memory
    include_memory = false;
    let memory_str = format_chat_memory_context(input.memory_items, include_memory);
    let (p3_sys, _) = render_prompts(
        &dataset_info,
        &target_cols_str,
        input.goal_mode,
        &steps_str,
        model_eval_info,
        &memory_str,
        &history_str,
        &step_error_str,
        input.message,
    )?;
    let (p3_chars, p3_tokens) = prompt_stats(&p3_sys, &user_prompt);
    if p3_tokens <= MAX_TOKENS {
        return Ok(AssembledChatContext {
            system_prompt: p3_sys,
            user_prompt,
            total_chars: p3_chars,
            estimated_tokens: p3_tokens,
        });
    }

    // Fallback: Allocate up to 48,000 characters (12,000 tokens)
    // Strict order: history -> steps -> dataset profile -> memory
    let empty_history_str = format_chat_history(&[]);
    let empty_steps_str = "";
    let empty_dataset_info = format_dataset_info(None, false);
    let empty_memory_str = "";

    let (base_sys, _) = render_prompts(
        &empty_dataset_info,
        &target_cols_str,
        input.goal_mode,
        empty_steps_str,
        model_eval_info,
        empty_memory_str,
        &empty_history_str,
        &step_error_str,
        input.message,
    )?;
    let (base_chars, _) = prompt_stats(&base_sys, &user_prompt);
    if base_chars > MAX_CHARS {
        return Err(format!(
            "Prompt exceeds budget of {} tokens ({} characters)",
            MAX_TOKENS, MAX_CHARS
        ));
    }

    // 1. Allocate history in complete units (up to 48,000 characters)
    let mut kept_turns_count = 0;
    for count in (1..=paired_turns.len()).rev() {
        let candidate_turns = &paired_turns[paired_turns.len() - count..];
        let candidate_history_str = format_chat_history(candidate_turns);
        let (cand_sys, _) = render_prompts(
            &empty_dataset_info,
            &target_cols_str,
            input.goal_mode,
            empty_steps_str,
            model_eval_info,
            empty_memory_str,
            &candidate_history_str,
            &step_error_str,
            input.message,
        )?;
        let (cand_chars, _) = prompt_stats(&cand_sys, &user_prompt);
        if cand_chars <= MAX_CHARS {
            kept_turns_count = count;
            break;
        }
    }
    let current_history_turns = if kept_turns_count > 0 {
        &paired_turns[paired_turns.len() - kept_turns_count..]
    } else {
        &[]
    };
    let current_history_str = format_chat_history(current_history_turns);

    // 2. Allocate steps in complete units
    let mut kept_steps_count = 0;
    for count in (1..=input.steps_context.len()).rev() {
        let candidate_steps = &input.steps_context[..count];
        let candidate_steps_str = format_steps_context(candidate_steps, false);
        let (cand_sys, _) = render_prompts(
            &empty_dataset_info,
            &target_cols_str,
            input.goal_mode,
            &candidate_steps_str,
            model_eval_info,
            empty_memory_str,
            &current_history_str,
            &step_error_str,
            input.message,
        )?;
        let (cand_chars, _) = prompt_stats(&cand_sys, &user_prompt);
        if cand_chars <= MAX_CHARS {
            kept_steps_count = count;
            break;
        }
    }
    let current_steps = &input.steps_context[..kept_steps_count];
    let current_steps_str = format_steps_context(current_steps, false);

    // 3. Allocate dataset profile in complete unit
    let mut kept_dataset_profile = None;
    if let Some(prof) = input.dataset_profile {
        let candidate_dataset_info = format_dataset_info(Some(prof), false);
        let (cand_sys, _) = render_prompts(
            &candidate_dataset_info,
            &target_cols_str,
            input.goal_mode,
            &current_steps_str,
            model_eval_info,
            empty_memory_str,
            &current_history_str,
            &step_error_str,
            input.message,
        )?;
        let (cand_chars, _) = prompt_stats(&cand_sys, &user_prompt);
        if cand_chars <= MAX_CHARS {
            kept_dataset_profile = Some(prof);
        }
    }
    let current_dataset_info = format_dataset_info(kept_dataset_profile, false);

    // 4. Allocate memory items in complete units
    let mut kept_memory_count = 0;
    for count in (1..=input.memory_items.len()).rev() {
        let candidate_memory = &input.memory_items[..count];
        let candidate_memory_str = format_chat_memory_context(candidate_memory, true);
        let (cand_sys, _) = render_prompts(
            &current_dataset_info,
            &target_cols_str,
            input.goal_mode,
            &current_steps_str,
            model_eval_info,
            &candidate_memory_str,
            &current_history_str,
            &step_error_str,
            input.message,
        )?;
        let (cand_chars, _) = prompt_stats(&cand_sys, &user_prompt);
        if cand_chars <= MAX_CHARS {
            kept_memory_count = count;
            break;
        }
    }
    let current_memory = &input.memory_items[..kept_memory_count];
    let current_memory_str = format_chat_memory_context(current_memory, true);

    let (final_sys, _) = render_prompts(
        &current_dataset_info,
        &target_cols_str,
        input.goal_mode,
        &current_steps_str,
        model_eval_info,
        &current_memory_str,
        &current_history_str,
        &step_error_str,
        input.message,
    )?;
    let (final_chars, final_tokens) = prompt_stats(&final_sys, &user_prompt);
    if final_chars > MAX_CHARS || final_tokens > MAX_TOKENS {
        return Err(format!(
            "Prompt exceeds budget of {} tokens ({} characters)",
            MAX_TOKENS, MAX_CHARS
        ));
    }

    Ok(AssembledChatContext {
        system_prompt: final_sys,
        user_prompt,
        total_chars: final_chars,
        estimated_tokens: final_tokens,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_estimate_tokens_total_chars_div_4() {
        assert_eq!(estimate_tokens(0), 0);
        assert_eq!(estimate_tokens(3), 0);
        assert_eq!(estimate_tokens(4), 1);
        assert_eq!(estimate_tokens(7), 1);
        assert_eq!(estimate_tokens(100), 25);
        assert_eq!(estimate_tokens(48_000), 12_000);
        assert_eq!(estimate_tokens(48_003), 12_000);
        assert_eq!(estimate_tokens(48_004), 12_001);
    }

    #[test]
    fn test_12000_token_boundary() {
        let input = ContextAssemblyInput {
            message: "Hello assistant",
            steps_context: &[],
            target_columns: &[],
            goal_mode: "specific",
            recent_history: None,
            dataset_profile: None,
            model_eval_info: None,
            memory_items: &[],
            step_error_info: None,
        };
        let res = assemble_chat_context(&input).expect("Should assemble small context");
        assert!(res.estimated_tokens <= 12_000);
        assert!(res.total_chars <= 48_000);
        assert_eq!(res.estimated_tokens, res.total_chars / 4);
    }

    #[test]
    fn test_complete_turn_history_pairing() {
        let history = vec![
            ChatHistoryTurn { role: "assistant".to_string(), content: "Orphaned AI message".to_string() },
            ChatHistoryTurn { role: "user".to_string(), content: "Q1".to_string() },
            ChatHistoryTurn { role: "assistant".to_string(), content: "A1".to_string() },
            ChatHistoryTurn { role: "user".to_string(), content: "Q2".to_string() },
            ChatHistoryTurn { role: "assistant".to_string(), content: "A2".to_string() },
            ChatHistoryTurn { role: "user".to_string(), content: "Q3 without answer".to_string() },
        ];
        let pairs = pair_history_turns(&history);
        assert_eq!(pairs.len(), 2);
        assert_eq!(pairs[0].user, "Q1");
        assert_eq!(pairs[0].assistant, "A1");
        assert_eq!(pairs[1].user, "Q2");
        assert_eq!(pairs[1].assistant, "A2");

        // Retain newest 5 turns when available
        let mut many_turns = Vec::new();
        for i in 1..=8 {
            many_turns.push(ChatHistoryTurn { role: "user".to_string(), content: format!("Q{}", i) });
            many_turns.push(ChatHistoryTurn { role: "assistant".to_string(), content: format!("A{}", i) });
        }
        let recent = select_recent_paired_turns(&many_turns, 5);
        assert_eq!(recent.len(), 5);
        assert_eq!(recent[0].user, "Q4");
        assert_eq!(recent[4].user, "Q8");
    }

    #[test]
    fn test_priority_truncation_with_per_pass_recalculation_stops() {
        // Pass 1 Stop: script is huge (~48,000 chars), but columns and memory are small.
        let huge_script = "x = 1\n".repeat(8000);
        let step = StepContext {
            step_id: "step_1".to_string(),
            step_type: "custom".to_string(),
            step_name: "Large Step".to_string(),
            status: "completed".to_string(),
            technique: Some("python".to_string()),
            user_decision: None,
            generated_script: Some(huge_script),
        };
        let memory = vec![("pref_algo".to_string(), "Random Forest".to_string())];
        let profile = DatasetProfile {
            shape: vec![100, 2],
            columns: vec!["col_a".to_string(), "col_b".to_string()],
            dtypes: serde_json::json!({}),
            missing_values: serde_json::json!({}),
            missing_ratio: serde_json::json!({}),
            numeric_cols: vec!["col_a".to_string()],
            categorical_cols: vec!["col_b".to_string()],
            text_cols: vec![],
            unique_counts: serde_json::json!({}),
            sample: serde_json::json!({}),
            problem_type: Some("classification".to_string()),
            target_candidates: vec!["col_b".to_string()],
        };

        let input_pass1 = ContextAssemblyInput {
            message: "What should I do next?",
            steps_context: &[step.clone()],
            target_columns: &["col_b".to_string()],
            goal_mode: "specific",
            recent_history: None,
            dataset_profile: Some(&profile),
            model_eval_info: None,
            memory_items: &memory,
            step_error_info: None,
        };

        let res1 = assemble_chat_context(&input_pass1).expect("Pass 1 script truncation succeeds");
        assert!(res1.estimated_tokens <= 12_000);
        assert!(res1.system_prompt.contains("no script generated yet"));
        assert!(res1.system_prompt.contains("col_a"), "Columns intact after Pass 1 early stop");
        assert!(res1.system_prompt.contains("pref_algo"), "Memory intact after Pass 1 early stop");

        // Pass 2 Stop: script is moderate (~20,000 chars) and columns list is huge (~30,000 chars).
        // Pass 1 removes script (still ~35,000 chars total), Pass 2 truncates columns -> brings under 12,000 tokens!
        let many_cols: Vec<String> = (0..2000).map(|i| format!("feature_column_long_name_{}", i)).collect();
        let profile_huge_cols = DatasetProfile {
            shape: vec![100, 2000],
            columns: many_cols,
            dtypes: serde_json::json!({}),
            missing_values: serde_json::json!({}),
            missing_ratio: serde_json::json!({}),
            numeric_cols: vec![],
            categorical_cols: vec![],
            text_cols: vec![],
            unique_counts: serde_json::json!({}),
            sample: serde_json::json!({}),
            problem_type: Some("classification".to_string()),
            target_candidates: vec![],
        };
        let input_pass2 = ContextAssemblyInput {
            message: "Explain features",
            steps_context: &[step.clone()],
            target_columns: &["target".to_string()],
            goal_mode: "specific",
            recent_history: None,
            dataset_profile: Some(&profile_huge_cols),
            model_eval_info: None,
            memory_items: &memory,
            step_error_info: None,
        };
        let res2 = assemble_chat_context(&input_pass2).expect("Pass 2 column truncation succeeds");
        assert!(res2.estimated_tokens <= 12_000);
        assert!(res2.system_prompt.contains("[truncated]"), "Columns truncated in Pass 2");
        assert!(res2.system_prompt.contains("pref_algo"), "Memory intact after Pass 2 early stop");

        // Pass 3 Stop: huge memory (~30,000 chars) + moderate other data
        let huge_memory: Vec<(String, String)> = (0..500)
            .map(|i| (format!("key_{}", i), "A very long detailed preference description for testing prompt context budgeting.".to_string()))
            .collect();
        let input_pass3 = ContextAssemblyInput {
            message: "Hello",
            steps_context: &[step],
            target_columns: &[],
            goal_mode: "specific",
            recent_history: None,
            dataset_profile: Some(&profile_huge_cols),
            model_eval_info: None,
            memory_items: &huge_memory,
            step_error_info: None,
        };
        let res3 = assemble_chat_context(&input_pass3).expect("Pass 3 memory truncation succeeds");
        assert!(res3.estimated_tokens <= 12_000);
        assert!(!res3.system_prompt.contains("A very long detailed preference description"), "Memory truncated in Pass 3");
    }

    #[test]
    fn test_fallback_allocation_order_48000_chars() {
        // Fallback allocation test:
        // When even after Pass 3, context is > 48,000 characters,
        // allocation prioritizes history (up to 48,000 chars), then steps, then dataset, then memory.
        let mut history = Vec::new();
        for i in 1..=5 {
            // Each turn is ~7,000 chars -> 5 turns = ~35,000 chars
            history.push(ChatHistoryTurn {
                role: "user".to_string(),
                content: format!("User question {} with large content: {}", i, "x".repeat(3500)),
            });
            history.push(ChatHistoryTurn {
                role: "assistant".to_string(),
                content: format!("AI answer {} with large response: {}", i, "y".repeat(3500)),
            });
        }

        // Many steps, each ~2,000 chars without scripts
        let steps: Vec<StepContext> = (0..10)
            .map(|i| StepContext {
                step_id: format!("step_{}", i),
                step_type: "custom".to_string(),
                step_name: format!("Step {} with long details {}", i, "s".repeat(200)),
                status: "completed".to_string(),
                technique: Some("technique".to_string()),
                user_decision: None,
                generated_script: None,
            })
            .collect();

        let profile = DatasetProfile {
            shape: vec![1000, 10],
            columns: vec!["col1".to_string()],
            dtypes: serde_json::json!({}),
            missing_values: serde_json::json!({}),
            missing_ratio: serde_json::json!({}),
            numeric_cols: vec![],
            categorical_cols: vec![],
            text_cols: vec![],
            unique_counts: serde_json::json!({}),
            sample: serde_json::json!({}),
            problem_type: Some("classification".to_string()),
            target_candidates: vec![],
        };

        let memory = vec![("mem_key".to_string(), "mem_val".to_string())];

        let input = ContextAssemblyInput {
            message: "Summarize this pipeline",
            steps_context: &steps,
            target_columns: &[],
            goal_mode: "specific",
            recent_history: Some(&history),
            dataset_profile: Some(&profile),
            model_eval_info: None,
            memory_items: &memory,
            step_error_info: None,
        };

        let res = assemble_chat_context(&input).expect("Fallback allocation succeeds within 48,000 chars");
        assert!(res.total_chars <= 48_000);
        assert!(res.estimated_tokens <= 12_000);
        // History was prioritized first
        assert!(res.system_prompt.contains("User question"));

        // Error if user message itself exceeds budget
        let oversized_message = "a".repeat(50_000);
        let error_input = ContextAssemblyInput {
            message: &oversized_message,
            steps_context: &[],
            target_columns: &[],
            goal_mode: "specific",
            recent_history: None,
            dataset_profile: None,
            model_eval_info: None,
            memory_items: &[],
            step_error_info: None,
        };
        let err_res = assemble_chat_context(&error_input);
        assert!(err_res.is_err());
        assert!(err_res.unwrap_err().contains("exceeds budget"));
    }

    #[test]
    fn chat_dataset_info_never_contains_sample_rows() {
        let profile =
            crate::ai::dataset_access::test_support::profile_with_sample_sentinel();
        let info = format_dataset_info(Some(&profile), true);

        assert!(!info.contains(
            crate::ai::dataset_access::test_support::SAMPLE_SENTINEL
        ));
        assert!(info.contains("umur"));
    }

    #[test]
    fn step_error_context_included_when_present_and_empty_when_absent() {
        let with_error = ContextAssemblyInput {
            message: "Perbaiki error step ini",
            steps_context: &[],
            target_columns: &[],
            goal_mode: "specific",
            recent_history: None,
            dataset_profile: None,
            model_eval_info: None,
            memory_items: &[],
            step_error_info: Some("KeyError: 'umur'"),
        };
        let res = assemble_chat_context(&with_error).expect("assemble with error");
        assert!(res.system_prompt.contains("KeyError: 'umur'"));
        assert!(res.system_prompt.contains("STEP ERROR CONTEXT"));

        let without_error = ContextAssemblyInput {
            step_error_info: None,
            ..with_error
        };
        let res_none = assemble_chat_context(&without_error).expect("assemble without error");
        assert!(!res_none.system_prompt.contains("KeyError: 'umur'"));
        assert!(!res_none.system_prompt.contains("```\n\n```"));
    }

    #[test]
    fn step_error_context_cap_is_utf8_safe_and_at_most_2048_bytes() {
        assert_eq!(cap_step_error_context("  \n\t "), None);
        assert_eq!(
            cap_step_error_context("KeyError: x"),
            Some("KeyError: x".to_string())
        );

        // Multi-byte characters straddling the 2048-byte boundary must not split.
        let long = "é".repeat(2000); // 4000 bytes
        let capped = cap_step_error_context(&long).expect("capped error");
        assert!(capped.len() <= MAX_STEP_ERROR_BYTES);
        assert!(capped.ends_with(STEP_ERROR_TRUNCATED_MARKER));
        assert!(std::str::from_utf8(capped.as_bytes()).is_ok());

        let exact = "a".repeat(MAX_STEP_ERROR_BYTES);
        assert_eq!(cap_step_error_context(&exact), Some(exact));

        let over = format!("{}b", "a".repeat(MAX_STEP_ERROR_BYTES));
        let capped_over = cap_step_error_context(&over).expect("capped over");
        assert!(capped_over.len() <= MAX_STEP_ERROR_BYTES);
    }

    #[test]
    fn step_error_context_does_not_break_prompt_budget() {
        // Huge history + error context: fallback must still succeed within budget
        // by dropping/limiting lower priority fields, never over-budget error.
        let mut history = Vec::new();
        for i in 1..=5 {
            history.push(ChatHistoryTurn {
                role: "user".to_string(),
                content: format!("Q{}: {}", i, "x".repeat(6000)),
            });
            history.push(ChatHistoryTurn {
                role: "assistant".to_string(),
                content: format!("A{}: {}", i, "y".repeat(6000)),
            });
        }
        let error = cap_step_error_context(&format!("ValueError: {}", "z".repeat(5000)))
            .expect("capped error");
        assert!(error.len() <= MAX_STEP_ERROR_BYTES);
        let input = ContextAssemblyInput {
            message: "Tolong perbaiki error ini",
            steps_context: &[],
            target_columns: &[],
            goal_mode: "specific",
            recent_history: Some(&history),
            dataset_profile: None,
            model_eval_info: None,
            memory_items: &[],
            step_error_info: Some(&error),
        };
        let res = assemble_chat_context(&input).expect("budget respected with error context");
        assert!(res.total_chars <= MAX_CHARS);
        assert!(res.estimated_tokens <= MAX_TOKENS);
        assert!(
            res.system_prompt.contains("ValueError:"),
            "fallback must retain step error context while trimming history"
        );
    }

    #[test]
    fn step_error_context_is_capped_inside_assembly() {
        let oversized = format!("ValueError: {}", "z".repeat(5000));
        assert!(oversized.len() > MAX_STEP_ERROR_BYTES);
        let input = ContextAssemblyInput {
            message: "Perbaiki error",
            steps_context: &[],
            target_columns: &[],
            goal_mode: "specific",
            recent_history: None,
            dataset_profile: None,
            model_eval_info: None,
            memory_items: &[],
            step_error_info: Some(&oversized),
        };
        let res = assemble_chat_context(&input).expect("oversized error capped");
        let header = res
            .system_prompt
            .find("STEP ERROR CONTEXT")
            .expect("error section present");
        let block_start = res.system_prompt[header..]
            .find("```\n")
            .map(|offset| header + offset + 4)
            .expect("fenced error block");
        let block_end = res.system_prompt[block_start..]
            .find("\n```")
            .map(|offset| block_start + offset)
            .expect("closing fence");
        let block = &res.system_prompt[block_start..block_end];
        assert!(block.len() <= MAX_STEP_ERROR_BYTES);
        assert!(block.starts_with("ValueError:"));
        assert!(block.ends_with(STEP_ERROR_TRUNCATED_MARKER));
    }
}
