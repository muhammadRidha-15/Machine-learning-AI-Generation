// filepath: src/commands/pipeline/objective.rs

use tauri::State;
use crate::state::AppState;
use crate::models::{DatasetProfile, LabelTransform, ObjectiveResult, ObjectiveSpec};
use crate::ai::dataset_access::{profile_json_for_prompt, DatasetAccessMode};
use crate::ai::parser::extract_json;
use crate::ai::prompt_engine::{render_prompt, render_step_prompt};
use crate::ai::router::TaskType;
use crate::workspace::task_registry;

const SUPPORTED_LABEL_TRANSFORM_TYPES: [&str; 4] = [
    "binary_threshold",
    "mapping",
    "keyword_rules",
    "lexicon_sentiment",
];

fn unique_trimmed_classes(classes: &[String]) -> Vec<String> {
    let mut unique: Vec<String> = Vec::new();
    for raw in classes {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        if !unique.iter().any(|existing| existing.eq_ignore_ascii_case(trimmed)) {
            unique.push(trimmed.to_string());
        }
    }
    unique
}

fn binary_threshold_classes(transform: &LabelTransform) -> Option<Vec<String>> {
    let label_true = transform.label_true.as_deref()?.trim();
    let label_false = transform.label_false.as_deref()?.trim();
    if label_true.is_empty()
        || label_false.is_empty()
        || label_true.eq_ignore_ascii_case(label_false)
    {
        return None;
    }
    Some(vec![label_true.to_string(), label_false.to_string()])
}

fn validate_label_transform(
    transform: &LabelTransform,
    profile: &DatasetProfile,
    target: &str,
    is_new_target: bool,
) -> Result<(), String> {
    let kind = transform.transform_type.trim();
    let canonical_kind = SUPPORTED_LABEL_TRANSFORM_TYPES
        .iter()
        .find(|supported| supported.eq_ignore_ascii_case(kind))
        .copied()
        .ok_or_else(|| {
            format!(
                "Transformasi label `{kind}` tidak didukung. Gunakan salah satu dari: {}",
                SUPPORTED_LABEL_TRANSFORM_TYPES.join(", ")
            )
        })?;

    let column = transform.column.trim();
    if column.is_empty() {
        return Err(format!(
            "Kolom sumber transformasi label untuk target `{target}` tidak boleh kosong"
        ));
    }
    if !profile.columns.iter().any(|existing| existing == column) {
        return Err(format!("Kolom sumber `{column}` tidak ada di dataset"));
    }

    if let Some(threshold) = transform.threshold {
        if !threshold.is_finite() {
            return Err(format!(
                "Transformasi label untuk target `{target}` membutuhkan `threshold` berupa angka valid"
            ));
        }
    }
    if let Some(raw_operator) = transform.operator.as_deref() {
        let operator = raw_operator.trim();
        if !matches!(operator, ">=" | ">" | "<=" | "<") {
            return Err(format!(
                "Operator `{raw_operator}` tidak didukung; operator yang valid: >=, >, <=, <"
            ));
        }
    }
    if let Some(raw_source_kind) = transform.source_kind.as_deref() {
        let source_kind = raw_source_kind.trim().to_ascii_lowercase();
        if !matches!(source_kind.as_str(), "numeric" | "category" | "text") {
            return Err(format!(
                "source_kind `{raw_source_kind}` tidak valid. Gunakan numeric, category, atau text"
            ));
        }
    }
    if let Some(fallback_label) = transform.fallback_label.as_deref() {
        if fallback_label.trim().is_empty() {
            return Err(format!(
                "fallback_label untuk target `{target}` harus berupa string tidak kosong"
            ));
        }
    }

    if is_new_target {
        let has_rule_summary = transform
            .rule_summary
            .as_deref()
            .is_some_and(|summary| !summary.trim().is_empty());
        if !has_rule_summary {
            return Err(format!(
                "Target baru `{target}` membutuhkan `rule_summary` pada `target_label_transform`"
            ));
        }
    }

    let classes_provided = transform
        .classes
        .as_ref()
        .is_some_and(|classes| !classes.is_empty());
    let explicit_classes = transform
        .classes
        .as_deref()
        .map(unique_trimmed_classes)
        .unwrap_or_default();

    if is_new_target {
        if canonical_kind == "binary_threshold" {
            let threshold_valid = transform
                .threshold
                .is_some_and(|threshold| threshold.is_finite());
            if !threshold_valid {
                return Err(format!(
                    "Transformasi `binary_threshold` untuk target `{target}` membutuhkan `threshold` berupa angka valid"
                ));
            }
            let has_operator = transform
                .operator
                .as_deref()
                .map(str::trim)
                .is_some_and(|value| !value.is_empty());
            if !has_operator {
                return Err(format!(
                    "Transformasi `binary_threshold` untuk target `{target}` membutuhkan `operator` (>=, >, <=, <)"
                ));
            }
        }

        let derived_classes = if explicit_classes.is_empty() && canonical_kind == "binary_threshold" {
            binary_threshold_classes(transform)
        } else {
            None
        };
        let class_count = if !explicit_classes.is_empty() {
            explicit_classes.len()
        } else {
            derived_classes.as_ref().map_or(0, Vec::len)
        };
        if class_count < 2 {
            return Err(format!(
                "Transformasi label membutuhkan minimal 2 kelas unik untuk target baru `{target}`"
            ));
        }
    } else if classes_provided && explicit_classes.len() < 2 {
        return Err(format!(
            "Transformasi label membutuhkan minimal 2 kelas unik untuk target `{target}`"
        ));
    }

    Ok(())
}

