// filepath: src/ai/dataset_access.rs
//
// Single source of truth for dataset payloads sent to external AI providers.
// The workspace stores the user's per-project choice; commands must call
// `require_dataset_access_mode` before the first AI request.

use serde::{Deserialize, Serialize};

use crate::models::{ColumnAdvisorResult, DatasetProfile};

pub(crate) const DATASET_ACCESS_MODE_REQUIRED: &str =
    "Mode akses data belum dipilih. Pilih \"Struktur dataset saja\" atau \"Izinkan contoh data\" di dialog izin sebelum memanggil AI.";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub(crate) enum DatasetAccessMode {
    /// Metadata only: no sample rows and no categorical top values.
    #[default]
    StructureOnly,
    /// Current profiling payload, including the already limited sample rows.
    SampleData,
}

impl DatasetAccessMode {
    pub(crate) const fn as_str(self) -> &'static str {
        match self {
            Self::StructureOnly => "structure_only",
            Self::SampleData => "sample_data",
        }
    }

    pub(crate) fn from_str(value: &str) -> Option<Self> {
        match value {
            "structure_only" => Some(Self::StructureOnly),
            "sample_data" => Some(Self::SampleData),
            _ => None,
        }
    }

    /// Returns the profile that may be rendered into an AI prompt.
    pub(crate) fn profile_for_prompt(self, profile: &DatasetProfile) -> DatasetProfile {
        let mut filtered = profile.clone();
        if self == Self::StructureOnly {
            filtered.sample = serde_json::Value::Null;
            if let Some(secondary) = filtered.secondary_profiles.as_mut() {
                strip_sample_values(secondary);
            }
        }
        filtered
    }

    /// Returns the column advisor payload that may be rendered into an AI prompt.
    pub(crate) fn column_advisor_for_prompt(
        self,
        results: &[ColumnAdvisorResult],
    ) -> Vec<ColumnAdvisorResult> {
        let mut filtered = results.to_vec();
        if self == Self::StructureOnly {
            for result in &mut filtered {
                result.top_values = None;
            }
        }
        filtered
    }
}

/// Recursively removes `sample` keys from arbitrary stored secondary profiles.
fn strip_sample_values(value: &mut serde_json::Value) {
    match value {
        serde_json::Value::Object(map) => {
            map.remove("sample");
            for nested in map.values_mut() {
                strip_sample_values(nested);
            }
        }
        serde_json::Value::Array(items) => {
            for item in items {
                strip_sample_values(item);
            }
        }
        _ => {}
    }
}

/// Serializes the policy-filtered profile for direct prompt interpolation.
pub(crate) fn profile_json_for_prompt(mode: DatasetAccessMode, profile: &DatasetProfile) -> String {
    let filtered = mode.profile_for_prompt(profile);
    let mut value = serde_json::to_value(filtered).unwrap_or(serde_json::Value::Null);
    // `sample` is a required field on the struct, so serializing it as `null`
    // would still expose the key. Remove it entirely for structure-only prompts.
    if mode == DatasetAccessMode::StructureOnly {
        if let serde_json::Value::Object(map) = &mut value {
            map.remove("sample");
        }
    }
    serde_json::to_string_pretty(&value).unwrap_or_default()
}

/// Serializes the policy-filtered column advisor payload for direct prompt interpolation.
pub(crate) fn column_advisor_json_for_prompt(
    mode: DatasetAccessMode,
    results: &[ColumnAdvisorResult],
) -> String {
    serde_json::to_string_pretty(&mode.column_advisor_for_prompt(results)).unwrap_or_default()
}

#[cfg(test)]
pub(crate) mod test_support {
    use crate::models::DatasetProfile;

    pub(crate) const SAMPLE_SENTINEL: &str = "SAMPLE_ROW_SENTINEL_932";

