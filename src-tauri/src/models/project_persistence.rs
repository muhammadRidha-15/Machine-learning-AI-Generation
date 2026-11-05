// filepath: src-tauri/src/models/project_persistence.rs

use serde::{Deserialize, Serialize};

use crate::workspace::project_file_store::ProjectFileFingerprint;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SchemaContractDto {
    pub active_schema_version: u32,
    pub requires_resave: bool,
    pub reconciliation_token: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProjectBaselineDto {
    pub target_path: String,
    pub fingerprint: ProjectFileFingerprint,
    pub observed_at_revision: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TargetInspectionDto {
    pub target_path: String,
    pub target_exists: bool,
    pub target_kind: String,
    pub native_overwrite_capability: String,
    pub create_only_capability: String,
    pub baseline: Option<ProjectBaselineDto>,
    pub inspected_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PrepareProjectArchiveArgs {
    pub operation_id: String,
    pub target_path: String,
    pub project_revision: u64,
    pub schema: SchemaContractDto,
    #[serde(default)]
    pub source_baseline: Option<ProjectBaselineDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PreparedArchiveDto {
    pub operation_id: String,
    pub prepared_archive_id: String,
    pub staging_path: String,
    pub target_path: String,
    pub project_revision: u64,
    pub schema: SchemaContractDto,
    pub source_baseline: Option<ProjectBaselineDto>,
    pub archive_fingerprint: String,
    pub staging_handle_state: String,
    pub baseline_handle_state: String,
    pub prepared_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PublishProjectArchiveArgs {
    pub operation_id: String,
    pub prepared_archive_id: String,
    pub target_path: String,
    pub schema: SchemaContractDto,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DiscardPreparedArchiveArgs {
    pub operation_id: String,
    pub prepared_archive_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DiscardPreparedArchiveDto {
    pub operation_id: String,
    pub prepared_archive_id: String,
    pub status: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ReconcileUncertainPublicationArgs {
    pub operation_id: String,
    pub target_path: String,
    pub expected_archive_fingerprint: String,
    pub expected_project_revision: u64,
    pub expected_schema: SchemaContractDto,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub(crate) enum PublicationOutcomeDto {
    VerifiedSuccess { baseline: ProjectBaselineDto },
    Conflict { reason: String },
    OverwriteUnsupported { reason: String },
    PermissionDenied { os_code: Option<i32> },
    PublicationUnverified { os_code: Option<i32> },
}

pub(crate) fn schema_contract() -> SchemaContractDto {
    let version = crate::models::PROJECT_SCHEMA_VERSION;
    SchemaContractDto {
        active_schema_version: version,
        requires_resave: false,
        reconciliation_token: format!("schema-{version}-current"),
    }
}

pub(crate) fn validate_schema_contract(contract: &SchemaContractDto) -> Result<(), String> {
    let current = schema_contract();
    if contract != &current {
        return Err("registry-failed: Kontrak schema proyek sudah tidak berlaku.".to_string());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn schema_contract_round_trips_with_its_reconciliation_token() {
        let contract = schema_contract();
        let restored: SchemaContractDto =
            serde_json::from_str(&serde_json::to_string(&contract).expect("serialize"))
                .expect("deserialize");

        assert_eq!(restored, contract);
        assert!(validate_schema_contract(&restored).is_ok());
    }
}
