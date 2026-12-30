// filepath: src/commands/pipeline/execution.rs

use tauri::{AppHandle, Emitter, State};
use crate::state::{AppState, StepCancelGuard};
use crate::ai::dataset_access::{profile_json_for_prompt, DatasetAccessMode};
use crate::models::{DatasetProfile, StepParameter, StepResult};
use crate::ai::parser::parse_code_response;
use crate::ai::prompt_engine::{render_prompt, render_step_prompt_with_memory, generate_compact_candidate_spec, read_algorithm_guide};
use crate::ai::memory_retriever::{format_memories_for_prompt, retrieve_relevant_memories};
use crate::ai::router::{FailedProviderCalls, TaskType};
use crate::models::pipeline::StepProvenance;
use crate::models::token::ProviderUsage;
use crate::sidecar::client::ScriptValidation;

mod ast_retry;
pub(crate) mod available_libraries;
mod generation;
mod parameter_review;
mod rerun;
#[cfg(test)]
mod generation_tests;

use ast_retry::{
    build_ast_retry_prompt, validate_generated_script, validate_generated_script_outcome,
    MAX_AST_RETRIES,
};

/// Helper to extract evaluation metrics from stdout when scripts print evaluation metrics.
///
/// Kontrak utama klasifikasi (`TICK-966`): `f1_macro` + precision/recall/F1 per kelas +
/// PR-AUC + confusion matrix. Kunci lama (`accuracy`, `precision`, `recall`, `f1`,
/// `f1_weighted`) tetap diisi secara aditif; F1 macro tidak pernah mengisi `f1_weighted`.
pub(crate) fn extract_metrics_from_stdout(stdout: &str) -> Option<serde_json::Value> {
    use regex::Regex;

    fn round4(value: f64) -> f64 {
        (value * 10000.0).round() / 10000.0
    }

    fn parse_number(value: &str) -> Option<f64> {
        let token = value
            .trim()
            .split(|c: char| c.is_whitespace() || c == ',' || c == ';')
            .next()?;
        token.parse::<f64>().ok().filter(|v| v.is_finite()).map(round4)
    }

    fn normalize_numbers(value: &mut serde_json::Value) {
        match value {
            serde_json::Value::Number(number) => {
                if let Some(raw) = number.as_f64() {
                    if let Some(rounded) = serde_json::Number::from_f64(round4(raw)) {
                        *number = rounded;
                    }
                }
            }
            serde_json::Value::Array(items) => {
                for item in items {
                    normalize_numbers(item);
                }
            }
            serde_json::Value::Object(entries) => {
                for item in entries.values_mut() {
                    normalize_numbers(item);
                }
            }
            _ => {}
        }
    }

    fn parse_object(value: &str) -> Option<serde_json::Value> {
        let mut parsed: serde_json::Value = serde_json::from_str(value.trim()).ok()?;
        if !parsed.is_object() {
            return None;
        }
        normalize_numbers(&mut parsed);
        Some(parsed)
    }

    fn parse_confusion_matrix(raw: &str) -> Option<serde_json::Value> {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            return None;
        }
        if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(trimmed) {
            if parsed.is_array() {
                return Some(parsed);
            }
        }
        // Fallback format numpy: `[[10  2]\n [ 1  5]]` tanpa koma.
        let row_re = Regex::new(r"\[([^\[\]]+)\]").ok()?;
        let mut rows = Vec::new();
        for caps in row_re.captures_iter(trimmed) {
            let mut row = Vec::new();
            for token in caps[1]
                .split(|c: char| c == ',' || c.is_whitespace())
                .filter(|token| !token.is_empty())
            {
                let Ok(value) = token.parse::<f64>() else {
                    row.clear();
                    break;
                };
                if value.fract() == 0.0 {
                    row.push(serde_json::json!(value as i64));
                } else {
                    row.push(serde_json::json!(value));
                }
            }
            if !row.is_empty() {
                rows.push(serde_json::Value::Array(row));
            }
        }
        if rows.is_empty() {
            None
        } else {
            Some(serde_json::Value::Array(rows))
        }
    }

    let mut map = serde_json::Map::new();
    let lines: Vec<&str> = stdout.lines().collect();
    let mut index = 0;
    while index < lines.len() {
        let trimmed = lines[index].trim();
        if trimmed.is_empty() {
            index += 1;
            continue;
        }
        let Some((raw_label, raw_value)) = trimmed.split_once(':') else {
            index += 1;
            continue;
        };
        let label = raw_label.trim().to_ascii_lowercase();
        let value = raw_value.trim();

        if label.contains("confusion matrix") {
            let mut text = value.to_string();
            let mut next = index + 1;
            if text.is_empty() {
                while next < lines.len() {
                    let candidate = lines[next].trim();
                    if !candidate.is_empty() {
                        text.push_str(candidate);
                        let opens = text.matches('[').count();
                        let closes = text.matches(']').count();
                        if opens > 0 && opens == closes {
                            next += 1;
                            break;
                        }
                    }
                    next += 1;
                }
                index = next;
            } else {
                index += 1;
            }
            if let Some(matrix) = parse_confusion_matrix(&text) {
                map.insert("confusion_matrix".to_string(), matrix);
            }
            continue;
        }

        let compact: String = label
            .chars()
            .filter(|c| !c.is_whitespace() && *c != '-' && *c != '_')
            .collect();

        if label.starts_with("baseline") || label.starts_with("dummy") || label.starts_with("majority") {
            if compact.contains("f1") && compact.contains("macro") {
                if let Some(value) = parse_number(value) {
                    let rounded = serde_json::json!(value);
                    map.insert("baseline_score".to_string(), rounded.clone());
                    map.insert("dummy_f1_macro".to_string(), rounded);
                    map.insert("baseline_metric".to_string(), serde_json::json!("f1_macro"));
                    map.insert(
                        "baseline_strategy".to_string(),
                        serde_json::json!("dummy_most_frequent"),
                    );
                }
            } else if !map.contains_key("baseline_score") {
                // Legacy `Baseline Score:` tetap dibaca aditif tanpa menimpa baseline eksplisit.
                if let Some(value) = parse_number(value) {
                    map.insert("baseline_score".to_string(), serde_json::json!(value));
                }
            }
        } else if compact == "uniquepredictions" {
            if let Some(value) = parse_number(value) {
                let stored = if value.fract() == 0.0 {
                    serde_json::json!(value as i64)
                } else {
                    serde_json::json!(value)
                };
                map.insert("unique_predictions".to_string(), stored);
            }
        } else if label == "accuracy" {
            if let Some(value) = parse_number(value) {
                map.insert("accuracy".to_string(), serde_json::json!(value));
            }
        } else if label.starts_with("precision") {
            if compact.contains("perclass") {
                if let Some(object) = parse_object(value) {
                    map.insert("precision_per_class".to_string(), object);
                }
            } else if compact.contains("macro") {
                if let Some(value) = parse_number(value) {
                    map.insert("precision_macro".to_string(), serde_json::json!(value));
                }
            } else if let Some(value) = parse_number(value) {
                map.insert("precision".to_string(), serde_json::json!(value));
            }
        } else if label.starts_with("recall") {
            if compact.contains("perclass") {
                if let Some(object) = parse_object(value) {
                    map.insert("recall_per_class".to_string(), object);
                }
            } else if compact.contains("macro") {
                if let Some(value) = parse_number(value) {
                    map.insert("recall_macro".to_string(), serde_json::json!(value));
                }
            } else if let Some(value) = parse_number(value) {
                map.insert("recall".to_string(), serde_json::json!(value));
            }
        } else if label.starts_with("f1") {
            if compact.contains("perclass") {
                if let Some(object) = parse_object(value) {
                    map.insert("f1_per_class".to_string(), object);
                }
            } else if let Some(value) = parse_number(value) {
                let rounded = serde_json::json!(value);
                map.insert("f1".to_string(), rounded.clone());
                if compact.contains("macro") {
                    map.insert("f1_macro".to_string(), rounded);
                } else if !compact.contains("micro") {
                    map.insert("f1_weighted".to_string(), rounded);
                }
            }
        } else if compact.starts_with("prauc") {
            if value.starts_with('{') {
                if let Some(object) = parse_object(value) {
                    map.insert("pr_auc".to_string(), object);
                }
            } else if let Some(value) = parse_number(value) {
                map.insert("pr_auc".to_string(), serde_json::json!(value));
            }
        }
        index += 1;
    }

    // ROC AUC
    if let Ok(re) = Regex::new(r"(?i)\bROC[_\s]*AUC[^\:\n]*:\s*([\d\.]+)") {
        if let Some(caps) = re.captures(stdout) {
            if let Ok(val) = caps[1].parse::<f64>() {
                map.insert("roc_auc".to_string(), serde_json::json!(round4(val)));
            }
        }
    }

    // Best Algorithm from CV comparison
    if let Ok(re) = Regex::new(r"(?i)Best\s+Algorithm\s*:\s*([^\n\r,]+)") {
        if let Some(caps) = re.captures(stdout) {
            let algo = caps[1].trim().to_string();
            map.insert("best_algorithm".to_string(), serde_json::json!(algo));
            map.insert("algorithm".to_string(), serde_json::json!(algo));
        }
    }

    // CV Best Score
    if let Ok(re) = Regex::new(r"(?i)CV\s+score\s*[:=]?\s*([\d\.]+)") {
        if let Some(caps) = re.captures(stdout) {
            if let Ok(val) = caps[1].parse::<f64>() {
                map.insert("cv_best_score".to_string(), serde_json::json!(round4(val)));
            }
        }
    }

    // Legacy majority-class baseline score (jika dicetak oleh skrip evaluasi);
    // baseline dummy eksplisit dari baris `Baseline F1-Macro` tidak boleh ditimpa.
    if !map.contains_key("baseline_score") {
        if let Ok(re) = Regex::new(r"(?i)\b(?:Majority[\s_]*Class[\s_]*)?Baseline(?:[\s_]*Score)?\s*[:=]\s*([\d\.]+)") {
            if let Some(caps) = re.captures(stdout) {
                if let Ok(val) = caps[1].parse::<f64>() {
                    map.insert("baseline_score".to_string(), serde_json::json!(round4(val)));
                }
            }
        }
    }

    if map.is_empty() {
        None
    } else {
        Some(serde_json::Value::Object(map))
    }
}

