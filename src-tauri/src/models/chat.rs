// filepath: src/models/chat.rs

use serde::{Deserialize, Serialize};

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

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ChatResult {
    pub message: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub related_step_id: Option<String>,
}

