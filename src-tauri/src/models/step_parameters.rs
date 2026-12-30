// filepath: src/models/step_parameters.rs

use std::collections::HashSet;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::pipeline::StepParameter;

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ParameterSource {
    #[default]
    Ai,
    User,
    Script,
    Template,
}

impl ParameterSource {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Ai => "ai",
            Self::User => "user",
            Self::Script => "script",
            Self::Template => "template",
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum ParameterPolicy {
    None,
    Tracked,
    Optional,
}

pub(crate) fn tracked_step_kind(step_type: &str) -> Option<&'static str> {
    let canonical = crate::workspace::step_catalog::canonicalize_step_type(step_type);
    Some(match canonical.as_str() {
        "training" | "model_comparison" => "training",
        "split_data" | "train_test_data" => "split_data",
        "imputation" => "imputation",
        "encoding" => "encoding",
        "scaling" => "scaling",
        "outlier_removal" => "outlier_removal",
        "feature_engineering" | "datetime_text" => "feature_engineering",
        "feature_selection" => "feature_selection",
        "dimensionality_reduction" => "dimensionality_reduction",
        "drop_columns" => "drop_columns",
        "class_balancing" => "class_balancing",
        "text_cleaning" => "text_cleaning",
        "text_vectorization" => "text_vectorization",
        "data_labeling" => "data_labeling",
        _ => return None,
    })
}

pub(crate) fn parameter_policy(step_type: &str) -> ParameterPolicy {
    let canonical = crate::workspace::step_catalog::canonicalize_step_type(step_type);
    match canonical.as_str() {
        "load_data" => ParameterPolicy::None,
        kind if kind.starts_with("plot_") => ParameterPolicy::None,
        kind if tracked_step_kind(kind).is_some() => ParameterPolicy::Tracked,
        _ => ParameterPolicy::Optional,
    }
}

pub(crate) fn validate_parameters(parameters: &[StepParameter]) -> Result<(), String> {
    let mut keys = HashSet::new();
    for p in parameters {
        let error = |reason| format!("Parameter '{}': {reason}", p.key);
        if p.key.trim().is_empty() {
            return Err("Nama parameter tidak boleh kosong".into());
        }
        if !keys.insert(&p.key) {
            return Err(error("nama duplikat"));
        }
        match (p.param_type.as_str(), &p.value) {
            ("number", Value::Number(n)) => {
                let value = n.as_f64().ok_or_else(|| error("angka tidak sah"))?;
                if p.min.is_some_and(|min| value < min) || p.max.is_some_and(|max| value > max) {
                    return Err(format!(
                        "Parameter '{}': angka di luar rentang (min: {}, max: {})",
                        p.key,
                        p.min.map_or_else(|| "-".into(), |n| n.to_string()),
                        p.max.map_or_else(|| "-".into(), |n| n.to_string())
                    ));
                }
            }
            ("select", Value::String(value)) if !value.trim().is_empty() => {
                if !p
                    .options
                    .as_ref()
                    .is_some_and(|options| options.contains(value))
                {
                    return Err(error("nilai tidak ada dalam pilihan"));
                }
            }
            ("string", Value::String(value)) if !value.trim().is_empty() => {}
            ("boolean", Value::Bool(_)) => {}
            ("list", Value::Array(values))
                if !values.is_empty()
                    && values.iter().all(|value| match value {
                        Value::String(text) => !text.trim().is_empty(),
                        Value::Number(_) | Value::Bool(_) => true,
                        _ => false,
                    }) => {}
            _ => {
                return Err(format!(
                    "Parameter '{}': nilai kosong atau tidak cocok dengan tipe '{}' (nilai: {})",
                    p.key, p.param_type, p.value
                ))
            }
        }
    }
    Ok(())
}

fn is_empty_ai_candidate(parameter: &StepParameter) -> bool {
    match parameter.param_type.as_str() {
        "string" | "select" => match &parameter.value {
            Value::Null => true,
            Value::String(text) => text.trim().is_empty(),
            _ => false,
        },
        "list" => match &parameter.value {
            Value::Null => true,
            Value::Array(values) => {
                values.is_empty()
                    || values.iter().any(|value| match value {
                        Value::String(text) => text.trim().is_empty(),
                        _ => false,
                    })
            }
            _ => false,
        },
        _ => false,
    }
}

