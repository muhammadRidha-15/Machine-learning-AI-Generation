// filepath: src/commands/pipeline/planning_prompts.rs

use crate::ai::dataset_access::{column_advisor_json_for_prompt, DatasetAccessMode};
use crate::ai::prompt_engine::render_prompt;
use crate::models::{ColumnAdvisorResult, DatasetProfile, RawPlannedStep};

pub(crate) struct PlanningStrategy<'a> {
    pub(crate) algorithm: &'a str,
    pub(crate) mode: &'a str,
    pub(crate) candidates: &'a str,
}

/// Konteks bersama untuk prompt planner dua tahap (struktur + metode).
pub(crate) struct PlanningPromptContext<'a> {
    pub(crate) profile: &'a DatasetProfile,
    pub(crate) resolved_targets: &'a [String],
    pub(crate) user_objective: &'a str,
    pub(crate) strategy: &'a PlanningStrategy<'a>,
    pub(crate) dataset_access_mode: DatasetAccessMode,
    pub(crate) label_transform_instruction: &'a str,
    pub(crate) step_catalog_index: &'a str,
    pub(crate) step_list: &'a [RawPlannedStep],
    pub(crate) column_advisor: &'a [ColumnAdvisorResult],
    pub(crate) available_libraries: &'a str,
}

pub(crate) fn build_label_transform_instruction(
    profile: &DatasetProfile,
    resolved_targets: &[String],
    transform: Option<&crate::models::LabelTransform>,
) -> String {
    let target_exists = resolved_targets
        .first()
        .is_some_and(|target| profile.columns.iter().any(|column| column == target));
    let Some(transform) = transform.filter(|value| {
        let kind = value.transform_type.trim();
        !kind.is_empty() && !kind.eq_ignore_ascii_case("none")
    }) else {
        return format!(
            "Tidak ada transformasi label target aktif (target_column_exists: {target_exists}). JANGAN usulkan `data_labeling` bila kolom target sudah ada dan siap dipakai."
        );
    };

    let mut lines = vec![
        format!("Transformasi label target AKTIF (target_column_exists: {target_exists})."),
        format!(
            "- transform_type: {}",
            transform.transform_type.trim()
        ),
        format!("- kolom sumber/kolom transformasi: {}", transform.column.trim()),
    ];
    if let Some(classes) = transform.classes.as_ref().filter(|items| !items.is_empty()) {
        lines.push(format!("- kelas target yang disepakati: {}", classes.join(", ")));
    }
    let operator = transform
        .operator
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty());
    let threshold = transform.threshold.map(|value| value.to_string());
    match (transform.label_true.as_deref(), transform.label_false.as_deref()) {
        (Some(label_true), Some(label_false)) => lines.push(format!(
            "- pemetaan biner: {} bila nilai {} {}, selain itu {}",
            label_true.trim(),
            operator.unwrap_or(">="),
            threshold.as_deref().unwrap_or("-"),
            label_false.trim()
        )),
        (label_true, label_false) => {
            if let Some(operator) = operator {
                lines.push(format!("- operator perbandingan: {operator}"));
            }
            if let Some(threshold) = threshold {
                lines.push(format!("- threshold: {threshold}"));
            }
            if let Some(label_true) = label_true.filter(|value| !value.trim().is_empty()) {
                lines.push(format!("- label bila aturan terpenuhi: {}", label_true.trim()));
            }
            if let Some(label_false) = label_false.filter(|value| !value.trim().is_empty()) {
                lines.push(format!(
                    "- label bila aturan tidak terpenuhi: {}",
                    label_false.trim()
                ));
            }
        }
    }
    if let Some(source_kind) = transform.source_kind.as_deref().filter(|value| !value.trim().is_empty()) {
        lines.push(format!("- source_kind: {}", source_kind.trim()));
    }
    if let Some(fallback_label) = transform.fallback_label.as_deref().filter(|value| !value.trim().is_empty()) {
        lines.push(format!("- fallback_label eksplisit: {}", fallback_label.trim()));
    }
    if let Some(weak_label) = transform.weak_label {
        lines.push(format!(
            "- weak_label: {}",
            if weak_label { "true (wajib tandai label_weak)" } else { "false" }
        ));
    }
    if let Some(summary) = transform.rule_summary.as_deref().filter(|value| !value.trim().is_empty()) {
        lines.push(format!("- ringkasan aturan: {}", summary.trim()));
    }
    lines.push(
        "WAJIB usulkan step `data_labeling` pada zona `pre_split` (setelah `text_cleaning`, sebelum `split_data`) untuk membuat/memperbarui kolom target tersebut."
            .to_string(),
    );
    lines.join("\n")
}

