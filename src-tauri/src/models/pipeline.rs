// filepath: src/models/pipeline.rs

use serde::{Deserialize, Serialize};

use crate::models::DatasetProfile;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct StepParameter {
    pub key: String,
    pub label: String,
    pub description: String,
    pub param_type: String,
    pub value: serde_json::Value,
    pub default: serde_json::Value,
    pub options: Option<Vec<String>>,
    pub min: Option<f64>,
    pub max: Option<f64>,
    pub step: Option<f64>,
    pub unit: Option<String>,
    #[serde(default)]
    pub source: super::step_parameters::ParameterSource,
    #[serde(default)]
    pub ignored: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlannedStep {
    pub id: String,
    pub step_type: String,
    pub step_name: String,
    pub step_order: i32,
    pub reason: String,
    pub user_decision: Option<String>,
    pub recommended_technique: Option<String>,
    pub technique_reason: Option<String>,
    pub generated_script: Option<String>,
    pub parameters: Option<Vec<StepParameter>>,
    pub memory_used: Option<String>,
    pub columns_affected: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RawPlannedStep {
    pub step_type: String,
    pub step_name: String,
    pub reason: String,
    pub recommended_technique: Option<String>,
    pub technique_reason: Option<String>,
    pub columns_affected: Option<Vec<String>>,
    #[serde(default)]
    pub phase: Option<String>,
    #[serde(default)]
    pub catalog_description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StepResult {
    pub success: bool,
    pub stdout: String,
    pub stderr: String,
    pub output_csv_path: Option<String>,
    pub new_profile: Option<DatasetProfile>,
    pub execution_time_ms: i64,
    pub generated_script: String,
    pub provider_used: String,
    #[serde(default)]
    pub allow_automatic_repair: bool,
    #[serde(default)]
    pub downstream_invalidated: bool,
    pub explanation: Option<String>,
    pub parameters: Option<Vec<StepParameter>>,
    pub metrics: Option<serde_json::Value>,
    pub plots: Option<serde_json::Value>,
    #[serde(default)]
    pub execution_output: Option<serde_json::Value>,
    #[serde(default)]
    pub rollback: Option<serde_json::Value>,
    #[serde(default)]
    pub error_code: Option<String>,
    #[serde(default)]
    pub recovery_action: Option<String>,
    #[serde(default)]
    pub kernel_action: Option<String>,
    pub model_comparison: Option<serde_json::Value>,
    #[serde(default)]
    pub runtime_summary: Option<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RegenerateResult {
    pub step_id: String,
    pub script: String,
    pub provider_used: String,
    pub parameters: Option<Vec<StepParameter>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ObjectiveResult {
    #[serde(deserialize_with = "deserialize_string_or_vec")]
    pub target_columns: Vec<String>,
    pub problem_type: String,
    pub goal_mode: String,
    pub explanation: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecommendedAlgorithm {
    pub algorithm: String,
    pub confidence: String,
    pub explanation: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DatasetAlgorithmCandidate {
    pub name: String,
    pub confidence: u32,
    pub explanation: String,
    pub is_recommended: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CustomStepAnalysisResult {
    pub has_recommendation: bool,
    pub detected_technique: String,
    pub explanation: String,
    pub original_code: String,
    pub recommended_code: String,
    pub improvements: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LabelTransform {
    pub transform_type: String, // "binary_threshold" | "mapping" | "keyword_rules" | "lexicon_sentiment" | "none"
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub column: String,
    #[serde(default)]
    pub threshold: Option<f64>,
    #[serde(default)]
    pub operator: Option<String>, // ">=", ">", "<=", "<"
    #[serde(default)]
    pub label_true: Option<String>,
    #[serde(default)]
    pub label_false: Option<String>,
    /// Nama kelas target yang disepakati (mis. `["positif", "netral", "negatif"]`).
    #[serde(default)]
    pub classes: Option<Vec<String>>,
    /// Ringkasan aturan/kata kunci/sumber pelabelan yang disepakati user.
    #[serde(default)]
    pub rule_summary: Option<String>,
    /// Jenis kolom sumber label: `numeric`, `category`, atau `text`.
    #[serde(default)]
    pub source_kind: Option<String>,
    /// Label fallback eksplisit untuk baris kosong/tanpa kecocokan.
    #[serde(default)]
    pub fallback_label: Option<String>,
    /// Tandai label hasil aturan sebagai label lemah.
    #[serde(default)]
    pub weak_label: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ObjectiveSpec {
    pub objective_text: String,
    pub problem_type: String,
    pub target_column: String,
    pub target_label_transform: Option<LabelTransform>,
    pub algorithm: Option<String>,
    pub notes: Option<String>,
    #[serde(default)]
    pub training_mode: Option<String>,
    #[serde(default, deserialize_with = "deserialize_optional_string_or_vec")]
    pub multi_model_candidates: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InterviewChatMessage {
    pub role: String, // "user" | "assistant"
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InterviewResponse {
    pub reply: String,
    pub is_complete: bool,
    pub spec: Option<ObjectiveSpec>,
    pub suggested_quick_reply: Option<String>,
}

/// `LabelTransform.column` boleh `null`/hilang dari JSON LLM; jangan gagalkan seluruh `ObjectiveSpec`.
fn deserialize_null_default<'de, D>(deserializer: D) -> Result<String, D::Error>
where
    D: serde::Deserializer<'de>,
{
    Ok(Option::<String>::deserialize(deserializer)?.unwrap_or_default())
}

fn deserialize_string_or_vec<'de, D>(deserializer: D) -> Result<Vec<String>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum StringOrVec {
        String(String),
        Vec(Vec<String>),
    }

    match StringOrVec::deserialize(deserializer)? {
        StringOrVec::String(s) => {
            if s.trim().is_empty() {
                Ok(vec![])
            } else {
                Ok(s
                    .split(',')
                    .map(|item| item.trim().to_string())
                    .filter(|item| !item.is_empty())
                    .collect())
            }
        }
        StringOrVec::Vec(v) => Ok(v),
    }
}

fn deserialize_optional_string_or_vec<'de, D>(deserializer: D) -> Result<Option<Vec<String>>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum StringOrVec {
        String(String),
        Vec(Vec<String>),
    }

    let opt: Option<StringOrVec> = Option::deserialize(deserializer)?;
    match opt {
        Some(StringOrVec::String(s)) => {
            if s.trim().is_empty() {
                Ok(Some(vec![]))
            } else {
                Ok(Some(
                    s.split(',')
                        .map(|item| item.trim().to_string())
                        .filter(|item| !item.is_empty())
                        .collect(),
                ))
            }
        }
        Some(StringOrVec::Vec(v)) => Ok(Some(v)),
        None => Ok(None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn label_transform_deserializes_legacy_and_extended_payloads() {
        let legacy: LabelTransform = serde_json::from_str(
            r#"{"transform_type":"binary_threshold","column":"quality","threshold":7,"operator":">=","label_true":"good","label_false":"bad"}"#,
        )
        .expect("legacy LabelTransform");
        assert_eq!(legacy.classes, None);
        assert_eq!(legacy.rule_summary, None);
        assert_eq!(legacy.threshold, Some(7.0));

        let extended: LabelTransform = serde_json::from_str(
            r#"{"transform_type":"keyword_rules","column":"review","classes":["positif","netral","negatif"],"rule_summary":"kata bagus -> positif"}"#,
        )
        .expect("extended LabelTransform");
        assert_eq!(extended.threshold, None);
        assert_eq!(
            extended.classes.as_deref(),
            Some(&["positif".to_string(), "netral".to_string(), "negatif".to_string()][..])
        );
        assert_eq!(extended.rule_summary.as_deref(), Some("kata bagus -> positif"));

        let null_column: LabelTransform = serde_json::from_str(
            r#"{"transform_type":"mapping","column":null,"classes":["a","b"]}"#,
        )
        .expect("null column LabelTransform");
        assert_eq!(null_column.column, "");

        let missing_column: LabelTransform =
            serde_json::from_str(r#"{"transform_type":"mapping","classes":["a","b"]}"#)
                .expect("missing column LabelTransform");
        assert_eq!(missing_column.column, "");
    }

    #[test]
    fn test_objective_spec_deserialization_single() {
        let json = r#"{
            "objective_text": "Prediksi kualitas",
            "problem_type": "binary_classification",
            "target_column": "quality",
            "algorithm": "Random Forest",
            "training_mode": "single",
            "multi_model_candidates": []
        }"#;
        let spec: ObjectiveSpec = serde_json::from_str(json).expect("Failed to deserialize spec");
        assert_eq!(spec.training_mode.as_deref(), Some("single"));
        assert_eq!(spec.multi_model_candidates, Some(vec![]));
        assert_eq!(spec.algorithm.as_deref(), Some("Random Forest"));
    }

    #[test]
    fn test_objective_spec_deserialization_multi() {
        let json = r#"{
            "objective_text": "Prediksi kualitas",
            "problem_type": "binary_classification",
            "target_column": "quality",
            "algorithm": "Random Forest",
            "training_mode": "multi",
            "multi_model_candidates": ["Random Forest", "Logistic Regression", "XGBoost"]
        }"#;
        let spec: ObjectiveSpec = serde_json::from_str(json).expect("Failed to deserialize spec");
        assert_eq!(spec.training_mode.as_deref(), Some("multi"));
        assert_eq!(
            spec.multi_model_candidates,
            Some(vec![
                "Random Forest".to_string(),
                "Logistic Regression".to_string(),
                "XGBoost".to_string(),
            ])
        );
    }

    #[test]
    fn test_objective_spec_deserialization_backwards_compatible() {
        let json = r#"{
            "objective_text": "Prediksi kualitas",
            "problem_type": "binary_classification",
            "target_column": "quality",
            "algorithm": "Random Forest"
        }"#;
        let spec: ObjectiveSpec = serde_json::from_str(json).expect("Failed to deserialize spec");
        assert_eq!(spec.training_mode, None);
        assert_eq!(spec.multi_model_candidates, None);
    }

    #[test]
    fn test_objective_spec_deserialization_comma_separated_string() {
        let json = r#"{
            "objective_text": "Prediksi kualitas",
            "problem_type": "binary_classification",
            "target_column": "quality",
            "algorithm": "Random Forest",
            "training_mode": "multi",
            "multi_model_candidates": "Random Forest, Logistic Regression, XGBoost"
        }"#;
        let spec: ObjectiveSpec = serde_json::from_str(json).expect("Failed to deserialize spec");
        assert_eq!(spec.training_mode.as_deref(), Some("multi"));
        assert_eq!(
            spec.multi_model_candidates,
            Some(vec![
                "Random Forest".to_string(),
                "Logistic Regression".to_string(),
                "XGBoost".to_string(),
            ])
        );
    }

    #[test]
    fn test_regenerate_result_serialization() {
        let result = RegenerateResult {
            step_id: "step-1".to_string(),
            script: "import pandas as pd".to_string(),
            provider_used: "claude".to_string(),
            parameters: None,
        };
        let json = serde_json::to_string(&result).expect("Failed to serialize");
        let deserialized: RegenerateResult = serde_json::from_str(&json).expect("Failed to deserialize");
        assert_eq!(deserialized.step_id, "step-1");
        assert_eq!(deserialized.script, "import pandas as pd");
        assert_eq!(deserialized.provider_used, "claude");
        assert!(deserialized.parameters.is_none());
    }

    #[test]
    fn test_step_result_serializes_recovery_fields() {
        let result = StepResult {
            success: false,
            stdout: String::new(),
            stderr: "Kernel unavailable".to_string(),
            output_csv_path: None,
            new_profile: None,
            execution_time_ms: 0,
            generated_script: String::new(),
            provider_used: "system".to_string(),
            allow_automatic_repair: true,
            downstream_invalidated: false,
            explanation: None,
            parameters: None,
            metrics: None,
            plots: None,
            execution_output: None,
            rollback: Some(serde_json::json!({ "df": true })),
            error_code: Some("KERNEL_UNAVAILABLE".to_string()),
            recovery_action: Some("reset_session".to_string()),
            kernel_action: Some("restarted".to_string()),
            model_comparison: None,
            runtime_summary: None,
        };

        let value = serde_json::to_value(result).expect("serialize StepResult");
        assert_eq!(value["recovery_action"], "reset_session");
        assert_eq!(value["rollback"]["df"], true);
    }
}

pub(crate) struct StoredStepOrigin {
    pub mode: Option<String>,
    pub template: Option<(i64, i64)>,
    pub fallback: Option<String>,
}

#[derive(Debug, Default)]
pub(crate) struct StepProvenance {
    pub mode: Option<&'static str>,
    pub template: Option<(i64, i64)>,
    pub fallback: Option<&'static str>,
    pub usage: super::token::ProviderUsage,
    pub ast_retry_count: u32,
}