fn build_run_step_user_prompt(
    mode: DatasetAccessMode,
    profile: &DatasetProfile,
    step_type: &str,
    target_column: &str,
    step_history: &str,
    candidate_spec: &str,
    runtime_state: &str,
    label_transform_instruction: &str,
) -> Result<String, String> {
    render_prompt(
        "pipeline/run-step.user.md",
        &[
            ("profile_json", profile_json_for_prompt(mode, profile)),
            ("step_type", step_type.to_string()),
            ("technique", step_type.to_string()),
            ("target_column", target_column.to_string()),
            ("step_history", step_history.to_string()),
            ("candidate_spec", candidate_spec.to_string()),
            ("runtime_state", runtime_state.to_string()),
            ("label_transform_instruction", label_transform_instruction.to_string()),
        ],
    )
}

const RUNTIME_DELTA_MAX_LINES: usize = 40;
const RUNTIME_DELTA_MAX_BYTES: usize = 2048;
const RUNTIME_DELTA_TRUNCATED: &str = "… (dipotong)";
const MISSING_CHANGE_THRESHOLD: f64 = 0.01;
const STDERR_TAIL_MAX_BYTES: usize = 2048;

fn profile_runtime_snapshot(profile: &DatasetProfile) -> serde_json::Value {
    serde_json::json!({
        "shape": profile.shape.clone(),
        "columns": profile.columns.clone(),
        "dtypes": profile.dtypes.clone(),
        "missing_ratio": profile.missing_ratio.clone(),
    })
}

fn json_shape(value: &serde_json::Value) -> Option<(i64, i64)> {
    let shape = value.get("shape")?.as_array()?;
    Some((shape.first()?.as_i64()?, shape.get(1)?.as_i64()?))
}

fn json_string_list(value: &serde_json::Value, key: &str) -> Vec<String> {
    value
        .get(key)
        .and_then(serde_json::Value::as_array)
        .map(|items| items.iter().filter_map(|item| item.as_str().map(str::to_owned)).collect())
        .unwrap_or_default()
}

fn json_string_map(value: &serde_json::Value, key: &str) -> std::collections::BTreeMap<String, String> {
    value
        .get(key)
        .and_then(serde_json::Value::as_object)
        .map(|map| {
            map.iter()
                .map(|(name, item)| {
                    let rendered = item.as_str().map(str::to_owned).unwrap_or_else(|| item.to_string());
                    (name.clone(), rendered)
                })
                .collect()
        })
        .unwrap_or_default()
}

fn json_number_map(value: &serde_json::Value, key: &str) -> std::collections::BTreeMap<String, f64> {
    value
        .get(key)
        .and_then(serde_json::Value::as_object)
        .map(|map| map.iter().filter_map(|(name, item)| item.as_f64().map(|number| (name.clone(), number))).collect())
        .unwrap_or_default()
}

fn describe_runtime_changes(baseline: &serde_json::Value, current: &serde_json::Value) -> Vec<String> {
    let mut lines = Vec::new();

    if let (Some((base_rows, base_cols)), Some((rows, cols))) = (json_shape(baseline), json_shape(current)) {
        if base_rows != rows || base_cols != cols {
            lines.push(format!(
                "Shape: {base_rows} -> {rows} baris, {base_cols} -> {cols} kolom"
            ));
        }
    }

    let base_columns = json_string_list(baseline, "columns");
    let columns = json_string_list(current, "columns");
    let added: Vec<&str> = columns.iter().map(String::as_str).filter(|name| !base_columns.iter().any(|base| base.as_str() == *name)).collect();
    let removed: Vec<&str> = base_columns.iter().map(String::as_str).filter(|name| !columns.iter().any(|current| current.as_str() == *name)).collect();
    if !added.is_empty() {
        lines.push(format!("Kolom baru: {}", added.join(", ")));
    }
    if !removed.is_empty() {
        lines.push(format!("Kolom hilang: {}", removed.join(", ")));
    }

    let base_dtypes = json_string_map(baseline, "dtypes");
    let dtypes = json_string_map(current, "dtypes");
    let dtype_changes: Vec<String> = dtypes
        .iter()
        .filter_map(|(name, dtype)| base_dtypes.get(name).filter(|base| *base != dtype).map(|base| format!("{name} ({base} -> {dtype})")))
        .collect();
    if !dtype_changes.is_empty() {
        lines.push(format!("Dtype berubah: {}", dtype_changes.join(", ")));
    }

    let base_missing = json_number_map(baseline, "missing_ratio");
    let missing = json_number_map(current, "missing_ratio");
    let missing_changes: Vec<String> = missing
        .iter()
        .filter_map(|(name, ratio)| {
            let baseline_ratio = *base_missing.get(name)?;
            ((ratio - baseline_ratio).abs() >= MISSING_CHANGE_THRESHOLD)
                .then(|| format!("{name} {baseline_ratio:.2} -> {ratio:.2}"))
        })
        .collect();
    if !missing_changes.is_empty() {
        lines.push(format!("Missing berubah: {}", missing_changes.join(", ")));
    }

    if current.get("estimated").and_then(serde_json::Value::as_bool) == Some(true) {
        lines.push("Catatan: statistik diestimasi dari sampel (estimated=true).".to_string());
    }

    lines
}

fn truncate_text_bytes(text: &str, max_bytes: usize) -> String {
    if text.len() <= max_bytes {
        return text.to_string();
    }
    let marker = RUNTIME_DELTA_TRUNCATED;
    let budget = max_bytes.saturating_sub(marker.len());
    let mut end = budget.min(text.len());
    while end > 0 && !text.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}{}", &text[..end], marker)
}

fn clamp_runtime_state(lines: Vec<String>) -> String {
    let mut lines = lines;
    if lines.len() > RUNTIME_DELTA_MAX_LINES {
        lines.truncate(RUNTIME_DELTA_MAX_LINES - 1);
        lines.push(RUNTIME_DELTA_TRUNCATED.to_string());
    }
    truncate_text_bytes(&lines.join("\n"), RUNTIME_DELTA_MAX_BYTES)
}

/// Build the `runtime_state` prompt block from executed-step summaries.
/// Empty when no step has produced a runtime summary yet.
fn build_runtime_state(profile: &DatasetProfile, summaries: &[serde_json::Value]) -> String {
    let Some(current) = summaries.last() else { return String::new(); };

    let mut lines = vec!["Actual runtime dataset state (kondisi df setelah step sebelumnya):".to_string()];
    if let Some((rows, cols)) = json_shape(current) {
        lines.push(format!("Shape aktual: {rows} baris x {cols} kolom"));
    }
    let columns = json_string_list(current, "columns");
    if !columns.is_empty() {
        lines.push(format!("Kolom aktual ({}): {}", columns.len(), columns.join(", ")));
    }

    let mut seen = std::collections::HashSet::new();
    let mut push_changes = |heading: &str, changes: Vec<String>, lines: &mut Vec<String>| {
        let changes: Vec<String> = changes.into_iter().filter(|change| seen.insert(change.clone())).collect();
        if !changes.is_empty() {
            lines.push(format!("{heading}:"));
            lines.extend(changes.into_iter().map(|change| format!("- {change}")));
        }
    };

    push_changes(
        "Perubahan sejak profil awal",
        describe_runtime_changes(&profile_runtime_snapshot(profile), current),
        &mut lines,
    );
    if let Some(previous) = summaries.len().checked_sub(2).map(|index| &summaries[index]) {
        push_changes(
            "Perubahan sejak step sukses terakhir",
            describe_runtime_changes(previous, current),
            &mut lines,
        );
    }

    clamp_runtime_state(lines)
}

/// Keep the last non-empty stderr lines for the regenerate prompt, capped at 2 KB.
fn stderr_tail(stderr: &str) -> String {
    let lines: Vec<&str> = stderr
        .lines()
        .map(str::trim_end)
        .filter(|line| !line.trim().is_empty())
        .collect();
    let tail = lines.iter().rev().take(3).rev().copied().collect::<Vec<_>>().join("\n");
    truncate_text_bytes(&tail, STDERR_TAIL_MAX_BYTES)
}

fn persist_step_runtime_state(
    db: &crate::db::Database,
    step_id: &str,
    success: bool,
    exec_raw: &serde_json::Value,
    stderr: &str,
) -> rusqlite::Result<()> {
    if success {
        db.save_step_runtime_summary(step_id, exec_raw.get("runtime_summary"))
    } else {
        db.save_step_last_error(step_id, &stderr_tail(stderr))
    }
}


#[derive(Clone, Copy, PartialEq, Eq)]
enum ScriptOrigin { Template, Ai, System, User }

struct PreparedStep {
    script: String,
    explanation: Option<String>,
    provider_used: String,
    origin: ScriptOrigin,
    parameters: Option<Vec<StepParameter>>,
}

const EXECUTION_CANCELLED_CODE: &str = "EXECUTION_CANCELLED";
pub(super) const STEP_CANCELLED_MESSAGE: &str = "EXECUTION_CANCELLED: Step dibatalkan oleh pengguna.";

fn restore_step_status_after_cancel(
    state: &AppState,
    step_id: &str,
    previous_status: &str,
) -> Result<(), String> {
    let safe_status = if previous_status.is_empty() || previous_status == "running" {
        "pending"
    } else {
        previous_status
    };
    state
        .db()?
        .update_step_status(step_id, safe_status)
        .map_err(|error| format!("Gagal memulihkan status step setelah dibatalkan: {error}"))
}

fn cancelled_step_result(
    script: String,
    provider_used: String,
    explanation: Option<String>,
    rollback: Option<serde_json::Value>,
    kernel_action: Option<String>,
) -> StepResult {
    StepResult {
        success: false,
        stdout: String::new(),
        stderr: "EXECUTION_CANCELLED: Step dibatalkan oleh pengguna.".to_string(),
        output_csv_path: None,
        new_profile: None,
        execution_time_ms: 0,
        generated_script: script,
        provider_used,
        allow_automatic_repair: false,
        downstream_invalidated: false,
        explanation,
        parameters: None,
        metrics: None,
        plots: None,
        execution_output: None,
        rollback,
        error_code: Some(EXECUTION_CANCELLED_CODE.to_string()),
        recovery_action: None,
        kernel_action,
        model_comparison: None,
        runtime_summary: None,
    }
}

