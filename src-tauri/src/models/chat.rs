// filepath: src/models/chat.rs

use serde::{Deserialize, Serialize};

use crate::models::StepParameter;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatMessagePayload {
    pub id: i64,
    pub session_id: Option<String>,
    pub created_at: String,
    pub role: String,
    pub content: String,
    pub related_step_id: Option<String>,
    pub provider_used: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StepContext {
    pub step_id: String,
    pub step_type: String,
    pub step_name: String,
    pub status: String,
    pub technique: Option<String>,
    pub user_decision: Option<String>,
    pub generated_script: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatResult {
    pub intent: String,
    pub message: String,
    pub proposed_action: Option<String>,
    pub step_id: Option<String>,
    pub step_type: Option<String>,
    pub technique: Option<String>,
    pub step_name: Option<String>,
    pub target_position: Option<i32>,
    pub generated_script: Option<String>,
    pub instruction: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RegenerateResult {
    pub step_id: String,
    pub script: String,
    pub provider_used: String,
    pub parameters: Option<Vec<StepParameter>>,
}