fn target_columns_text(resolved_targets: &[String]) -> String {
    if resolved_targets.is_empty() {
        "none (whole data analysis)".to_string()
    } else {
        resolved_targets.join(", ")
    }
}

fn effective_objective(user_objective: &str, resolved_targets: &[String]) -> String {
    if user_objective.trim().is_empty() {
        if resolved_targets.is_empty() {
            "Analisis dataset dan bangun model Machine Learning yang optimal.".to_string()
        } else {
            format!("Prediksi target kolom: {}", resolved_targets.join(", "))
        }
    } else {
        user_objective.to_string()
    }
}

pub(crate) fn build_step_a_prompts(
    context: &PlanningPromptContext<'_>,
) -> Result<(String, String), String> {
    let profile = context
        .dataset_access_mode
        .profile_for_prompt(context.profile);
    let strategy = context.strategy;

    let profile_summary = serde_json::json!({
        "num_rows": profile.shape.get(0).copied().unwrap_or(0),
        "num_columns": profile.shape.get(1).copied().unwrap_or(0),
        "column_names": profile.columns.clone(),
        "excluded_target_columns": context.resolved_targets.to_vec(),
        "numeric_columns_count": profile.numeric_cols.len(),
        "categorical_columns_count": profile.categorical_cols.len(),
        "text_columns_count": profile.text_cols.len(),
        "text_cols": profile.text_cols.clone(),
        "problem_type": profile.problem_type.as_deref().unwrap_or("classification"),
        "has_missing_values": profile.missing_values.as_object().map_or(false, |m| !m.is_empty()),
    });

    let system_prompt = render_prompt("pipeline/plan-pipeline-steps.system.md", &[])?;
    let user_prompt = render_prompt(
        "pipeline/plan-pipeline-steps.user.md",
        &[
            ("dataset_profile_summary", serde_json::to_string_pretty(&profile_summary).unwrap_or_default()),
            ("objective", effective_objective(context.user_objective, context.resolved_targets)),
            ("target_columns", target_columns_text(context.resolved_targets)),
            ("training_mode", strategy.mode.to_string()),
            ("algorithm", strategy.algorithm.to_string()),
            ("multi_model_candidates", strategy.candidates.to_string()),
            ("step_catalog_index", context.step_catalog_index.to_string()),
            ("label_transform_instruction", context.label_transform_instruction.to_string()),
        ],
    )?;

    Ok((system_prompt, user_prompt))
}

pub(crate) fn build_step_b_prompts(
    context: &PlanningPromptContext<'_>,
) -> Result<(String, String), String> {
    let profile = context
        .dataset_access_mode
        .profile_for_prompt(context.profile);
    let strategy = context.strategy;

    let guide_path = std::path::Path::new("ai-reference/preprocessing/method-selection-guide.md");
    let skill_reference = std::fs::read_to_string(guide_path)
        .unwrap_or_else(|_| "Master guide not found.".to_string());

    let profile_summary = serde_json::json!({
        "num_rows": profile.shape.get(0).copied().unwrap_or(0),
        "num_columns": profile.shape.get(1).copied().unwrap_or(0),
        "column_names": profile.columns.clone(),
        "excluded_target_columns": context.resolved_targets.to_vec(),
        "column_advisor_note": "column_advisor_results tidak menyertakan kolom target (excluded_target_columns); selisih jumlah kolom advisor vs column_names karena target dikecualikan adalah normal.",
        "text_columns_count": profile.text_cols.len(),
        "text_cols": profile.text_cols.clone(),
        "problem_type": profile.problem_type.as_deref().unwrap_or("classification"),
    });

    let system_prompt = render_prompt(
        "pipeline/plan-pipeline-methods.system.md",
        &[
            ("skill_reference", skill_reference),
            ("available_libraries", context.available_libraries.to_string()),
        ],
    )?;
    let user_prompt = render_prompt(
        "pipeline/plan-pipeline-methods.user.md",
        &[
            ("step_list", serde_json::to_string_pretty(&context.step_list).unwrap_or_default()),
            (
                "column_advisor_results",
                column_advisor_json_for_prompt(context.dataset_access_mode, context.column_advisor),
            ),
            ("dataset_profile_summary", serde_json::to_string_pretty(&profile_summary).unwrap_or_default()),
            ("objective", effective_objective(context.user_objective, context.resolved_targets)),
            ("algorithm", strategy.algorithm.to_string()),
            ("training_mode", strategy.mode.to_string()),
            ("target_columns", target_columns_text(context.resolved_targets)),
            ("multi_model_candidates", strategy.candidates.to_string()),
            ("label_transform_instruction", context.label_transform_instruction.to_string()),
        ],
    )?;

    Ok((system_prompt, user_prompt))
}
