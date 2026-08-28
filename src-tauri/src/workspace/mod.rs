// filepath: src-tauri/src/workspace/mod.rs

pub mod pipeline_semantics;
pub mod session;

pub use pipeline_semantics::resolve_optimal_step_position_with_context;
pub use session::WorkspaceSession;