async fn prepare_phase(
    mut track_usage: impl FnMut(u64, u64),
    state: &AppState,
    step_id: &str,
    step_type: &str,
    profile: &DatasetProfile,
    restore_input: bool,
    restored: Option<PreparedStep>,
) -> Result<(PreparedStep, Option<parameter_review::PendingParameters>), String> {
    let prepared = match restored {
        Some(prepared) => prepared,
        None => prepare_step_code(&mut track_usage, state, step_id, step_type, profile).await?,
    };
    let script = prepared.script.clone();
    let proposed_parameters = prepared.parameters.clone();
    let has_cached_review = restore_input
        && state
            .db()?
            .completed_parameter_review(step_id, &script)
            .ok()
            .flatten()
            .is_some();
    let step_params = if !restore_input || has_cached_review {
        parameter_review::review(
            &mut track_usage,
            state,
            step_id,
            step_type,
            &script,
            proposed_parameters,
        )
        .await
    } else {
        None
    };
    Ok((prepared, step_params))
}

async fn prepare_step_code(
    mut track_usage: impl FnMut(u64, u64),
    state: &AppState,
    step_id: &str,
    step_type: &str,
    profile: &DatasetProfile,
) -> Result<PreparedStep, String> {
    let persisted = {
        let db = state.db()?;
        let script = db.get_step_script(step_id).map_err(|error| error.to_string())?;
        let origin = db.step_generation_origin(step_id).map_err(|error| error.to_string())?;
        (script, origin)
    };
    let (script, crate::models::pipeline::StoredStepOrigin { mode, template, fallback }) = persisted;
    if let Some(script) = script.filter(|script| !script.trim().is_empty()) {
        let (origin, provider) = match mode.as_deref() {
            Some("template") => (ScriptOrigin::Template, "template"),
            Some("ai") => (ScriptOrigin::Ai, "ai"),
            None if step_type == "load_data" => (ScriptOrigin::System, "system"),
            _ => (ScriptOrigin::User, "user"),
        };
        if origin == ScriptOrigin::Template && validate_generated_script(state, step_type, &script).await.is_err() {
            return generate_step_code(&mut track_usage, state, step_id, step_type, profile, Some(StepProvenance {
                mode: Some("ai"), template, fallback: Some("validation_failed"), ..Default::default()
            })).await;
        }
        if origin == ScriptOrigin::Ai {
            validate_generated_script(state, step_type, &script).await?;
        }
        return Ok(PreparedStep { script, explanation: None, provider_used: provider.into(), origin, parameters: None });
    }

    let rejected = (mode.as_deref() == Some("ai") && fallback.as_deref() == Some("validation_failed"))
        .then_some(StepProvenance { mode: Some("ai"), template, fallback: Some("validation_failed"), ..Default::default() });
    generate_step_code(&mut track_usage, state, step_id, step_type, profile, rejected).await
}

async fn generate_step_code(
    mut track_usage: impl FnMut(u64, u64),
    state: &AppState,
    step_id: &str,
    step_type: &str,
    profile: &DatasetProfile,
    rejected: Option<StepProvenance>,
) -> Result<PreparedStep, String> {
    let mut provenance = if let Some(rejected) = rejected {
        // Invalidate the rejected version even if AI prompt preparation fails.
        state.db()?.save_generated_step(step_id, None, &rejected).map_err(|error| error.to_string())?;
        rejected
    } else {
        let objective = state.session.get_objective_spec();
        let objective_spec = objective.as_ref().ok().and_then(Option::as_ref);
        let problem_type = objective_spec.map(|spec| spec.problem_type.as_str())
            .or(profile.problem_type.as_deref());
        let (template, mut provenance) = generation::try_template(state, step_id, step_type, problem_type).await?;
        if let Some(script) = template {
            state.db()?.save_generated_step(step_id, Some(&script), &provenance).map_err(|error| error.to_string())?;
            return Ok(PreparedStep { script, explanation: None, provider_used: "template".into(), origin: ScriptOrigin::Template, parameters: None });
        }
        // Local loader needs the filesystem path. Never send it for AI generation.
        if step_type == "load_data" {
            let script = state.session.build_load_data_script()?;
            provenance.mode = None;
            state.db()?.save_generated_step(step_id, Some(&script), &provenance).map_err(|error| error.to_string())?;
            return Ok(PreparedStep { script, explanation: Some("Memuat dataset ke memory kernel.".into()), provider_used: "system".into(), origin: ScriptOrigin::System, parameters: None });
        }
        provenance
    };
    let dataset_access_mode = state.session.require_dataset_access_mode()?;

    let target_col_name = state.session.get_target_column()
        .ok()
        .flatten()
        .or_else(|| profile.target_candidates.first().cloned())
        .unwrap_or_else(|| profile.columns.last().cloned().unwrap_or_default());

    let objective_spec = state.session.get_objective_spec().ok().flatten();
    let label_transform_instruction = {
        let transform = objective_spec
            .as_ref()
            .and_then(|spec| spec.target_label_transform.as_ref())
            .filter(|transform| {
                let kind = transform.transform_type.trim();
                !kind.is_empty() && !kind.eq_ignore_ascii_case("none")
            });
        transform.map_or_else(String::new, |transform| {
            super::planning_prompts::build_label_transform_instruction(
                profile,
                std::slice::from_ref(&target_col_name),
                Some(transform),
            )
        })
    };

    let (step_history_text, runtime_state_text) = {
        let db = state.db()?;
        if let Some(session) = state.session.get_current_session()? {
            if let Ok(order) = db.get_step_order(step_id) {
                if let Ok(history) = db.get_executed_steps_history(&session.id, order) {
                    let text = history.iter().enumerate().map(|(i, (name, stype, _status, script, _runtime))| {
                        let script_text = script.as_ref().map(|s| s.trim()).filter(|s| !s.is_empty()).unwrap_or("# (no script generated)");
                        format!("# STEP {}: {} ({})\n{}", i + 1, name, stype, script_text)
                    }).collect::<Vec<_>>().join("\n\n");
                    let summaries: Vec<serde_json::Value> = history
                        .iter()
                        .filter(|(_, _, status, _, _)| status == "success")
                        .filter_map(|(_, _, _, _, runtime)| runtime.as_deref())
                        .filter_map(|raw| serde_json::from_str(raw).ok())
                        .collect();
                    (text, build_runtime_state(profile, &summaries))
                } else {
                    ("Belum ada step sebelumnya.".to_string(), String::new())
                }
            } else {
                ("Belum ada step sebelumnya.".to_string(), String::new())
            }
        } else {
            ("Belum ada step sebelumnya.".to_string(), String::new())
        }
    };

    let memory_text = if let Ok(db) = state.db() {
        let problem_type = profile.problem_type.as_deref().unwrap_or("classification");
        let memories = retrieve_relevant_memories(
            &db, problem_type, Some(step_type), Some(profile), &[]
        );
        format_memories_for_prompt(&memories)
    } else {
        String::new()
    };

    // Context spesifik algoritma: Compact Spec untuk multi-model comparison, single MD untuk training/tuning
    let (algorithm_context, candidate_spec_for_user) = if step_type == "model_comparison" {
        let candidates = {
            let db = state.db()?;
            db.get_step_parameters(step_id).ok().and_then(|params| {
                params.into_iter().find(|p| p.key == "candidates").and_then(|p| {
                    if let serde_json::Value::Array(arr) = p.value {
                        let c: Vec<String> = arr.into_iter().filter_map(|v| v.as_str().map(String::from)).collect();
                        if !c.is_empty() { Some(c) } else { None }
                    } else if let serde_json::Value::String(s) = p.value {
                        let c: Vec<String> = s.split(',').map(|x| x.trim().to_string()).filter(|x| !x.is_empty()).collect();
                        if !c.is_empty() { Some(c) } else { None }
                    } else {
                        None
                    }
                })
            })
        };

        let candidates = candidates.unwrap_or_else(|| {
            crate::workspace::task_registry::default_candidates(profile.problem_type.as_deref())
        });

        let compact_spec = generate_compact_candidate_spec(&candidates);
        (compact_spec.clone(), compact_spec)
    } else if step_type == "training" {
        let algo_name = {
            let db = state.db()?;
            if let Some(session) = state.session.get_current_session()? {
                db.get_session_info(&session.id).ok().flatten().and_then(|(_, _, algo)| algo)
            } else {
                None
            }
        }.unwrap_or_else(|| "Random Forest".to_string());

        let guide = read_algorithm_guide(&algo_name);
        (guide, String::new())
    } else {
        (String::new(), String::new())
    };

    let available_libraries = available_libraries::resolve_available_libraries(state).await;
    let system_prompt = render_step_prompt_with_memory(
        "pipeline/run-step.system.md",
        step_type,
        &[
            ("algorithm_context", algorithm_context),
            ("available_libraries", available_libraries),
        ],
        &memory_text,
    )?;
    let user_prompt = build_run_step_user_prompt(
        dataset_access_mode,
        profile,
        step_type,
        &target_col_name,
        &step_history_text,
        &candidate_spec_for_user,
        &runtime_state_text,
        &label_transform_instruction,
    )?;

    let router = {
        let r = state.ai_router()?;
        r.clone()
    };

    let mut last_rejected_code = String::new();
    let mut last_rejection = String::new();
    let mut last_allowed_imports = Vec::new();
    for retry in 0..=MAX_AST_RETRIES {
        let attempt_prompt = if retry == 0 {
            user_prompt.clone()
        } else {
            build_ast_retry_prompt(
                &user_prompt,
                retry,
                &last_rejected_code,
                &last_rejection,
                &last_allowed_imports,
            )
        };
        let ai_response = match router
            .route(TaskType::CodeGeneration, &attempt_prompt, &system_prompt)
            .await
        {
            Ok(res) => {
                track_usage(res.prompt_tokens, res.completion_tokens);
                provenance.usage.accumulate(res.usage);
                res
            }
            Err(error) => {
                if let Some(failed) = error.downcast_ref::<FailedProviderCalls>() {
                    provenance.usage.accumulate(ProviderUsage {
                        input: None,
                        output: None,
                        calls: failed.0,
                    });
                }
                provenance.ast_retry_count = retry;
                let message = format!("AI error: {error:#}");
                let db = state.db()?;
                db.save_generated_step(step_id, None, &provenance)
                    .map_err(|error| error.to_string())?;
                db.save_step_last_error(
                    step_id,
                    &truncate_text_bytes(&message, STDERR_TAIL_MAX_BYTES),
                )
                .map_err(|error| error.to_string())?;
                return Err(message);
            }
        };

        let parsed = parse_code_response(&ai_response.content);
        let code = parsed.code;
        match validate_generated_script_outcome(state, step_type, &code).await {
            ScriptValidation::Valid { .. } => {
                provenance.ast_retry_count = retry;
                let validated = run_parameter_candidates(
                    step_type,
                    parsed.parameters,
                    parsed.parameter_error,
                );
                state
                    .db()?
                    .save_generated_step(
                        step_id,
                        validated.as_ref().ok().map(|_| code.as_str()),
                        &provenance,
                    )
                    .map_err(|error| error.to_string())?;
                let parameters = match validated {
                    Ok(parameters) => parameters,
                    Err(error) => {
                        state
                            .db()?
                            .save_step_last_error(
                                step_id,
                                &truncate_text_bytes(&error, STDERR_TAIL_MAX_BYTES),
                            )
                            .map_err(|error| error.to_string())?;
                        return Err(error);
                    }
                };
                let explanation = parsed
                    .explanation
                    .or_else(|| Some("Kode ditransformasikan sesuai kebutuhan step ini.".to_string()));
                return Ok(PreparedStep {
                    script: code,
                    explanation,
                    provider_used: ai_response.provider,
                    origin: ScriptOrigin::Ai,
                    parameters,
                });
            }
            ScriptValidation::Rejected {
                message: reason,
                allowed_imports,
            } => {
                if retry == MAX_AST_RETRIES {
                    provenance.ast_retry_count = MAX_AST_RETRIES;
                    let db = state.db()?;
                    db.save_generated_step(step_id, None, &provenance)
                        .map_err(|error| error.to_string())?;
                    db.save_step_last_error(
                        step_id,
                        &truncate_text_bytes(&reason, STDERR_TAIL_MAX_BYTES),
                    )
                    .map_err(|error| error.to_string())?;
                    return Err(format!(
                        "Validasi skrip AI gagal setelah {MAX_AST_RETRIES}x percobaan ulang: {reason}"
                    ));
                }
                last_rejection = reason;
                last_rejected_code = code;
                last_allowed_imports = allowed_imports;
            }
            ScriptValidation::Transport(message) => {
                provenance.ast_retry_count = retry;
                let message = format!("Validasi skrip AI gagal: {message}");
                let db = state.db()?;
                db.save_generated_step(step_id, None, &provenance)
                    .map_err(|error| error.to_string())?;
                db.save_step_last_error(
                    step_id,
                    &truncate_text_bytes(&message, STDERR_TAIL_MAX_BYTES),
                )
                .map_err(|error| error.to_string())?;
                return Err(message);
            }
        }
    }
    Err("Validasi skrip AI gagal: batas percobaan ulang habis.".to_string())
}

