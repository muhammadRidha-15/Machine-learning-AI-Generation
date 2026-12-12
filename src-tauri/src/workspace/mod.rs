// filepath: src/workspace/mod.rs

pub(crate) mod pipeline_semantics;
pub(crate) mod project_archive;
pub(crate) mod project_artifact_store;
pub(crate) mod project_file_store;
pub(crate) mod project_import;
pub(crate) mod project_schema_registry;
pub(crate) mod evaluation_service;
pub(crate) mod quality_gate;
pub(crate) mod session;
pub(crate) mod step_catalog;
pub(crate) mod step_catalog_ordering;
pub(crate) mod step_catalog_service;
pub(crate) mod task_registry;
pub(crate) mod algorithm_change;
pub(crate) mod pipeline_preview;
pub(crate) mod close_guard;

#[allow(unused_imports)]
pub(crate) use pipeline_semantics::{
    resolve_optimal_step_position_with_catalog, resolve_optimal_step_position_with_context,
    validate_pipeline_order,
};
pub(crate) use session::WorkspaceSession;
