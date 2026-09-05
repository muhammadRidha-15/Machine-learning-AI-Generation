// filepath: src-tauri/src/state.rs

use std::sync::{Arc, Mutex};
use crate::db::Database;
use crate::sidecar::client::PythonSidecarClient;
use crate::ai::router::Router9;
use crate::workspace::WorkspaceSession;

#[derive(Clone)]
pub struct AppState {
    pub db: Arc<Mutex<Database>>,
    pub python_client: Arc<PythonSidecarClient>,
    pub ai_router: Arc<Mutex<Router9>>,
    pub session: WorkspaceSession,
}

impl AppState {
    pub fn new(db: Database) -> Self {
        AppState {
            db: Arc::new(Mutex::new(db)),
            python_client: Arc::new(PythonSidecarClient::new("http://127.0.0.1:47821")),
            ai_router: Arc::new(Mutex::new(Router9::default())),
            session: WorkspaceSession::new(),
        }
    }
}