fn run_parameter_candidates(
    step_type: &str,
    parameters: Option<Vec<StepParameter>>,
    parse_error: Option<String>,
) -> Result<Option<Vec<StepParameter>>, String> {
    use crate::models::step_parameters::{parameter_policy, validate_step_parameters, ParameterPolicy};
    if parameter_policy(step_type) == ParameterPolicy::None {
        return Ok(None);
    }
    if let Some(error) = parse_error {
        return Err(error);
    }
    let candidates = parameters.filter(|items| !items.is_empty());
    if let Some(parameters) = &candidates {
        validate_step_parameters(step_type, parameters)?;
    }
    Ok(candidates)
}

async fn execute_step_script(
    state: &AppState,
    cancel_guard: &StepCancelGuard,
    step_type: &str,
    script: &str,
    csv_path: &str,
    context: &crate::sidecar::client::SidecarContext,
) -> Result<serde_json::Value, String> {
    if cancel_guard.is_cancelled() {
        return Err(STEP_CANCELLED_MESSAGE.to_string());
    }
    let session_id_opt = state.session.get_python_session_id()?;

    if let Some(ref sid) = session_id_opt {
        cancel_guard.set_active_session_id(Some(sid));
        if step_type != "load_data" {
            let needs_load = if let Some(session) = state.session.get_current_session()? {
                let db = state.db()?;
                db.get_step_status_by_type(&session.id, "load_data")
                    .ok()
                    .flatten()
                    .map(|st| st != "success")
                    .unwrap_or(false)
            } else {
                false
            };

            if needs_load {
                let load_info = if let Some(session) = state.session.get_current_session()? {
                    let db = state.db()?;
                    db.get_session_steps(&session.id)
                        .ok()
                        .and_then(|steps| steps.into_iter().find(|s| s.step_type == "load_data").map(|s| (s.id, s.generated_script)))
                } else {
                    None
                };

                let (load_id, load_code) = match load_info {
                    Some((id, Some(code))) if !code.trim().is_empty() => {
                        let template = state.db()?.step_render_mode(&id).map_err(|error| error.to_string())?.as_deref() == Some("template");
                        let code = if template {
                            if validate_generated_script(state, step_type, &code).await.is_ok() {
                                code
                            } else {
                                // Bootstrap remains local; never run the rejected script.
                                state.session.build_load_data_script()?
                            }
                        } else {
                            crate::ai::parser::sanitize_generated_code(&code)
                        };
                        (Some(id), code)
                    },
                    Some((id, _)) => (Some(id), state.session.build_load_data_script().unwrap_or_default()),
                    None => (None, String::new()),
                };

                if !load_code.is_empty() {
                    if cancel_guard.is_cancelled() {
                        return Err(STEP_CANCELLED_MESSAGE.to_string());
                    }
                    let load_context = crate::sidecar::client::SidecarContext {
                        request_id: context.request_id,
                        execution_id: uuid::Uuid::new_v4(),
                    };
                    let load_result = state.python_client.execute_in_session(sid, &load_code, None, Some(&load_context)).await;
                    if cancel_guard.is_cancelled() {
                        return Err(STEP_CANCELLED_MESSAGE.to_string());
                    }
                    if let Err(load_err) = load_result {
                        eprintln!("[execution] Warning: Failed to execute load_data step: {}", load_err);
                    }
                    if let Some(lid) = load_id {
                        let db = state.db()?;
                        if let Err(db_err) = db.update_step_status(&lid, "success") {
                            eprintln!("[execution] Warning: Failed to update load_data step status: {}", db_err);
                        }
                    }
                }
            }
        }

        if cancel_guard.is_cancelled() {
            return Err(STEP_CANCELLED_MESSAGE.to_string());
        }
        state.python_client.execute_in_session(sid, script, Some(step_type), Some(context)).await.map_err(|e| e.to_string())
    } else {
        state.python_client.execute_step(script, csv_path, step_type, Some(context)).await.map_err(|e| e.to_string())
    }
}

fn step_execution_succeeded(result: &serde_json::Value) -> bool {
    result["success"].as_bool().unwrap_or_else(|| result["status"].as_str() == Some("success"))
}

async fn reconcile_executed_parameters(
    state: &AppState, step_id: &str, script: &str, success: bool, exec_raw: &serde_json::Value,
    pending: Option<parameter_review::PendingParameters>,
) -> Result<Option<Vec<StepParameter>>, String> {
    let Some(pending) = pending.filter(|_| success) else { return Ok(None); };
    Ok(match pending.verified(state, step_id, script).await {
        Some(parameters) => match { let db = state.db()?; db.save_parameters_for_executed_script(step_id, script, &parameters) } {
            Ok(saved) => saved,
            Err(error) => {
                // The sidecar already ran; do not leave the workspace marked as running.
                if let Err(update_error) = state.db()?.update_step_status(step_id, "failed") {
                    eprintln!("[execution] Failed to update step status: {update_error}");
                }
                state.session.update_after_step(
                    exec_raw.get("new_profile").and_then(|profile| serde_json::from_value(profile.clone()).ok()),
                    exec_raw["output_csv_path"].as_str().map(str::to_owned),
                )?;
                return Err(format!("Skrip berhasil, tetapi gagal menyimpan parameter: {error}"));
            }
        },
        None => None,
    })
}

/// Artifact output evaluasi aditif: metrik utama + baseline dummy top-level (`TICK-967`).
fn evaluation_output_payload(metrics: &serde_json::Value) -> serde_json::Value {
    let mut payload = serde_json::Map::new();
    payload.insert("metrics".to_string(), metrics.clone());
    for key in [
        "baseline_score",
        "dummy_f1_macro",
        "baseline_metric",
        "baseline_strategy",
    ] {
        if let Some(value) = metrics.get(key).filter(|value| !value.is_null()) {
            payload.insert(key.to_string(), value.clone());
        }
    }
    serde_json::Value::Object(payload)
}

fn process_execution_metrics(
    state: &AppState,
    exec_raw: &mut serde_json::Value,
    step_id: &str,
    step_type: &str,
    success: bool,
) {
    let canonical_step = crate::workspace::step_catalog::canonicalize_step_type(step_type);
    if exec_raw.get("metrics").is_none() || exec_raw["metrics"].is_null() {
        if let Some(stdout_str) = exec_raw["stdout"].as_str() {
            if let Some(parsed_metrics) = extract_metrics_from_stdout(stdout_str) {
                if let Some(obj) = exec_raw.as_object_mut() {
                    obj.insert("metrics".to_string(), parsed_metrics);
                }
            }
        }
    }

    if canonical_step == "training" || canonical_step == "evaluation" {
        if let Err(sess_err) = state.session.set_last_training_result(exec_raw.clone()) {
            eprintln!("[execution] Warning: Failed to cache last training result in session: {}", sess_err);
        }
    }

    if (canonical_step == "training" || canonical_step == "evaluation") && success {
        if let Some(metrics) = exec_raw.get("metrics") {
            // `sessions.final_accuracy` tetap semantik accuracy-first (bukan f1_weighted).
            let score = metrics.get("accuracy")
                .or_else(|| metrics.get("val_accuracy"))
                .or_else(|| metrics.get("f1_weighted"))
                .or_else(|| metrics.get("f1"))
                .or_else(|| metrics.get("roc_auc"))
                .and_then(|v| v.as_f64());

            if let Ok(db) = state.db() {
                if canonical_step == "evaluation" {
                    let eval_payload = evaluation_output_payload(metrics);
                    if let Err(db_err) = db.save_step_execution_output(step_id, &eval_payload) {
                        eprintln!("[execution] Warning: Failed to persist evaluation output: {}", db_err);
                    }
                }
                if let Some(acc) = score {
                    if let Ok(Some(session)) = state.session.get_current_session() {
                        if let Err(db_err) = db.update_session_accuracy(&session.id, acc) {
                            eprintln!("[execution] Warning: Failed to update session accuracy: {}", db_err);
                        }
                    }
                }
            }
        }
    }
}