/// Validate the objective target and its label transform against the active dataset profile.
pub(crate) fn validate_objective_target(
    spec: &ObjectiveSpec,
    profile: &DatasetProfile,
) -> Result<(), String> {
    let target = spec.target_column.trim();
    if target.is_empty() {
        return Err("`target_column` tidak boleh kosong".to_string());
    }

    let target_exists = profile.columns.iter().any(|column| column == target);
    if !target_exists {
        let transform = spec.target_label_transform.as_ref().ok_or_else(|| {
            format!("Target baru `{target}` membutuhkan `target_label_transform`")
        })?;
        let kind = transform.transform_type.trim();
        if kind.is_empty() || kind.eq_ignore_ascii_case("none") {
            return Err(format!(
                "Target baru `{target}` membutuhkan `target_label_transform` dengan `transform_type` yang didukung: {}",
                SUPPORTED_LABEL_TRANSFORM_TYPES.join(", ")
            ));
        }
        return validate_label_transform(transform, profile, target, true);
    }

    if let Some(transform) = spec.target_label_transform.as_ref() {
        let kind = transform.transform_type.trim();
        if !kind.is_empty() && !kind.eq_ignore_ascii_case("none") {
            validate_label_transform(transform, profile, target, false)?;
        }
    }

    Ok(())
}

fn normalize_objective_spec(spec: &mut ObjectiveSpec) -> Result<(), String> {
    let supported = task_registry::default_candidates(None).join(", ");

    if let Some(raw) = spec.algorithm.take() {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            spec.algorithm = None;
        } else if let Some(canonical) = task_registry::canonical_algorithm_name(trimmed) {
            spec.algorithm = Some(canonical.to_string());
        } else {
            return Err(format!(
                "Algoritma '{}' tidak didukung. Pilih salah satu dari: {}.",
                trimmed, supported
            ));
        }
    }

    if let Some(candidates) = spec.multi_model_candidates.take() {
        let mut normalized: Vec<String> = Vec::new();
        for raw in candidates {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                continue;
            }
            match task_registry::canonical_algorithm_name(trimmed) {
                Some(canonical) => {
                    if !normalized.iter().any(|existing| existing.as_str() == canonical) {
                        normalized.push(canonical.to_string());
                    }
                }
                None => {
                    return Err(format!(
                        "Kandidat algoritma '{}' tidak didukung. Pilih salah satu dari: {}.",
                        trimmed, supported
                    ));
                }
            }
        }
        spec.multi_model_candidates = Some(normalized);
    }

    Ok(())
}

#[tauri::command]
pub async fn cmd_finalize_objective(
    spec: ObjectiveSpec,
    _app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let _operation = state.workspace_operation()?;
    let mut spec = spec;
    let profile = state.session.require_dataset_profile()?;
    normalize_objective_spec(&mut spec)?;
    validate_objective_target(&spec, &profile)?;
    if let Some(session) = state.session.get_current_session()? {
        state.db()?.save_session_objective(&session.id, &spec)?;
    }
    let _ = state.session.set_problem_type(spec.problem_type.clone());
    let _ = state.session.set_target_column(spec.target_column.clone());
    state.session.set_objective_spec(spec)?;
    Ok(())
}