    pub(crate) fn profile_with_sample_sentinel() -> DatasetProfile {
        DatasetProfile {
            shape: vec![100, 2],
            columns: vec!["umur".into(), "target".into()],
            dtypes: serde_json::json!({"umur": "int64"}),
            missing_values: serde_json::json!({"umur": 0}),
            missing_ratio: serde_json::json!({"umur": 0.0}),
            numeric_cols: vec!["umur".into()],
            categorical_cols: vec![],
            unique_counts: serde_json::json!({"umur": 100}),
            sample: serde_json::json!([{ "umur": SAMPLE_SENTINEL }]),
            problem_type: Some("classification".into()),
            target_candidates: vec!["target".into()],
            secondary_profiles: None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE_SENTINEL: &str = "SAMPLE_ROW_SENTINEL_932";
    const TOP_VALUE_SENTINEL: &str = "TOP_VALUE_SENTINEL_932";
    const SECONDARY_SENTINEL: &str = "SECONDARY_SAMPLE_SENTINEL_932";

    fn profile() -> DatasetProfile {
        DatasetProfile {
            shape: vec![100, 3],
            columns: vec!["a".into(), "b".into(), "target".into()],
            dtypes: serde_json::json!({"a": "int64"}),
            missing_values: serde_json::json!({"a": 0}),
            missing_ratio: serde_json::json!({"a": 0.0}),
            numeric_cols: vec!["a".into()],
            categorical_cols: vec!["b".into()],
            unique_counts: serde_json::json!({"b": 2}),
            sample: serde_json::json!([{ "a": SAMPLE_SENTINEL, "b": "x" }]),
            problem_type: Some("classification".into()),
            target_candidates: vec!["target".into()],
            secondary_profiles: Some(serde_json::json!({
                "df2": {
                    "sample": [{ "value": SECONDARY_SENTINEL }],
                    "columns": ["value"],
                }
            })),
        }
    }

    fn advisor() -> Vec<ColumnAdvisorResult> {
        vec![ColumnAdvisorResult {
            column: "b".into(),
            dtype: "categorical".into(),
            null_count: 0,
            missing_ratio: 0.0,
            mean: None,
            median: None,
            std: None,
            min: None,
            max: None,
            range: None,
            skewness: None,
            outlier_ratio: None,
            distribution: None,
            recommended_scaler: None,
            scaler_reason: None,
            needs_outlier_removal: None,
            outlier_reason: None,
            cardinality: Some(2),
            top_values: Some(vec![serde_json::json!(TOP_VALUE_SENTINEL)]),
            has_high_cardinality: Some(false),
            recommended_encoder: Some("OneHotEncoder".into()),
            encoder_reason: None,
            recommended_imputer: None,
            imputer_reason: None,
        }]
    }

    #[test]
    fn structure_only_profile_json_removes_sample_and_recursive_secondary_sample() {
        let json = profile_json_for_prompt(DatasetAccessMode::StructureOnly, &profile());
        assert!(!json.contains(SAMPLE_SENTINEL));
        assert!(!json.contains(SECONDARY_SENTINEL));
        assert!(!json.contains("\"sample\""));
        assert!(json.contains("target"));
    }

    #[test]
    fn sample_data_profile_json_preserves_current_payload() {
        let json = profile_json_for_prompt(DatasetAccessMode::SampleData, &profile());
        assert!(json.contains(SAMPLE_SENTINEL));
        assert!(json.contains(SECONDARY_SENTINEL));
    }

    #[test]
    fn structure_only_advisor_json_removes_top_values() {
        let json = column_advisor_json_for_prompt(DatasetAccessMode::StructureOnly, &advisor());
        assert!(!json.contains(TOP_VALUE_SENTINEL));
        assert!(!json.contains("top_values"));
        assert!(json.contains("cardinality"));
    }

    #[test]
    fn sample_data_advisor_json_preserves_top_values() {
        let json = column_advisor_json_for_prompt(DatasetAccessMode::SampleData, &advisor());
        assert!(json.contains(TOP_VALUE_SENTINEL));
    }

    #[test]
    fn default_mode_is_structure_only_and_round_trips_snake_case() {
        assert_eq!(
            DatasetAccessMode::default(),
            DatasetAccessMode::StructureOnly
        );
        assert_eq!(DatasetAccessMode::StructureOnly.as_str(), "structure_only");
        assert_eq!(DatasetAccessMode::SampleData.as_str(), "sample_data");
        assert_eq!(
            DatasetAccessMode::from_str("sample_data"),
            Some(DatasetAccessMode::SampleData)
        );
        assert_eq!(DatasetAccessMode::from_str("unknown"), None);
        assert_eq!(
            serde_json::to_string(&DatasetAccessMode::SampleData).unwrap(),
            "\"sample_data\""
        );
    }
}