fn map_sidecar_execution_result(
    exec_raw: &serde_json::Value,
    success: bool,
    generated_script: String,
    provider_used: String,
    origin: ScriptOrigin,
    explanation: Option<String>,
    parameters: Option<Vec<StepParameter>>,
) -> StepResult {
    let stdout = exec_raw["stdout"].as_str().unwrap_or("").to_string();
    let mut stderr = exec_raw["stderr"].as_str().unwrap_or("").to_string();
    if stderr.trim().is_empty() && !success {
        stderr = exec_raw["detail"]
            .as_str()
            .or_else(|| exec_raw["message"].as_str())
            .or_else(|| exec_raw["error"].as_str())
            .map(str::to_owned)
            .unwrap_or_else(|| format!("Eksekusi step gagal tanpa pesan error spesifik: {exec_raw}"));
    }

    let new_profile = success.then(|| {
        exec_raw["new_profile"]
            .as_object()
            .and_then(|_| serde_json::from_value(exec_raw["new_profile"].clone()).ok())
    }).flatten();

    StepResult {
        success,
        stdout,
        stderr,
        output_csv_path: exec_raw["output_csv_path"].as_str().map(str::to_owned),
        new_profile,
        execution_time_ms: exec_raw["execution_time_ms"]
            .as_i64()
            .or_else(|| exec_raw["duration_ms"].as_i64())
            .unwrap_or(0),
        generated_script,
        provider_used,
        allow_automatic_repair: origin != ScriptOrigin::Template,
        downstream_invalidated: false,
        explanation,
        parameters,
        metrics: exec_raw.get("metrics").cloned(),
        plots: exec_raw.get("plots").cloned(),
        execution_output: exec_raw.get("execution_output").cloned(),
        rollback: exec_raw.get("rollback").cloned(),
        error_code: exec_raw.get("error_code").and_then(serde_json::Value::as_str).map(str::to_owned),
        recovery_action: exec_raw.get("recovery_action").and_then(serde_json::Value::as_str).map(str::to_owned),
        kernel_action: exec_raw.get("kernel_action").and_then(serde_json::Value::as_str).map(str::to_owned),
        model_comparison: exec_raw.get("model_comparison").cloned(),
        runtime_summary: exec_raw.get("runtime_summary").filter(|value| !value.is_null()).cloned(),
    }
}

async fn record_step_outcomes_and_memory(
    app: &AppHandle,
    state: &AppState,
    step_id: &str,
    step_type: &str,
    script: &str,
    stderr: &str,
    success: bool,
    local_only: bool,
) {
    if let Ok(db) = state.db() {
        let status = if success { "success" } else { "failed" };
        if let Err(db_err) = db.update_step_status(step_id, status) {
            eprintln!("[execution] Warning: Failed to update step final status: {}", db_err);
        }
    }

    let is_evaluation =
        crate::workspace::step_catalog::canonicalize_step_type(step_type) == "evaluation";

    if !success {
        // `AC 5`: kegagalan step berbasis template tetap menjadi bukti circuit breaker
        // walau diagnosis AI sengaja dilewati pada jalur lokal.
        if let Err(err) =
            crate::workspace::evaluation_service::record_template_step_failure(state, step_id)
        {
            eprintln!("[execution] Warning: Gagal mencatat kegagalan template: {}", err);
        }
        // Diagnosis AI legacy dilewati untuk template run dan rerun skrip tersimpan.
        if !local_only {
            let current_session_id = state.session.get_current_session().ok().flatten().map(|s| s.id);
            if let Err(diag_err) = crate::ai::self_learning::diagnose_execution_failure(
                app,
                state,
                step_type,
                script,
                stderr,
                current_session_id.as_deref(),
            ).await {
                eprintln!("[execution] Warning: Failure diagnosis error: {}", diag_err);
            }
        }
    } else {
        let excluded = matches!(step_type, "load_data" | "training") || is_evaluation;

        if !excluded && !script.trim().is_empty() {
            if let Ok(Some(current_session)) = state.session.get_current_session() {
                if let Ok(db) = state.db() {
                    if let Err(db_err) = db.update_step_decision(step_id, "approved") {
                        eprintln!("[execution] Warning: Failed to update step decision to approved: {}", db_err);
                    }
                    let session_steps = db.get_session_steps(&current_session.id).ok();
                    let current_step = session_steps.as_ref()
                        .and_then(|steps| steps.into_iter().find(|s| s.id == step_id));

                    let is_library_step = current_step
                        .and_then(|s| s.memory_used.as_deref()) == Some("library");

                    if is_library_step {
                        if let Err(db_err) = db.increment_library_step_usage(step_type, script) {
                            eprintln!("[execution] Warning: Failed to increment library step usage: {}", db_err);
                        }
                    }
                    // Procedural memory tidak lagi ditulis per step: skor nyata belum
                    // terukur sebelum evaluasi. Finalisasi menulisnya hanya bila
                    // quality gate lolos (`test_score > baseline_score`, TICK-939).
                }
            }
        }

        if is_evaluation {
            // Finalisasi otomatis: rekaman evaluasi + memori turunan ditulis saat step
            // `evaluation` selesai, termasuk step berbasis template dan rerun skrip
            // tersimpan. Yang dilewati pada jalur lokal hanya panggilan AI legacy di
            // bawah. `cmd_run_step` sudah memegang `workspace_operation`, dan service
            // ini tidak menguncinya lagi.
            match crate::workspace::evaluation_service::finalize_current_session(state).await {
                Ok(finalization) if finalization.recorded && !local_only => {
                    if let Ok(Some(current_session)) = state.session.get_current_session() {
                        let app_handle = app.clone();
                        let state_handle = state.clone();
                        let sess_id = current_session.id;
                        let score_improvement = finalization.score_improvement;

                        tauri::async_runtime::spawn(async move {
                            if let Err(val_err) = crate::ai::self_learning::validate_custom_steps_after_evaluation(
                                &app_handle,
                                &state_handle,
                                &sess_id,
                                score_improvement,
                            ).await {
                                eprintln!("[execution] Warning: Custom step validation error: {}", val_err);
                            }
                        });
                    }
                }
                Ok(_) => {}
                Err(finalize_err) => {
                    eprintln!(
                        "[execution] Warning: Finalisasi evaluasi sesi gagal: {}",
                        finalize_err
                    );
                }
            }
        }
    }
}

fn is_repairable_prepare_error(error: &str) -> bool {
    error.starts_with("Validasi skrip AI gagal setelah ")
        || error.starts_with("Parameter '")
        || error.starts_with("Parameter ")
        || error.starts_with("Kandidat parameter ")
        || error == "Nama parameter tidak boleh kosong"
}

