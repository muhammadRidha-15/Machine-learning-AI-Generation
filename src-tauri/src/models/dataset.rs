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
    /// Columns detected as free text by the local profiler.
    #[serde(default)]
    pub text_cols: Vec<String>,
    pub unique_counts: serde_json::Value,
    pub sample: serde_json::Value,
    pub problem_type: Option<String>,
    pub target_candidates: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionInfo {
    pub id: String,
    pub dataset_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ColumnAdvisorResult {
    pub column: String,
    pub dtype: String,
    pub null_count: i64,
    pub missing_ratio: f64,
    
    // Numeric fields (optional)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mean: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub median: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub std: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub min: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub range: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub skewness: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub outlier_ratio: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub distribution: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub recommended_scaler: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scaler_reason: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub needs_outlier_removal: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub outlier_reason: Option<String>,
    
    // Categorical fields (optional)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cardinality: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub top_values: Option<Vec<serde_json::Value>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub has_high_cardinality: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub recommended_encoder: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub encoder_reason: Option<String>,
    
    // Text fields (optional)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub avg_chars: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub avg_words: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unique_ratio: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub empty_ratio: Option<f64>,
    
    // Common recommendation fields
    #[serde(skip_serializing_if = "Option::is_none")]
    pub recommended_imputer: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub imputer_reason: Option<String>,
}
