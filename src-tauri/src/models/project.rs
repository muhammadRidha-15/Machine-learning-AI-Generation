// filepath: src-tauri/src/models/project.rs

use serde::{Deserialize, Serialize};

use crate::ai::DatasetAccessMode;

use super::{ObjectiveSpec, StepParameter};

pub use crate::workspace::project_schema_registry::ACTIVE_PROJECT_SCHEMA_VERSION as PROJECT_SCHEMA_VERSION;
pub const EXECUTION_MANIFEST_VERSION: u32 = 1;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ProjectSchemaCompatibility {
    Current,
    Migratable,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSchemaValidation {
    pub file_schema_version: u32,
    pub active_schema_version: u32,
    pub compatibility: ProjectSchemaCompatibility,
    pub migration_path: Vec<u32>,
    pub requires_resave: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectValidationFailure {
    pub code: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectStep {
    pub id: String,
    pub step_type: String,
    pub step_name: String,
    pub step_order: i32,
    pub reason: Option<String>,
    pub technique_reason: Option<String>,
    pub recommended_technique: Option<String>,
    pub status: String,
    pub user_decision: Option<String>,
    pub generated_script: Option<String>,
    pub parameters: Option<Vec<StepParameter>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub render_mode: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectManifest {
    pub project_schema_version: u32,
    pub engine_compatibility: EngineCompatibility,
    pub dataset: ProjectDataset,
    pub objective: Option<ObjectiveSpec>,
    pub session: ProjectSession,
    pub steps: Vec<ProjectStep>,
    pub execution_manifest: serde_json::Value,
    pub artifacts: Vec<ProjectArtifact>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EngineCompatibility {
    pub minimum_execution_manifest_version: u32,
    pub execution_engine: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectDataset {
    pub archive_path: String,
    pub sha256: String,
    pub source_path_hint: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProjectSessionCatalogStep {
    pub step_type: String,
    pub display_name: String,
    pub phase: String,
    pub description: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_technique: Option<String>,
    #[serde(default = "default_session_catalog_origin")]
    pub origin: String,
}

fn default_session_catalog_origin() -> String {
    "candidate".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectSession {
    #[serde(default)]
    pub training_started: Option<bool>,
    pub dataset_name: String,
    pub algorithm: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dataset_access_mode: Option<DatasetAccessMode>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub session_step_catalog: Vec<ProjectSessionCatalogStep>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectArtifact {
    #[serde(default)]
    pub artifact_id: String,
    pub kind: String,
    pub path: String,
    pub sha256: String,
    #[serde(default)]
    pub byte_size: u64,
    #[serde(default)]
    pub regenerable: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectReplayState {
    pub status: String,
    pub failed_step_id: Option<String>,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectImportResult {
    pub session_id: String,
    pub dataset_path: String,
    pub replay: ProjectReplayState,
    pub validation: ProjectSchemaValidation,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dataset_access_mode: Option<DatasetAccessMode>,
}
