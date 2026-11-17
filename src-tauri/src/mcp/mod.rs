// filepath: src-tauri/src/mcp/mod.rs

mod server;

pub use server::MlflowMcpServer;

use rmcp::{ServiceExt, transport::stdio};
use std::sync::Arc;

use crate::state::AppState;

/// Jalankan MCP server via stdio. Di-spawn di background oleh lib.rs.
/// Stdout eksklusif untuk rmcp — pastikan tidak ada println! lain yang aktif.
pub async fn start(state: Arc<AppState>) -> anyhow::Result<()> {
    let server = MlflowMcpServer::new(state);
    let transport = stdio();
    server
        .serve(transport)
        .await
        .map_err(|e| anyhow::anyhow!("MCP server error: {e}"))?
        .waiting()
        .await
        .map(|_| ())
        .map_err(|e| anyhow::anyhow!("MCP server join error: {e}"))
}