/// Drops optional AI parameter candidates whose string/select/list value is empty or null.
/// User/template validation in `validate_parameters` stays strict.
pub(crate) fn sanitize_ai_candidates(parameters: Vec<StepParameter>) -> Vec<StepParameter> {
    parameters
        .into_iter()
        .filter(|parameter| {
            let empty = is_empty_ai_candidate(parameter);
            if empty {
                eprintln!(
                    "[step_parameters] Warning: kandidat parameter AI '{}' bertipe '{}' bernilai kosong/null diabaikan",
                    parameter.key, parameter.param_type
                );
            }
            !empty
        })
        .collect()
}

/// Batas keras parameter per langkah (`TICK-948`, guide `text-vectorization-guide.md`).
const TEXT_VECTORIZATION_BOUNDS: &[(&str, f64, f64)] = &[
    ("max_features", 100.0, 5000.0),
    ("ngram_min", 1.0, 3.0),
    ("ngram_max", 1.0, 3.0),
    ("min_df", 1.0, 10.0),
];

fn step_bounds(step_type: &str) -> &'static [(&'static str, f64, f64)] {
    match crate::workspace::step_catalog::canonicalize_step_type(step_type).as_str() {
        "text_vectorization" => TEXT_VECTORIZATION_BOUNDS,
        _ => &[],
    }
}

