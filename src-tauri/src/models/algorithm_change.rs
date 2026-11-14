// filepath: src-tauri/src/models/algorithm_change.rs
use super::{DatasetProfile, ObjectiveSpec, PlannedStep};
use serde::Serialize;

#[derive(Serialize)]
pub struct AlgorithmChangeContext {
    pub(crate) session_id: String,
    pub(crate) fingerprint: String,
    pub(crate) training_started: Option<bool>,
}

#[derive(Serialize)]
pub struct AlgorithmChangeResult {
    pub(crate) spec: ObjectiveSpec,
    pub(crate) steps: Vec<PlannedStep>,
    pub(crate) profile: DatasetProfile,
    pub(crate) reset_required: bool,
}

#[derive(Serialize)]
pub struct PipelinePreviewResult {
    pub(crate) spec: ObjectiveSpec,
    pub(crate) steps: Vec<PlannedStep>,
    pub(crate) context: AlgorithmChangeContext,
}
