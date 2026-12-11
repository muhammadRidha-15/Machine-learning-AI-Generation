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
    /// Legacy only: how old projects stored "metadata-only" before column review existed.
    /// Kept so stored "structure_only" values still parse; new projects never select it.
    StructureOnly,
    /// Legacy only: how old projects stored "allow sample data" before column review existed.
    /// Kept so stored "sample_data" values still parse; new projects never select it.
    SampleData,
    /// Explicit column review created a project-scoped CSV.
    #[default]
    ReviewedColumns,
}

impl DatasetAccessMode {
    pub(crate) const fn as_str(self) -> &'static str {
        match self {
            Self::StructureOnly => "structure_only",
            Self::SampleData => "sample_data",
            Self::ReviewedColumns => "reviewed_columns",
        }
    }

    pub(crate) fn from_str(value: &str) -> Option<Self> {
        match value {
            "structure_only" => Some(Self::StructureOnly),
            "sample_data" => Some(Self::SampleData),
            "reviewed_columns" => Some(Self::ReviewedColumns),
            _ => None,
        }
    }

    /// Returns the profile that may be rendered into an AI prompt.
    pub(crate) fn profile_for_prompt(self, profile: &DatasetProfile) -> DatasetProfile {
        let mut filtered = profile.clone();
        if self == Self::StructureOnly {
            filtered.sample = serde_json::Value::Null;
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
            text_cols: vec![],
            unique_counts: serde_json::json!({"umur": 100}),
            sample: serde_json::json!([{ "umur": SAMPLE_SENTINEL }]),
            problem_type: Some("classification".into()),
            target_candidates: vec!["target".into()],
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE_SENTINEL: &str = "SAMPLE_ROW_SENTINEL_932";
    const TOP_VALUE_SENTINEL: &str = "TOP_VALUE_SENTINEL_932";

    fn profile() -> DatasetProfile {
        DatasetProfile {
            shape: vec![100, 3],
            columns: vec!["a".into(), "b".into(), "target".into()],
            dtypes: serde_json::json!({"a": "int64"}),
            missing_values: serde_json::json!({"a": 0}),
            missing_ratio: serde_json::json!({"a": 0.0}),
            numeric_cols: vec!["a".into()],
            categorical_cols: vec!["b".into()],
            text_cols: vec![],
            unique_counts: serde_json::json!({"b": 2}),
            sample: serde_json::json!([{ "a": SAMPLE_SENTINEL, "b": "x" }]),
            problem_type: Some("classification".into()),
            target_candidates: vec!["target".into()],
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
            avg_chars: None,
            avg_words: None,
            unique_ratio: None,
            empty_ratio: None,
            recommended_imputer: None,
            imputer_reason: None,
        }]
    }

    #[test]
    fn structure_only_profile_json_removes_sample() {
        let json = profile_json_for_prompt(DatasetAccessMode::StructureOnly, &profile());
        assert!(!json.contains(SAMPLE_SENTINEL));
        assert!(!json.contains("\"sample\""));
        assert!(json.contains("target"));
    }

    #[test]
    fn sample_data_profile_json_preserves_current_payload() {
        let json = profile_json_for_prompt(DatasetAccessMode::SampleData, &profile());
        assert!(json.contains(SAMPLE_SENTINEL));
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

    const TEXT_SAMPLE_SENTINEL: &str = "TEXT_RAW_ROW_SENTINEL_944";

    fn text_profile() -> DatasetProfile {
        DatasetProfile {
            shape: vec![100, 2],
            columns: vec!["review".into(), "target".into()],
            dtypes: serde_json::json!({"review": "text"}),
            missing_values: serde_json::json!({"review": 0}),
            missing_ratio: serde_json::json!({"review": 0.0}),
            numeric_cols: vec![],
            categorical_cols: vec![],
            text_cols: vec!["review".into()],
            unique_counts: serde_json::json!({}),
            sample: serde_json::json!([{ "review": TEXT_SAMPLE_SENTINEL }]),
            problem_type: Some("classification".into()),
            target_candidates: vec!["target".into()],
        }
    }

    fn text_advisor() -> Vec<ColumnAdvisorResult> {
        vec![ColumnAdvisorResult {
            column: "review".into(),
            dtype: "text".into(),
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
            cardinality: None,
            top_values: Some(vec![serde_json::json!(TEXT_SAMPLE_SENTINEL)]),
            has_high_cardinality: None,
            recommended_encoder: None,
            encoder_reason: None,
            avg_chars: Some(42.5),
            avg_words: Some(8.0),
            unique_ratio: Some(0.95),
            empty_ratio: Some(0.01),
            recommended_imputer: None,
            imputer_reason: Some("No missing values".into()),
        }]
    }

    #[test]
    fn legacy_profile_json_without_text_cols_deserializes_to_empty_vec() {
        let parsed: DatasetProfile = serde_json::from_value(serde_json::json!({
            "shape": [1, 1],
            "columns": ["a"],
            "dtypes": {},
            "missing_values": {},
            "missing_ratio": {},
            "numeric_cols": [],
            "categorical_cols": [],
            "unique_counts": {},
            "sample": [],
            "problem_type": null,
            "target_candidates": [],
        }))
        .expect("legacy profile without text_cols");

        assert_eq!(parsed.text_cols, Vec::<String>::new());
    }

    #[test]
    fn structure_only_text_payload_keeps_aggregates_and_hides_raw_text() {
        let profile_json =
            profile_json_for_prompt(DatasetAccessMode::StructureOnly, &text_profile());
        assert!(!profile_json.contains(TEXT_SAMPLE_SENTINEL));
        assert!(!profile_json.contains("\"sample\""));
        assert!(profile_json.contains("\"text_cols\""));
        assert!(profile_json.contains("review"));

        let advisor_json =
            column_advisor_json_for_prompt(DatasetAccessMode::StructureOnly, &text_advisor());
        assert!(!advisor_json.contains(TEXT_SAMPLE_SENTINEL));
        assert!(!advisor_json.contains("top_values"));
        assert!(advisor_json.contains("\"dtype\": \"text\""));
        for key in ["avg_chars", "avg_words", "unique_ratio", "empty_ratio"] {
            assert!(advisor_json.contains(key), "missing text aggregate: {key}");
        }
    }

    #[test]
    fn default_mode_is_reviewed_columns_and_legacy_modes_round_trip_snake_case() {
        assert_eq!(
            DatasetAccessMode::default(),
            DatasetAccessMode::ReviewedColumns
        );
        assert_eq!(DatasetAccessMode::StructureOnly.as_str(), "structure_only");
        assert_eq!(DatasetAccessMode::SampleData.as_str(), "sample_data");
        assert_eq!(
            DatasetAccessMode::ReviewedColumns.as_str(),
            "reviewed_columns"
        );
        assert_eq!(
            DatasetAccessMode::from_str("structure_only"),
            Some(DatasetAccessMode::StructureOnly)
        );
        assert_eq!(
            DatasetAccessMode::from_str("sample_data"),
            Some(DatasetAccessMode::SampleData)
        );
        assert_eq!(DatasetAccessMode::from_str("unknown"), None);
        assert_eq!(
            serde_json::to_string(&DatasetAccessMode::SampleData).unwrap(),
            "\"sample_data\""
        );
        assert_eq!(
            serde_json::to_string(&DatasetAccessMode::ReviewedColumns).unwrap(),
            "\"reviewed_columns\""
        );
    }
}