/// `validate_parameters` plus the hard per-step bounds that the UI contract may omit.
pub(crate) fn validate_step_parameters(
    step_type: &str,
    parameters: &[StepParameter],
) -> Result<(), String> {
    validate_parameters(parameters)?;
    let bounds = step_bounds(step_type);
    for parameter in parameters {
        let Some(&(_, min, max)) = bounds.iter().find(|(key, _, _)| *key == parameter.key) else {
            continue;
        };
        if parameter.param_type != "number" {
            continue;
        }
        let Some(value) = parameter.value.as_f64() else {
            continue;
        };
        if value < min || value > max {
            return Err(format!(
                "Parameter '{}': nilai {} di luar batas {}-{}.",
                parameter.key, value, min, max
            ));
        }
    }
    if crate::workspace::step_catalog::canonicalize_step_type(step_type) == "data_labeling" {
        for parameter in parameters {
            match parameter.key.as_str() {
                "operator" => {
                    let valid = matches!(
                        parameter.value.as_str().map(str::trim),
                        Some(">=" | ">" | "<=" | "<")
                    );
                    if !valid {
                        return Err(format!(
                            "Parameter 'operator': operator `{}` tidak didukung. Gunakan salah satu dari: >=, >, <=, <.",
                            parameter.value
                        ));
                    }
                }
                "threshold" => {
                    let valid = parameter
                        .value
                        .as_f64()
                        .is_some_and(f64::is_finite);
                    if !valid {
                        return Err(format!(
                            "Parameter 'threshold': threshold `{}` harus berupa angka valid.",
                            parameter.value
                        ));
                    }
                }
                "classes" => {
                    let valid = parameter
                        .value
                        .as_array()
                        .is_some_and(|values| values.len() >= 2);
                    if !valid {
                        return Err(
                            "Parameter 'classes': minimal 2 kelas unik diperlukan.".into()
                        );
                    }
                }
                "source_kind" => {
                    let valid = matches!(
                        parameter.value.as_str().map(str::trim),
                        Some("numeric" | "category" | "text")
                    );
                    if !valid {
                        return Err(format!(
                            "Parameter 'source_kind': nilai `{}` tidak valid. Gunakan numeric, category, atau text.",
                            parameter.value
                        ));
                    }
                }
                "fallback_label" => {
                    let valid = parameter
                        .value
                        .as_str()
                        .is_some_and(|value| !value.trim().is_empty());
                    if !valid {
                        return Err(
                            "Parameter 'fallback_label': label fallback harus string tidak kosong."
                                .into(),
                        );
                    }
                }
                _ => {}
            }
        }
    }
    if crate::workspace::step_catalog::canonicalize_step_type(step_type) == "text_vectorization" {
        let number = |key: &str| {
            parameters
                .iter()
                .find(|parameter| parameter.key == key)
                .and_then(|parameter| parameter.value.as_f64())
        };
        if let (Some(min), Some(max)) = (number("ngram_min"), number("ngram_max")) {
            if min > max {
                return Err(
                    "Parameter 'ngram_min': nilai harus kurang dari atau sama dengan ngram_max."
                        .into(),
                );
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn validates_numbers_options_and_ranges_without_coercion() {
        let mut parameter: StepParameter = serde_json::from_value(json!({
            "key": "value", "label": "Value", "description": "", "param_type": "number",
            "value": 6, "default": 6, "min": 1, "max": 10,
        }))
        .unwrap();
        for invalid in [json!(11), json!(0), json!(""), json!("6"), Value::Null] {
            parameter.value = invalid;
            assert!(validate_parameters(std::slice::from_ref(&parameter)).is_err());
        }
        parameter.param_type = "select".into();
        parameter.options = Some(vec!["median".into()]);
        parameter.value = json!("mean");
        assert!(validate_parameters(std::slice::from_ref(&parameter)).is_err());
        parameter.value = json!("median");
        assert!(validate_parameters(std::slice::from_ref(&parameter)).is_ok());
        parameter.param_type = "list".into();
        parameter.value = json!([0, 1]);
        assert!(validate_parameters(&[parameter]).is_ok());
    }

    #[test]
    fn maps_only_supported_steps_to_tracked_and_skips_load_and_plots() {
        for kind in [
            "training",
            "split_data",
            "imputation",
            "missing_values",
            "drop_columns",
            "drop_irrelevant",
            "scaling",
            "encoding",
            "feature_selection",
            "feature_engineering",
            "dimensionality_reduction",
            "text_cleaning",
            "text_vectorization",
            "data_labeling",
            "auto_labeling",
        ] {
            assert_eq!(parameter_policy(kind), ParameterPolicy::Tracked, "{kind}");
        }
        for kind in ["load_data", "plot_confusion_matrix"] {
            assert_eq!(parameter_policy(kind), ParameterPolicy::None, "{kind}");
        }
        assert_eq!(parameter_policy("custom"), ParameterPolicy::Optional);
        assert_eq!(parameter_policy("currency_normalize"), ParameterPolicy::Optional);
    }

    fn parameter(key: &str, param_type: &str, value: Value) -> StepParameter {
        let mut parameter: StepParameter = serde_json::from_value(json!({
            "key": key, "label": key, "description": "", "param_type": param_type,
            "value": value, "default": value,
        }))
        .expect("parameter");
        if param_type == "select" {
            parameter.options = Some(vec!["none".into(), "english".into(), "indonesian".into()]);
        }
        parameter
    }

    #[test]
    fn validates_text_cleaning_parameter_contract() {
        let valid = vec![
            parameter("lowercase", "boolean", json!(true)),
            parameter("remove_stopwords", "boolean", json!(true)),
            parameter("stopword_language", "select", json!("indonesian")),
            parameter("deduplicate", "boolean", json!(false)),
        ];
        assert!(validate_parameters(&valid).is_ok());

        let bad_select = vec![parameter("stopword_language", "select", json!("japanese"))];
        assert!(validate_parameters(&bad_select).is_err());

        let bad_type = vec![parameter("lowercase", "boolean", json!("yes"))];
        assert!(validate_parameters(&bad_type).is_err());
    }

    #[test]
    fn validates_text_vectorization_parameter_contract_and_ranges() {
        let valid = vec![
            parameter("max_features", "number", json!(2000)),
            parameter("ngram_min", "number", json!(1)),
            parameter("ngram_max", "number", json!(2)),
            parameter("min_df", "number", json!(2)),
            parameter("lowercase", "boolean", json!(true)),
            parameter("stop_words", "select", json!("none")),
        ];
        assert!(validate_parameters(&valid).is_ok());

        let mut out_of_range = parameter("max_features", "number", json!(6000));
        out_of_range.min = Some(100.0);
        out_of_range.max = Some(5000.0);
        assert!(validate_parameters(&[out_of_range]).is_err());

        let bad_select = vec![parameter("stop_words", "select", json!("indonesian_raw"))];
        assert!(validate_parameters(&bad_select).is_err());
    }

    #[test]
    fn validates_data_labeling_parameter_contract() {
        let mut operator = parameter("operator", "select", json!(">="));
        operator.options = Some(vec![">=".into(), ">".into(), "<=".into(), "<".into()]);
        let mut source_kind = parameter("source_kind", "select", json!("numeric"));
        source_kind.options = Some(vec!["numeric".into(), "category".into(), "text".into()]);
        let valid = vec![
            parameter("source_column", "string", json!("Perceived_Stress_Score")),
            parameter("threshold", "number", json!(27)),
            operator.clone(),
            parameter("label_true", "string", json!("high")),
            parameter("label_false", "string", json!("normal")),
            parameter("classes", "list", json!(["high", "normal"])),
            source_kind.clone(),
            parameter("fallback_label", "string", json!("normal")),
            parameter("weak_label", "boolean", json!(false)),
        ];
        assert!(validate_step_parameters("data_labeling", &valid).is_ok());

        let mut bad_operator = operator.clone();
        bad_operator.value = json!("==");
        let err = validate_step_parameters("data_labeling", &[bad_operator]).unwrap_err();
        assert!(err.contains("operator"));

        let bad_threshold = parameter("threshold", "string", json!("27"));
        let err = validate_step_parameters("data_labeling", &[bad_threshold]).unwrap_err();
        assert!(err.contains("threshold"));

        let single_class = parameter("classes", "list", json!(["high"]));
        let err = validate_step_parameters("data_labeling", &[single_class]).unwrap_err();
        assert!(err.contains("classes"));

        let mut bad_kind = source_kind;
        bad_kind.value = json!("float");
        let err = validate_step_parameters("data_labeling", &[bad_kind]).unwrap_err();
        assert!(err.contains("source_kind"));

        let empty_fallback = parameter("fallback_label", "string", json!("  "));
        assert!(validate_step_parameters("data_labeling", &[empty_fallback]).is_err());
    }

    #[test]
    fn step_validation_rejects_text_vectorization_out_of_bounds_without_ai_metadata() {
        let oversized = vec![parameter("max_features", "number", json!(6000))];
        let error = validate_step_parameters("text_vectorization", &oversized).unwrap_err();
        assert!(error.contains("max_features") && error.contains("5000"));

        let too_small = vec![parameter("max_features", "number", json!(10))];
        assert!(validate_step_parameters("text_vectorization", &too_small).is_err());

        let inverted = vec![
            parameter("ngram_min", "number", json!(3)),
            parameter("ngram_max", "number", json!(1)),
        ];
        assert!(validate_step_parameters("text_vectorization", &inverted).is_err());

        let valid = vec![
            parameter("max_features", "number", json!(2000)),
            parameter("ngram_min", "number", json!(1)),
            parameter("ngram_max", "number", json!(2)),
            parameter("min_df", "number", json!(2)),
        ];
        assert!(validate_step_parameters("text_vectorization", &valid).is_ok());

        // Langkah non-teks tidak mendapat batas tambahan.
        let training = vec![parameter("max_features", "number", json!(6000))];
        assert!(validate_step_parameters("training", &training).is_ok());
    }

    #[test]
    fn ai_empty_string_candidates_are_dropped_but_user_and_template_still_rejected() {
        let ai_candidates = vec![
            parameter("extra_drop", "string", json!("")),
            parameter("kolom_dibuang", "string", Value::Null),
            parameter("selected_columns", "list", json!([""])),
            parameter("strategy", "select", json!("")),
            parameter("keep", "string", json!("ok")),
        ];
        let sanitized = sanitize_ai_candidates(ai_candidates);
        assert_eq!(sanitized.len(), 1);
        assert_eq!(sanitized[0].key, "keep");

        let user_string = vec![parameter("extra_drop", "string", json!(""))];
        let error = validate_parameters(&user_string).unwrap_err();
        assert!(error.contains("extra_drop"));
        assert!(error.contains("nilai: \"\""));

        let template_null = vec![parameter("kolom_dibuang", "string", Value::Null)];
        let error = validate_parameters(&template_null).unwrap_err();
        assert!(error.contains("kolom_dibuang"));
        assert!(error.contains("nilai: null"));

        let user_select = vec![parameter("strategy", "select", json!(""))];
        assert!(validate_parameters(&user_select).is_err());
    }

    #[test]
    fn sanitizing_ai_candidates_does_not_loosen_text_vectorization_bounds() {
        let ai = vec![
            parameter("max_features", "number", json!(6000)),
            parameter("stop_words", "select", json!("")),
        ];
        let sanitized = sanitize_ai_candidates(ai);
        assert_eq!(sanitized.len(), 1);
        assert_eq!(sanitized[0].key, "max_features");
        let error = validate_step_parameters("text_vectorization", &sanitized).unwrap_err();
        assert!(error.contains("max_features") && error.contains("5000"));

        let empty_select = vec![parameter("stop_words", "select", json!(""))];
        assert!(validate_step_parameters("text_vectorization", &empty_select).is_err());
    }
}
