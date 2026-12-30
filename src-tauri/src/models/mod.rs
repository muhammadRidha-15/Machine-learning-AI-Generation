// filepath: src/models/mod.rs

pub mod chat;
pub(crate) mod algorithm_change;
pub mod dataset;
pub mod memory;
pub mod packages;
pub mod pipeline;
pub(crate) mod step_parameters;
pub mod project;
pub mod project_persistence;
pub mod token;

pub use chat::{ChatMessagePayload, ChatResult, StepContext};
pub use dataset::{ColumnAdvisorResult, DatasetProfile, SessionInfo};
pub use memory::{
    CreatePromptPatchInput, RelevantMemories, SaveCustomStepInput, SaveFailureInput,
    UpsertChatContextInput,
};
pub use packages::{PackageActionResponse, PackageItem, PackageListResponse};
pub use pipeline::{
    CustomStepAnalysisResult, DatasetAlgorithmCandidate, InterviewChatMessage, InterviewResponse,
    LabelTransform, ObjectiveResult, ObjectiveSpec, PlannedStep, RawPlannedStep,
    RecommendedAlgorithm, RegenerateResult, StepParameter, StepResult,
};
pub use project::{
    EngineCompatibility, ProjectArtifact, ProjectDataset, ProjectImportResult, ProjectManifest,
    ProjectReplayState, ProjectSchemaCompatibility, ProjectSchemaValidation, ProjectSession,
    ProjectSessionCatalogStep, ProjectStep, ProjectValidationFailure, EXECUTION_MANIFEST_VERSION,
    PROJECT_SCHEMA_VERSION,
};
pub(crate) use project_persistence::{
    schema_contract, validate_schema_contract, DiscardPreparedArchiveArgs, DiscardPreparedArchiveDto,
    PrepareProjectArchiveArgs, PreparedArchiveDto, ProjectBaselineDto, PublicationOutcomeDto,
    PublishProjectArchiveArgs, ReconcileUncertainPublicationArgs, SchemaContractDto,
    TargetInspectionDto,
};
pub use token::TokenUsage;