fn build_objective_user_prompt(
    mode: DatasetAccessMode,
    profile: &crate::models::DatasetProfile,
    objective: &str,
) -> Result<String, String> {
    render_prompt(
        "pipeline/interpret-objective.user.md",
        &[
            ("profile_json", profile_json_for_prompt(mode, profile)),
            ("objective", objective.to_string()),
        ],
    )
}

#[tauri::command]
pub async fn cmd_interpret_objective(
    app: tauri::AppHandle,
    objective: String,
    state: State<'_, AppState>,
) -> Result<ObjectiveResult, String> {
    let _operation = state.workspace_operation()?;
    let profile = state.session.require_dataset_profile()?;
    let dataset_access_mode = state.session.require_dataset_access_mode()?;

    let system_prompt = render_step_prompt("pipeline/interpret-objective.system.md", "engineering", &[])?;
    let user_prompt = build_objective_user_prompt(dataset_access_mode, &profile, &objective)?;

    let router = {
        let r = state.ai_router()?;
        r.clone()
    };

    let ai_response = router.route(TaskType::DataAnalysis, &user_prompt, &system_prompt)
        .await
        .map_err(|e| format!("AI error: {}", e))?;

    state.session.track_usage_and_emit(&app, ai_response.prompt_tokens, ai_response.completion_tokens);

    let result: ObjectiveResult = extract_json(&ai_response.content)?;

    let _ = state.session.set_problem_type(result.problem_type.clone());
    if let Some(target_col) = result.target_columns.first() {
        let _ = state.session.set_target_column(target_col.clone());
    } else {
        let _ = state.session.set_target_column(String::new());
    }

    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::dataset_access::test_support::{profile_with_sample_sentinel, SAMPLE_SENTINEL};

    #[test]
    fn structure_only_objective_prompt_omits_sample_rows() {
        let profile = profile_with_sample_sentinel();
        let structure = build_objective_user_prompt(
            DatasetAccessMode::StructureOnly,
            &profile,
            "Prediksi target",
        )
        .expect("structure prompt");
        let sample = build_objective_user_prompt(
            DatasetAccessMode::SampleData,
            &profile,
            "Prediksi target",
        )
        .expect("sample prompt");

        assert!(!structure.contains(SAMPLE_SENTINEL));
        assert!(sample.contains(SAMPLE_SENTINEL));
    }

    fn spec_from(value: serde_json::Value) -> ObjectiveSpec {
        serde_json::from_value(value).expect("valid spec")
    }

    #[test]
    fn finalize_validation_rejects_removed_algorithms() {
        let mut spec = spec_from(serde_json::json!({
            "objective_text": "Prediksi",
            "problem_type": "classification",
            "target_column": "target",
            "training_mode": "single",
            "multi_model_candidates": [],
            "algorithm": "Gradient Boosting"
        }));
        let err = normalize_objective_spec(&mut spec).expect_err("harus ditolak");
        assert!(err.contains("Gradient Boosting"));
        assert!(err.contains("tidak didukung"));

        let mut spec = spec_from(serde_json::json!({
            "objective_text": "Prediksi",
            "problem_type": "classification",
            "target_column": "target",
            "training_mode": "multi",
            "multi_model_candidates": ["Random Forest", "KNN"],
            "algorithm": "Random Forest"
        }));
        let err = normalize_objective_spec(&mut spec).expect_err("kandidat KNN harus ditolak");
        assert!(err.contains("KNN"));
        assert!(err.contains("tidak didukung"));
    }

    fn objective_with_target(target: &str, transform: Option<serde_json::Value>) -> ObjectiveSpec {
        spec_from(serde_json::json!({
            "objective_text": "Klasifikasi",
            "problem_type": "binary_classification",
            "target_column": target,
            "target_label_transform": transform,
            "training_mode": "single",
            "multi_model_candidates": [],
            "algorithm": "Random Forest"
        }))
    }

    #[test]
    fn validate_objective_target_accepts_existing_target_without_or_with_none_transform() {
        let profile = profile_with_sample_sentinel();
        let without = objective_with_target("target", None);
        validate_objective_target(&without, &profile).expect("target lama tanpa transform");

        let with_none = objective_with_target(
            "target",
            Some(serde_json::json!({
                "transform_type": "none",
                "column": "",
                "classes": null,
                "rule_summary": null
            })),
        );
        validate_objective_target(&with_none, &profile).expect("transform none pada target lama");
    }

    #[test]
    fn validate_objective_target_accepts_new_target_with_supported_transforms() {
        let profile = profile_with_sample_sentinel();
        for transform in [
            serde_json::json!({
                "transform_type": "keyword_rules",
                "column": "umur",
                "classes": ["positif", "negatif"],
                "rule_summary": "Kata positif -> positif"
            }),
            serde_json::json!({
                "transform_type": "lexicon_sentiment",
                "column": "umur",
                "classes": ["positif", "netral", "negatif"],
                "rule_summary": "Lexicon sentimen lokal"
            }),
            serde_json::json!({
                "transform_type": "mapping",
                "column": "umur",
                "classes": ["muda", "tua"],
                "rule_summary": "Kelompokkan umur"
            }),
            serde_json::json!({
                "transform_type": "binary_threshold",
                "column": "umur",
                "threshold": 30.0,
                "operator": ">=",
                "label_true": "tinggi",
                "label_false": "rendah",
                "classes": null,
                "rule_summary": "Umur >= 30 tinggi"
            }),
        ] {
            let spec = objective_with_target("kelas_baru", Some(transform));
            validate_objective_target(&spec, &profile).expect("target baru valid");
        }
    }

    #[test]
    fn validate_objective_target_rejects_incomplete_new_target() {
        let profile = profile_with_sample_sentinel();

        let err = validate_objective_target(&objective_with_target("sentiment", None), &profile)
            .expect_err("tanpa transform harus ditolak");
        assert!(err.contains("sentiment"));
        assert!(err.contains("target_label_transform"));

        let err = validate_objective_target(
            &objective_with_target(
                "sentiment",
                Some(serde_json::json!({
                    "transform_type": "none",
                    "column": "umur",
                    "classes": ["positif", "negatif"],
                    "rule_summary": "Aturan"
                })),
            ),
            &profile,
        )
        .expect_err("transform none harus ditolak");
        assert!(err.contains("transform_type"));

        let err = validate_objective_target(
            &objective_with_target(
                "sentiment",
                Some(serde_json::json!({
                    "transform_type": "keyword_rules",
                    "column": "ulasan",
                    "classes": ["positif", "negatif"],
                    "rule_summary": "Aturan"
                })),
            ),
            &profile,
        )
        .expect_err("kolom sumber tidak ada harus ditolak");
        assert!(err.contains("ulasan"));
        assert!(err.contains("tidak ada di dataset"));

        let err = validate_objective_target(
            &objective_with_target(
                "sentiment",
                Some(serde_json::json!({
                    "transform_type": "keyword_rules",
                    "column": "umur",
                    "classes": ["positif", "POSITIF"],
                    "rule_summary": "Aturan"
                })),
            ),
            &profile,
        )
        .expect_err("kelas unik < 2 harus ditolak");
        assert!(err.contains("minimal 2 kelas"));

        let err = validate_objective_target(
            &objective_with_target(
                "sentiment",
                Some(serde_json::json!({
                    "transform_type": "keyword_rules",
                    "column": "umur",
                    "classes": ["positif", "negatif"],
                    "rule_summary": "  "
                })),
            ),
            &profile,
        )
        .expect_err("rule_summary kosong harus ditolak");
        assert!(err.contains("rule_summary"));
    }

    #[test]
    fn validate_objective_target_validates_binary_threshold_fields() {
        let profile = profile_with_sample_sentinel();
        let base = serde_json::json!({
            "transform_type": "binary_threshold",
            "column": "umur",
            "threshold": 30.0,
            "operator": ">=",
            "label_true": "tinggi",
            "label_false": "rendah",
            "classes": null,
            "rule_summary": "Ambang umur"
        });
        validate_objective_target(&objective_with_target("baru", Some(base.clone())), &profile)
            .expect("binary_threshold lengkap valid");

        let mut same_labels = base.clone();
        same_labels["label_false"] = serde_json::json!("TINGGI");
        let err = validate_objective_target(
            &objective_with_target("baru", Some(same_labels)),
            &profile,
        )
        .expect_err("label sama harus ditolak");
        assert!(err.contains("minimal 2 kelas"));

        let mut missing_threshold = base.clone();
        missing_threshold["threshold"] = serde_json::Value::Null;
        let err = validate_objective_target(
            &objective_with_target("baru", Some(missing_threshold)),
            &profile,
        )
        .expect_err("threshold kosong harus ditolak");
        assert!(err.contains("threshold"));

        let mut bad_operator = base.clone();
        bad_operator["operator"] = serde_json::json!("=");
        let err = validate_objective_target(
            &objective_with_target("baru", Some(bad_operator)),
            &profile,
        )
        .expect_err("operator tidak didukung harus ditolak");
        assert!(err.contains("Operator"));

        let mut empty_operator = base;
        empty_operator["operator"] = serde_json::json!(" ");
        let err = validate_objective_target(
            &objective_with_target("baru", Some(empty_operator)),
            &profile,
        )
        .expect_err("operator kosong harus ditolak");
        assert!(err.contains("operator"));
    }

    #[test]
    fn validate_label_transform_rejects_foreign_operator_and_bad_new_fields() {
        let profile = profile_with_sample_sentinel();
        let base = serde_json::json!({
            "transform_type": "binary_threshold",
            "column": "umur",
            "threshold": 30.0,
            "operator": ">=",
            "label_true": "tinggi",
            "label_false": "rendah",
            "classes": ["tinggi", "rendah"],
            "rule_summary": "Ambang umur",
            "source_kind": "numeric",
            "fallback_label": "rendah",
            "weak_label": false
        });
        validate_objective_target(&objective_with_target("target", Some(base.clone())), &profile)
            .expect("field baru valid untuk target lama");

        let mut bad_operator = base.clone();
        bad_operator["operator"] = serde_json::json!("=");
        let err = validate_objective_target(
            &objective_with_target("target", Some(bad_operator)),
            &profile,
        )
        .expect_err("operator asing harus ditolak untuk target lama");
        assert!(err.contains("operator"));

        let mut bad_source_kind = base.clone();
        bad_source_kind["source_kind"] = serde_json::json!("float");
        let err = validate_objective_target(
            &objective_with_target("target", Some(bad_source_kind)),
            &profile,
        )
        .expect_err("source_kind asing harus ditolak");
        assert!(err.contains("source_kind"));

        let mut empty_fallback = base;
        empty_fallback["fallback_label"] = serde_json::json!(" ");
        let err = validate_objective_target(
            &objective_with_target("target", Some(empty_fallback)),
            &profile,
        )
        .expect_err("fallback_label kosong harus ditolak");
        assert!(err.contains("fallback_label"));
    }

    #[test]
    fn validate_objective_target_rejects_empty_target_and_bad_existing_transform() {
        let profile = profile_with_sample_sentinel();
        let err = validate_objective_target(&objective_with_target("  ", None), &profile)
            .expect_err("target kosong harus ditolak");
        assert!(err.contains("target_column"));

        let err = validate_objective_target(
            &objective_with_target(
                "target",
                Some(serde_json::json!({
                    "transform_type": "unknown",
                    "column": "umur",
                    "classes": ["a", "b"],
                    "rule_summary": "Aturan"
                })),
            ),
            &profile,
        )
        .expect_err("transform tidak didukung harus ditolak");
        assert!(err.contains("tidak didukung"));

        let err = validate_objective_target(
            &objective_with_target(
                "target",
                Some(serde_json::json!({
                    "transform_type": "keyword_rules",
                    "column": "umur",
                    "classes": ["a", "A"],
                    "rule_summary": "Aturan"
                })),
            ),
            &profile,
        )
        .expect_err("classes < 2 pada target lama harus ditolak");
        assert!(err.contains("minimal 2 kelas"));
    }

    #[test]
    fn finalize_validation_normalizes_valid_aliases() {
        let mut spec = spec_from(serde_json::json!({
            "objective_text": "Prediksi",
            "problem_type": "classification",
            "target_column": "target",
            "training_mode": "multi",
            "multi_model_candidates": ["rf", "svc", "Random Forest", "xgb"],
            "algorithm": "logistic"
        }));
        normalize_objective_spec(&mut spec).expect("spec valid");
        assert_eq!(spec.algorithm.as_deref(), Some("Logistic Regression"));
        assert_eq!(
            spec.multi_model_candidates,
            Some(vec![
                "Random Forest".to_string(),
                "Support Vector Machine (SVM)".to_string(),
                "XGBoost".to_string(),
            ])
        );
    }
}
