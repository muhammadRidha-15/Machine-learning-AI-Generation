// filepath: src/models/dataset.rs

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DatasetProfile {
    pub shape: Vec<i64>,
    pub columns: Vec<String>,
    pub dtypes: serde_json::Value,
    pub missing_values: serde_json::Value,
    pub missing_ratio: serde_json::Value,
    pub numeric_cols: Vec<String>,
    pub categorical_cols: Vec<String>,
    pub unique_counts: serde_json::Value,
    pub sample: serde_json::Value,
    pub problem_type: Option<String>,
    pub target_candidates: Vec<String>,
    #[serde(default)]
    pub secondary_profiles: Option<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionInfo {
    pub id: String,
    pub dataset_name: String,
}