fn prepare_failure_result(error: String, script: String, origin: ScriptOrigin) -> StepResult {
    let provider_used = match origin {
        ScriptOrigin::Template => "template",
        ScriptOrigin::Ai => "ai",
        ScriptOrigin::System => "system",
        ScriptOrigin::User => "user",
    };
    StepResult {
        success: false,
        stdout: String::new(),
        stderr: error,
        output_csv_path: None,
        new_profile: None,
        execution_time_ms: 0,
        generated_script: script,
        provider_used: provider_used.to_string(),
        allow_automatic_repair: origin != ScriptOrigin::Template,
        downstream_invalidated: false,
        explanation: None,
        parameters: None,
        metrics: None,
        plots: None,
        execution_output: None,
        rollback: None,
        error_code: None,
        recovery_action: None,
        kernel_action: None,
        model_comparison: None,
        runtime_summary: None,
    }
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct StepDiagnosticsContext {
    request_id: String,
}

type StepRunCoreOutput = (StepResult, Option<(bool, bool)>);

async fn run_step_core(
    state: &AppState,
    step_id: String,
    step_type: String,
    diagnostics_context: Option<StepDiagnosticsContext>,
    track_usage: impl Fn(u64, u64),
    emit_script_ready: impl Fn(&str) -> Result<(), String>,
    emit_terminal: impl Fn(&crate::diagnostics::models::DiagnosticsUiEvent),
) -> Result<StepRunCoreOutput, String> {
    let _operation = state.workspace_operation()?;
    let session = state.session.get_current_session()?.ok_or("Tidak ada sesi aktif.")?;
    let steps = state.db()?.get_project_steps(&session.id).map_err(|e| e.to_string())?;
    let step = steps.iter().find(|step| step.id == step_id).ok_or("Step tidak ditemukan dalam sesi aktif.")?;
    if step.step_type != step_type { return Err("Tipe step tidak sesuai dengan pipeline aktif.".into()); }
    let previous_status = step.status.clone();
    let previous_script = step.generated_script.clone().unwrap_or_default();
    let restore_input = matches!(step.status.as_str(), "success" | "failed")
        && step.generated_script.as_deref().is_some_and(|script| !script.trim().is_empty());
    if matches!(step_type.as_str(), "training" | "model_training" | "model_comparison") {
        state.db()?.mark_training_started(&session.id)?;
    }
    let request_id = match diagnostics_context {
        Some(context) => uuid::Uuid::parse_str(&context.request_id)
            .ok()
            .filter(|id| id.get_version_num() == 4 && id.hyphenated().to_string() == context.request_id)
            .ok_or_else(|| "invalid_diagnostics_context".to_string())?,
        None => uuid::Uuid::new_v4(),
    };
    let context = crate::sidecar::client::SidecarContext {
        request_id,
        execution_id: uuid::Uuid::new_v4(),
    };
    let profile = state.session.require_dataset_profile()?;
    let csv_path = state.session.require_csv_path()?;
    let mut cancel_guard = state.register_step_cancel(&step_id);
    {
        let db = state.db()?;
        db.update_step_status(&step_id, "running")
            .map_err(|e| format!("Gagal update step status running: {}", e))?;
    }

    let restored = if restore_input {
        let origin = match state.db()?.step_render_mode(&step_id).map_err(|error| error.to_string())?.as_deref() {
            Some("template") => ScriptOrigin::Template,
            Some("ai") => ScriptOrigin::Ai,
            _ if step_type == "load_data" => ScriptOrigin::System,
            _ => ScriptOrigin::User,
        };
        let provider_used = match origin {
            ScriptOrigin::Template => "template",
            ScriptOrigin::Ai => "ai",
            ScriptOrigin::System => "system",
            ScriptOrigin::User => "user",
        };
        Some(PreparedStep { script: previous_script.clone(), explanation: None, provider_used: provider_used.into(), origin, parameters: None })
    } else {
        None
    };
    let generation_snapshot = state
        .db()?
        .snapshot_step_generation(&step_id)
        .map_err(|error| error.to_string())?;
    let prepared = cancel_guard
        .run_cancellable(prepare_phase(
            track_usage,
            &state,
            &step_id,
            &step_type,
            &profile,
            restore_input,
            restored,
        ))
        .await;
    let (prepared, step_params) = match prepared {
        None => {
            if let Some(snapshot) = &generation_snapshot {
                state
                    .db()?
                    .restore_step_generation(&step_id, snapshot)
                    .map_err(|error| {
                        format!("Gagal memulihkan skrip step setelah dibatalkan: {error}")
                    })?;
            }
            restore_step_status_after_cancel(&state, &step_id, &previous_status)?;
            return Ok((cancelled_step_result(previous_script, "user".into(), None, None, None), None));
        }
        Some(Ok(prepared)) => prepared,
        Some(Err(error)) => {
            if let Err(db_error) = state.db()?.update_step_status(&step_id, "failed") {
                eprintln!("[execution] Warning: Failed to update step status to failed: {db_error}");
            }
            if !is_repairable_prepare_error(&error) {
                return Err(error);
            }
            if let Err(db_error) = state
                .db()?
                .save_step_last_error(&step_id, &truncate_text_bytes(&error, STDERR_TAIL_MAX_BYTES))
            {
                eprintln!("[execution] Warning: Failed to save step last error: {db_error}");
            }
            let origin = match state
                .db()?
                .step_render_mode(&step_id)
                .map_err(|db_error| db_error.to_string())?
                .as_deref()
            {
                Some("template") => ScriptOrigin::Template,
                Some("ai") => ScriptOrigin::Ai,
                _ if step_type == "load_data" => ScriptOrigin::System,
                _ => ScriptOrigin::User,
            };
            return Ok((prepare_failure_result(error, previous_script, origin), None));
        }
    };
    let PreparedStep { script, explanation, provider_used, origin, parameters: _ } = prepared;

    emit_script_ready(&script)?;

    cancel_guard.set_kernel_active(true);
    if cancel_guard.is_cancelled() {
        cancel_guard.set_kernel_active(false);
        if let Some(snapshot) = &generation_snapshot {
            state
                .db()?
                .restore_step_generation(&step_id, snapshot)
                .map_err(|error| {
                    format!("Gagal memulihkan skrip step setelah dibatalkan: {error}")
                })?;
        }
        restore_step_status_after_cancel(&state, &step_id, &previous_status)?;
        return Ok((cancelled_step_result(previous_script, provider_used, explanation, None, None), None));
    }
    let exec_res = if restore_input {
        rerun::execute(&state, &cancel_guard, &session.id, &steps, step.step_order, &step_type, &script, &context).await
    } else {
        execute_step_script(&state, &cancel_guard, &step_type, &script, &csv_path, &context).await
    };
    cancel_guard.set_kernel_active(false);
    let mut exec_raw = match exec_res {
        Ok(raw) => raw,
        Err(e) => {
            if cancel_guard.is_cancelled() {
                restore_step_status_after_cancel(&state, &step_id, &previous_status)?;
                return Ok((cancelled_step_result(script, provider_used, explanation, None, Some("interrupted".into())), None));
            }
            crate::diagnostics::record_failure(crate::diagnostics::models::Operation::StepExecution, crate::diagnostics::models::Stage::Transport, Some(context.request_id), Some(context.execution_id));
            let terminal_event = crate::diagnostics::models::DiagnosticsUiEvent {
                schema_version: 1,
                event_id: uuid::Uuid::new_v4().to_string(),
                request_id: context.request_id.to_string(),
                execution_id: Some(context.execution_id.to_string()),
                origin_window_id: "main".to_string(),
                operation: crate::diagnostics::models::Operation::StepExecution,
                phase: crate::diagnostics::models::UiPhase::Terminal,
                outcome: crate::diagnostics::models::Outcome::Failed,
                error_code: Some(crate::diagnostics::models::ErrorCode::Unknown),
                provider: None,
                incident_key: None,
                fallback_used: None,
                cause_category: Some(crate::diagnostics::models::CauseCategory::Unknown),
            };
            emit_terminal(&terminal_event);
            let db = state.db()?;
            if let Err(db_err) = db.update_step_status(&step_id, "failed") {
                eprintln!("[execution] Warning: Failed to update step status to failed: {}", db_err);
            }
            return Ok((StepResult {
                success: false,
                stdout: String::new(),
                stderr: format!("Eksekusi step/training gagal: {}", e),
                output_csv_path: None,
                new_profile: None,
                execution_time_ms: 0,
                generated_script: script,
                provider_used,
                allow_automatic_repair: !restore_input && origin != ScriptOrigin::Template,
                downstream_invalidated: false,
                explanation,
                parameters: None,
                metrics: None,
                plots: None,
                execution_output: None,
                rollback: None,
                error_code: None,
                recovery_action: None,
                kernel_action: None,
                model_comparison: None,
                runtime_summary: None,
            }, None));
        }
    };

    let kernel_cancelled = exec_raw.get("error_code").and_then(serde_json::Value::as_str)
        == Some(EXECUTION_CANCELLED_CODE)
        || cancel_guard.is_cancelled();
    if kernel_cancelled {
        restore_step_status_after_cancel(&state, &step_id, &previous_status)?;
        let mut result = map_sidecar_execution_result(
            &exec_raw,
            false,
            script,
            provider_used,
            origin,
            explanation,
            None,
        );
        result.error_code = Some(EXECUTION_CANCELLED_CODE.to_string());
        result.recovery_action = None;
        result.allow_automatic_repair = false;
        result.downstream_invalidated = false;
        return Ok((result, None));
    }

    let success = step_execution_succeeded(&exec_raw);
    let step_params = reconcile_executed_parameters(&state, &step_id, &script, success, &exec_raw, step_params).await?;

    if !success {
        crate::diagnostics::record_failure(crate::diagnostics::models::Operation::StepExecution, crate::diagnostics::models::Stage::Execution, Some(context.request_id), Some(context.execution_id));
    }
    process_execution_metrics(&state, &mut exec_raw, &step_id, &step_type, success);
    let skip_learning = restore_input || origin == ScriptOrigin::Template;

    let mut result = map_sidecar_execution_result(
        &exec_raw,
        success,
        script,
        provider_used,
        origin,
        explanation,
        step_params,
    );
    result.downstream_invalidated = restore_input && success;
    if restore_input {
        result.allow_automatic_repair = false;
    }

    if let Err(persist_error) = persist_step_runtime_state(&*state.db()?, &step_id, success, &exec_raw, &result.stderr) {
        eprintln!("[execution] Warning: Failed to persist runtime state: {persist_error}");
    }

    let terminal_event = crate::diagnostics::models::DiagnosticsUiEvent {
        schema_version: 1,
        event_id: uuid::Uuid::new_v4().to_string(),
        request_id: context.request_id.to_string(),
        execution_id: Some(context.execution_id.to_string()),
        origin_window_id: "main".to_string(),
        operation: crate::diagnostics::models::Operation::StepExecution,
        phase: crate::diagnostics::models::UiPhase::Terminal,
        outcome: if success {
            crate::diagnostics::models::Outcome::Success
        } else {
            crate::diagnostics::models::Outcome::Failed
        },
        error_code: if success {
            None
        } else if result.error_code.as_deref() == Some("EXECUTION_TIMEOUT") {
            Some(crate::diagnostics::models::ErrorCode::Timeout)
        } else {
            Some(crate::diagnostics::models::ErrorCode::Unknown)
        },
        provider: None,
        incident_key: None,
        fallback_used: None,
        cause_category: if success {
            None
        } else if result.error_code.as_deref() == Some("EXECUTION_TIMEOUT") {
            Some(crate::diagnostics::models::CauseCategory::Timeout)
        } else {
            Some(crate::diagnostics::models::CauseCategory::Unknown)
        },
    };
    emit_terminal(&terminal_event);

    state.session.update_after_step(result.new_profile.clone(), result.output_csv_path.clone())?;

    Ok((result, Some((success, skip_learning))))
}

#[tauri::command]
pub async fn cmd_run_step(
    step_id: String,
    step_type: String,
    app: AppHandle,
    state: State<'_, AppState>,
    diagnostics_context: Option<StepDiagnosticsContext>,
) -> Result<StepResult, String> {
    let emit_step_id = step_id.clone();
    let (result, record) = run_step_core(
        &state,
        step_id.clone(),
        step_type.clone(),
        diagnostics_context,
        |input, output| {
            state.session.track_usage_and_emit(&app, input, output);
        },
        |script| {
            app.emit("step:script_ready", &serde_json::json!({
                "step_id": emit_step_id,
                "script": script,
            })).map_err(|e| e.to_string())
        },
        |event| crate::diagnostics::ui_event::emit_diagnostics_ui(&app, event),
    ).await?;
    if let Some((success, skip_learning)) = record {
        record_step_outcomes_and_memory(
            &app,
            &state,
            &step_id,
            &step_type,
            &result.generated_script,
            &result.stderr,
            success,
            skip_learning,
        ).await;
    }
    Ok(result)
}

#[tauri::command]
pub async fn cmd_cancel_step_execution(
    step_id: String,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let (signalled, kernel_active, active_session_id) = state.cancel_step(&step_id);
    let mut kernel_interrupted = false;
    let mut interrupt_error = None;
    if kernel_active {
        let target = active_session_id.or_else(|| {
            state
                .session
                .get_python_session_id()
                .ok()
                .flatten()
        });
        if let Some(session_id) = target {
            match state.python_client.interrupt_session(&session_id).await {
                Ok(response) => {
                    kernel_interrupted = response
                        .get("cancelled")
                        .and_then(serde_json::Value::as_bool)
                        .unwrap_or(false)
                        || response.get("error_code").and_then(serde_json::Value::as_str)
                            == Some(EXECUTION_CANCELLED_CODE);
                }
                Err(error) => interrupt_error = Some(error.to_string()),
            }
        }
    }
    Ok(serde_json::json!({
        "step_id": step_id,
        "signalled": signalled,
        "kernel_interrupted": kernel_interrupted,
        "interrupt_error": interrupt_error,
    }))
}

#[tauri::command]
pub async fn cmd_get_session_preview(
    limit: Option<usize>,
    offset: Option<usize>,
    file_path: Option<String>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    if let Some(session_id) = state.session.get_python_session_id()? {
        if let Ok(preview) = state
            .python_client
            .get_session_preview(&session_id, limit, offset)
            .await
        {
            if preview.get("data").is_some_and(serde_json::Value::is_array) {
                return Ok(preview);
            }
        }
    }

    let csv_path = match file_path {
        Some(path) => path,
        None => state.session.require_csv_path()?,
    };
    state.python_client
        .preview_file(&csv_path, limit, offset)
        .await
        .map_err(|e| format!("Gagal membaca preview file: {}", e))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prepare_error_classification_repairs_code_and_parameter_failures_only() {
        assert!(is_repairable_prepare_error(
            "Parameter 'extra_drop': nilai kosong atau tidak cocok dengan tipe 'string' (nilai: \"\")"
        ));
        assert!(is_repairable_prepare_error("Kandidat parameter harus berupa daftar"));
        assert!(is_repairable_prepare_error(
            "Validasi skrip AI gagal setelah 5x percobaan ulang: globals()"
        ));
        assert!(!is_repairable_prepare_error("AI error: 401 unauthorized"));
        assert!(!is_repairable_prepare_error("Validasi skrip AI gagal: sidecar unreachable"));
        assert!(!is_repairable_prepare_error(
            "EXECUTION_CANCELLED: Step dibatalkan oleh pengguna."
        ));
    }

    #[test]
    fn repairable_prepare_failure_result_allows_repair_except_template() {
        let ai = prepare_failure_result(
            "Parameter 'x': salah".into(),
            "old()".into(),
            ScriptOrigin::Ai,
        );
        assert!(!ai.success);
        assert!(ai.allow_automatic_repair);
        assert_eq!(ai.stderr, "Parameter 'x': salah");
        assert_eq!(ai.generated_script, "old()");
        assert_eq!(ai.provider_used, "ai");

        let template = prepare_failure_result(
            "Parameter 'x': salah".into(),
            "template()".into(),
            ScriptOrigin::Template,
        );
        assert!(!template.allow_automatic_repair);
        assert_eq!(template.provider_used, "template");
    }

    #[test]
    fn run_rejects_invalid_candidates_but_allows_missing_candidates() {
        let parsed = parse_code_response(r#"{"code":"pass","parameters":[{"key":"max_depth","label":"Depth","description":"","param_type":"number","value":"6","default":6}]}"#);
        let error = run_parameter_candidates("training", parsed.parameters.clone(), parsed.parameter_error.clone()).unwrap_err();
        assert!(error.contains("max_depth"));
        assert!(run_parameter_candidates("plot_residuals", parsed.parameters, parsed.parameter_error).unwrap().is_none());

        let malformed = parse_code_response(r#"{"code":"pass","parameters":[{"key":"max_depth"}]}"#);
        assert!(run_parameter_candidates("training", malformed.parameters, malformed.parameter_error).unwrap_err().contains("max_depth"));
        assert!(run_parameter_candidates("training", None, None).unwrap().is_none());
        assert!(run_parameter_candidates("training", Some(vec![]), None).unwrap().is_none());
    }

    #[test]
    fn metrics_alone_do_not_confirm_execution() {
        assert!(!step_execution_succeeded(&serde_json::json!({"metrics": {}})));
        assert!(!step_execution_succeeded(&serde_json::json!({"success": false, "metrics": {}})));
        assert!(step_execution_succeeded(&serde_json::json!({"success": true})));
    }
    use crate::ai::dataset_access::test_support::{profile_with_sample_sentinel, SAMPLE_SENTINEL};

    #[test]
    fn structure_only_run_step_prompt_omits_sample_rows() {
        let profile = profile_with_sample_sentinel();
        let structure = build_run_step_user_prompt(
            DatasetAccessMode::StructureOnly,
            &profile,
            "training",
            "target",
            "Belum ada step sebelumnya.",
            "",
            "",
            "",
        )
        .expect("structure prompt");
        let sample = build_run_step_user_prompt(
            DatasetAccessMode::SampleData,
            &profile,
            "training",
            "target",
            "Belum ada step sebelumnya.",
            "",
            "",
            "",
        )
        .expect("sample prompt");

        assert!(!structure.contains(SAMPLE_SENTINEL));
        assert!(sample.contains(SAMPLE_SENTINEL));
    }

    #[test]
    fn test_extract_metrics_from_stdout() {
        let stdout = "Accuracy: 0.9200\nPrecision (weighted): 0.9100\nRecall (weighted): 0.9200\nF1-Score (weighted): 0.9500\n";
        let metrics = extract_metrics_from_stdout(stdout).unwrap();
        assert_eq!(metrics["accuracy"], 0.92);
        assert_eq!(metrics["precision"], 0.91);
        assert_eq!(metrics["recall"], 0.92);
        assert_eq!(metrics["f1"], 0.95);
        // Kunci yang dibaca quality gate harus terisi dari stdout nyata, bukan JSON uji.
        assert_eq!(metrics["f1_weighted"], 0.95);
    }

    #[test]
    fn macro_f1_is_not_published_as_weighted_f1() {
        let metrics = extract_metrics_from_stdout("F1 (macro): 0.8100\n").unwrap();

        assert_eq!(metrics["f1"], 0.81);
        assert_eq!(metrics["f1_macro"], 0.81);
        assert!(
            metrics.get("f1_weighted").is_none(),
            "F1 macro tidak boleh dipakai quality gate f1_weighted"
        );
    }

    #[test]
    fn parses_uniform_evaluation_contract_without_metric_contamination() {
        let stdout = r#"Accuracy: 0.9000
Precision (macro): 0.8100
Recall (macro): 0.8200
F1-Macro: 0.8150
Precision (weighted): 0.9100
Recall (weighted): 0.9000
F1-Score (weighted): 0.9050
Precision (per class): {"0": 0.9, "1": 0.72}
Recall (per class): {"0": 0.95, "1": 0.69}
F1 (per class): {"0": 0.9243, "1": 0.7048}
PR-AUC: {"0": 0.95, "1": 0.82, "macro": 0.885, "weighted": 0.93}
Confusion Matrix: [[90, 5], [6, 14]]
"#;
        let metrics = extract_metrics_from_stdout(stdout).unwrap();

        assert_eq!(metrics["accuracy"], 0.9);
        assert_eq!(metrics["precision_macro"], 0.81);
        assert_eq!(metrics["recall_macro"], 0.82);
        assert_eq!(metrics["f1_macro"], 0.815);
        assert_eq!(metrics["precision"], 0.91);
        assert_eq!(metrics["recall"], 0.9);
        assert_eq!(metrics["f1"], 0.905);
        assert_eq!(metrics["f1_weighted"], 0.905);
        assert_eq!(metrics["precision_per_class"]["1"], 0.72);
        assert_eq!(metrics["recall_per_class"]["1"], 0.69);
        assert_eq!(metrics["f1_per_class"]["0"], 0.9243);
        assert_eq!(metrics["pr_auc"]["macro"], 0.885);
        assert_eq!(metrics["pr_auc"]["1"], 0.82);
        assert_eq!(metrics["confusion_matrix"], serde_json::json!([[90, 5], [6, 14]]));
    }

    #[test]
    fn parses_scalar_pr_auc_and_numpy_confusion_matrix() {
        let stdout = "PR-AUC: 0.8400\nConfusion Matrix:\n[[ 8  2]\n [ 1  5]]\n";
        let metrics = extract_metrics_from_stdout(stdout).unwrap();

        assert_eq!(metrics["pr_auc"], 0.84);
        assert_eq!(metrics["confusion_matrix"], serde_json::json!([[8, 2], [1, 5]]));
    }

    #[test]
    fn weighted_f1_does_not_overwrite_existing_macro_f1() {
        let metrics =
            extract_metrics_from_stdout("F1-Macro: 0.8100\nF1-Score (weighted): 0.9500\n").unwrap();

        assert_eq!(metrics["f1_macro"], 0.81);
        assert_eq!(metrics["f1_weighted"], 0.95);
    }

    #[test]
    fn f1_variants_without_averaging_label_are_read_as_weighted() {
        // Grup `([^\)]*)` opsional: baris tanpa label tidak boleh panik.
        let plain = extract_metrics_from_stdout("F1: 0.7000\n").unwrap();
        assert_eq!(plain["f1"], 0.7);
        assert_eq!(plain["f1_weighted"], 0.7);

        let dashed = extract_metrics_from_stdout("F1-Score: 0.9100\n").unwrap();
        assert_eq!(dashed["f1"], 0.91);
        assert_eq!(dashed["f1_weighted"], 0.91);

        let snake = extract_metrics_from_stdout("f1_weighted: 0.8800\n").unwrap();
        assert_eq!(snake["f1_weighted"], 0.88);
    }

    #[test]
    fn weighted_label_wins_over_earlier_macro_line() {
        let metrics =
            extract_metrics_from_stdout("F1 (macro): 0.8100\nF1 (weighted): 0.8800\n").unwrap();

        assert_eq!(metrics["f1_weighted"], 0.88);
    }

    #[test]
    fn parses_dummy_baseline_macro_f1_artifact() {
        let metrics = extract_metrics_from_stdout(
            "F1-Macro: 0.7000\nBaseline F1-Macro: 0.4869\nUnique Predictions: 2\n",
        )
        .unwrap();

        assert_eq!(metrics["f1_macro"], 0.7);
        assert_eq!(metrics["baseline_score"], 0.4869);
        assert_eq!(metrics["dummy_f1_macro"], 0.4869);
        assert_eq!(metrics["baseline_metric"], "f1_macro");
        assert_eq!(metrics["baseline_strategy"], "dummy_most_frequent");
        assert_eq!(metrics["unique_predictions"], 2);
    }

    #[test]
    fn legacy_baseline_score_does_not_overwrite_explicit_dummy_baseline() {
        let explicit_first = extract_metrics_from_stdout(
            "Dummy F1-Macro: 0.4869\nBaseline Score: 0.1000\n",
        )
        .unwrap();
        assert_eq!(explicit_first["baseline_score"], 0.4869);
        assert_eq!(explicit_first["baseline_metric"], "f1_macro");

        let legacy_first = extract_metrics_from_stdout(
            "Baseline Score: 0.1000\nBaseline F1-Macro: 0.4869\n",
        )
        .unwrap();
        assert_eq!(legacy_first["baseline_score"], 0.4869);
        assert_eq!(legacy_first["dummy_f1_macro"], 0.4869);
    }

    #[test]
    fn maps_structured_jupyter_failure_for_stepcard_recovery() {
        let raw = serde_json::json!({
            "success": false,
            "stderr": "Step exceeded its execution limit.",
            "execution_time_ms": 90000,
            "execution_output": {"diagnostics": {"states": ["busy", "idle"]}},
            "rollback": {"df_restored": true, "artifacts_restored": true},
            "error_code": "EXECUTION_TIMEOUT",
            "recovery_action": "retry"
        });

        let result = map_sidecar_execution_result(
            &raw,
            false,
            "df['x'] = 1".to_string(),
            "system".to_string(),
            ScriptOrigin::System,
            None,
            None,
        );

        assert!(!result.success);
        assert_eq!(result.error_code.as_deref(), Some("EXECUTION_TIMEOUT"));
        assert_eq!(result.recovery_action.as_deref(), Some("retry"));
        assert_eq!(result.rollback, Some(serde_json::json!({"df_restored": true, "artifacts_restored": true})));
        assert_eq!(result.execution_output, Some(serde_json::json!({"diagnostics": {"states": ["busy", "idle"]}})));
    }

    fn runtime_profile(shape: Vec<i64>, columns: &[&str], dtypes: serde_json::Value, missing_ratio: serde_json::Value) -> DatasetProfile {
        DatasetProfile {
            shape,
            columns: columns.iter().map(|column| column.to_string()).collect(),
            dtypes,
            missing_values: serde_json::json!({}),
            missing_ratio,
            numeric_cols: vec![],
            categorical_cols: vec![],
            text_cols: vec![],
            unique_counts: serde_json::json!({}),
            sample: serde_json::json!([]),
            problem_type: Some("classification".into()),
            target_candidates: vec!["target".into()],
        }
    }

    #[test]
    fn runtime_delta_reports_shape_columns_dtype_and_missing_changes() {
        let profile = runtime_profile(
            vec![1000, 2],
            &["a", "b"],
            serde_json::json!({"a": "int64", "b": "object"}),
            serde_json::json!({"a": 0.0, "b": 0.2}),
        );
        let summary = serde_json::json!({
            "shape": [990, 3],
            "columns": ["a", "c", "total"],
            "dtypes": {"a": "float64", "c": "int64", "total": "float64"},
            "missing_ratio": {"a": 0.5, "c": 0.05},
            "estimated": false,
        });

        let text = build_runtime_state(&profile, &[summary]);

        assert!(text.contains("1000 -> 990 baris, 2 -> 3 kolom"), "{text}");
        assert!(text.contains("Kolom baru: c, total"), "{text}");
        assert!(text.contains("Kolom hilang: b"), "{text}");
        assert!(text.contains("Dtype berubah: a (int64 -> float64)"), "{text}");
        assert!(text.contains("Missing berubah: a 0.00 -> 0.50"), "{text}");
    }

    #[test]
    fn runtime_delta_compares_latest_summary_with_previous_success() {
        let profile = runtime_profile(
            vec![1000, 2],
            &["a", "b"],
            serde_json::json!({"a": "int64", "b": "int64"}),
            serde_json::json!({}),
        );
        let first = serde_json::json!({
            "shape": [1000, 3],
            "columns": ["a", "b", "c"],
            "dtypes": {"a": "int64", "b": "int64", "c": "int64"},
            "missing_ratio": {},
        });
        let second = serde_json::json!({
            "shape": [1000, 2],
            "columns": ["a", "b"],
            "dtypes": {"a": "int64", "b": "int64"},
            "missing_ratio": {},
        });

        let text = build_runtime_state(&profile, &[first, second]);

        assert!(text.contains("Perubahan sejak step sukses terakhir"), "{text}");
        assert!(text.contains("Kolom hilang: c"), "{text}");
        assert!(!text.contains("Perubahan sejak profil awal"), "{text}");
    }

    #[test]
    fn runtime_delta_is_empty_without_history_and_marks_estimated() {
        let profile = runtime_profile(vec![10, 1], &["a"], serde_json::json!({"a": "int64"}), serde_json::json!({}));
        assert_eq!(build_runtime_state(&profile, &[]), "");

        let estimated = serde_json::json!({
            "shape": [2000000, 1],
            "columns": ["a"],
            "dtypes": {"a": "int64"},
            "missing_ratio": {},
            "estimated": true,
        });
        let text = build_runtime_state(&profile, &[estimated]);
        assert!(text.contains("estimated=true"), "{text}");
    }

    #[test]
    fn runtime_delta_tolerates_missing_optional_keys() {
        let profile = runtime_profile(vec![5, 1], &["a"], serde_json::json!({"a": "int64"}), serde_json::json!({"a": 0.0}));
        // Python omits `estimated` when false and may omit n_unique/dtypes/missing_ratio keys.
        let summary = serde_json::json!({"shape": [5, 1], "columns": ["a"]});

        let text = build_runtime_state(&profile, &[summary]);

        assert!(text.contains("Shape aktual: 5 baris x 1 kolom"), "{text}");
        assert!(!text.contains("estimated=true"), "{text}");
        assert!(!text.contains("Dtype berubah"), "{text}");
        assert!(!text.contains("Missing berubah"), "{text}");
    }

    #[test]
    fn runtime_delta_caps_lines_and_bytes() {
        let lines = clamp_runtime_state((0..100).map(|index| format!("baris {index}")).collect());
        assert!(lines.lines().count() <= RUNTIME_DELTA_MAX_LINES, "{}", lines.lines().count());
        assert!(lines.ends_with(RUNTIME_DELTA_TRUNCATED));

        let huge = clamp_runtime_state(vec!["x".repeat(10_000)]);
        assert!(huge.len() <= RUNTIME_DELTA_MAX_BYTES, "{}", huge.len());
    }

    #[test]
    fn stderr_tail_keeps_last_three_non_empty_lines_and_caps_bytes() {
        assert_eq!(stderr_tail("Traceback\n\nline1\nline2\nline3\nValueError: boom\n"), "line2\nline3\nValueError: boom");
        assert_eq!(stderr_tail("a\nb\nc\nd\n"), "b\nc\nd");
        let huge = stderr_tail(&format!("start\n{}\n", "x".repeat(10_000)));
        assert!(huge.len() <= STDERR_TAIL_MAX_BYTES, "{}", huge.len());
    }

    #[test]
    fn runtime_summary_saved_only_on_success_and_last_error_on_failure() -> rusqlite::Result<()> {
        use crate::db::Database;

        let db = Database::open(std::path::Path::new(":memory:"))?;
        db.conn.execute("INSERT INTO pipeline_steps (id) VALUES ('step')", [])?;

        persist_step_runtime_state(
            &db,
            "step",
            true,
            &serde_json::json!({"runtime_summary": {"shape": [4, 2]}}),
            "stderr should be ignored on success",
        )?;
        assert_eq!(
            db.get_step_runtime_summary("step")?,
            Some(serde_json::json!({"shape": [4, 2]}))
        );
        assert_eq!(db.get_step_last_error("step")?, None);

        persist_step_runtime_state(
            &db,
            "step",
            false,
            &serde_json::json!({"runtime_summary": {"shape": [4, 2]}}),
            "Traceback\nline1\nline2\nValueError: boom\n",
        )?;
        assert_eq!(db.get_step_runtime_summary("step")?, None);
        assert_eq!(db.get_step_last_error("step")?.as_deref(), Some("line1\nline2\nValueError: boom"));
        Ok(())
    }

    #[test]
    fn run_step_prompt_renders_runtime_state_and_stays_valid_without_it() {
        let profile = runtime_profile(vec![10, 2], &["a", "b"], serde_json::json!({"a": "int64", "b": "int64"}), serde_json::json!({}));

        let with_state = build_run_step_user_prompt(
            DatasetAccessMode::SampleData,
            &profile,
            "scaling",
            "target",
            "Belum ada step sebelumnya.",
            "",
            "Actual runtime dataset state:\nShape aktual: 9 baris x 3 kolom",
            "",
        )
        .expect("prompt with runtime state");
        assert!(with_state.contains("Shape aktual: 9 baris x 3 kolom"));
        assert!(!with_state.contains("{{runtime_state}}"));

        let without_state = build_run_step_user_prompt(
            DatasetAccessMode::SampleData,
            &profile,
            "scaling",
            "target",
            "Belum ada step sebelumnya.",
            "",
            "",
            "",
        )
        .expect("prompt without runtime state");
        assert!(!without_state.contains("{{runtime_state}}"));
        assert!(without_state.contains("Dataset profile:"));
        assert!(!without_state.contains("Transformasi label target AKTIF"));
    }

    #[test]
    fn run_step_prompt_embeds_label_transform_instruction_only_when_provided() {
        let profile = runtime_profile(vec![10, 3], &["review", "rating", "target"], serde_json::json!({}), serde_json::json!({}));
        let transform = crate::models::LabelTransform {
            transform_type: "binary_threshold".into(),
            column: "rating".into(),
            threshold: Some(4.0),
            operator: Some(">=".into()),
            label_true: Some("positif".into()),
            label_false: Some("negatif".into()),
            classes: Some(vec!["positif".into(), "negatif".into()]),
            rule_summary: Some("rating >= 4 -> positif".into()),
            source_kind: Some("numeric".into()),
            fallback_label: None,
            weak_label: Some(false),
        };
        let instruction = super::super::planning_prompts::build_label_transform_instruction(
            &profile,
            &["target".into()],
            Some(&transform),
        );
        let prompt = build_run_step_user_prompt(
            DatasetAccessMode::SampleData,
            &profile,
            "data_labeling",
            "target",
            "Belum ada step sebelumnya.",
            "",
            "",
            &instruction,
        )
        .expect("prompt with label transform");

        assert!(prompt.contains("binary_threshold"), "{prompt}");
        assert!(prompt.contains("rating"), "{prompt}");
        assert!(prompt.contains("positif, negatif"), "{prompt}");
        assert!(prompt.contains("pemetaan biner: positif bila nilai >= 4, selain itu negatif"), "{prompt}");
        assert!(prompt.contains("rating >= 4 -> positif"), "{prompt}");
        assert!(!prompt.contains("{{label_transform_instruction}}"));
    }
}

#[tauri::command]
pub async fn cmd_reset_session_kernel(
    state: State<'_, AppState>,
) -> Result<(), String> {
    let _operation = state.workspace_operation()?;
    if let Ok(Some(sid)) = state.session.get_python_session_id() {
        state
            .python_client
            .reset_session_kernel(&sid)
            .await
            .map_err(|error| format!("Gagal reset kernel session: {error}"))?;
    }
    Ok(())
}
