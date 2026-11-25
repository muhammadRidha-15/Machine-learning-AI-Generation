// filepath: src-tauri/src/mcp/server.rs

use rmcp::{
    ServerHandler,
    model::{Implementation, ServerCapabilities, ServerInfo},
};
use std::sync::Arc;

use crate::state::AppState;

#[derive(Clone)]
pub struct MlflowMcpServer {
    pub state: Arc<AppState>,
}

impl MlflowMcpServer {
    pub fn new(state: Arc<AppState>) -> Self {
        Self { state }
    }
}

impl ServerHandler for MlflowMcpServer {
    fn get_info(&self) -> ServerInfo {
        ServerInfo {
            capabilities: ServerCapabilities::default(),
            server_info: Implementation {
                name: "mlflow-studio".into(),
                version: env!("CARGO_PKG_VERSION").into(),
            },
            instructions: Some(
                "MLFlow Studio internal MCP server. Tools untuk pipeline ML akan ditambahkan nanti.".into(),
            ),
            ..ServerInfo::default()
        }
    }
}
