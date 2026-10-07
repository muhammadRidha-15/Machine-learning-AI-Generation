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
    pub explanation: Option<String>,
    pub parameters: Option<Vec<StepParameter>>,
    pub metrics: Option<serde_json::Value>,
    pub plots: Option<serde_json::Value>,
    pub model_comparison: Option<serde_json::Value>,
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
    pub transform_type: String,   // "binary_threshold" | "mapping" | "none"
    pub column: String,
    pub threshold: Option<f64>,
    pub operator: Option<String>, // ">=", ">", "<=", "<"
    pub label_true: Option<String>,
    pub label_false: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ObjectiveSpec {
    pub objective_text: String,
    pub problem_type: String,
    pub target_column: String,
    pub target_label_transform: Option<LabelTransform>,
    pub algorithm: Option<String>,
    pub notes: Option<String>,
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
