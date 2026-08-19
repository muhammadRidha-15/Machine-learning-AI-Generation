use std::sync::{Arc, Mutex};
use crate::db::Database;
use crate::sidecar::client::PythonSidecarClient;
use crate::ai::router::Router9;
use crate::models::{DatasetProfile, SessionInfo, TokenUsage};

pub struct AppState {
    pub db: Arc<Mutex<Database>>,
    pub python_client: Arc<PythonSidecarClient>,
    pub ai_router: Arc<Mutex<Router9>>,
    pub current_csv: Mutex<Option<String>>,
    pub python_session_id: Mutex<Option<String>>,
    pub dataset_profile: Mutex<Option<DatasetProfile>>,
    pub current_session: Mutex<Option<SessionInfo>>,
    pub token_usage: Mutex<TokenUsage>,
}

impl AppState {
    pub fn new(db: Database) -> Self {
        AppState {
            db: Arc::new(Mutex::new(db)),
            python_client: Arc::new(PythonSidecarClient::new("http://127.0.0.1:47821")),
            ai_router: Arc::new(Mutex::new(Router9::default())),
            current_csv: Mutex::new(None),
            python_session_id: Mutex::new(None),
            dataset_profile: Mutex::new(None),
            current_session: Mutex::new(None),
            token_usage: Mutex::new(TokenUsage::default()),
        }
    }

    #[allow(dead_code)]
    pub fn track_usage(&self, prompt: u64, completion: u64) -> TokenUsage {
        let mut usage = self.token_usage.lock().unwrap_or_else(|e| e.into_inner());
        usage.add(prompt, completion);
        usage.clone()
    }

    pub fn track_usage_and_emit(&self, app: &tauri::AppHandle, prompt: u64, completion: u64) -> TokenUsage {
        use tauri::Emitter;
        let mut usage = self.token_usage.lock().unwrap_or_else(|e| e.into_inner());
        usage.add(prompt, completion);
        let payload = usage.clone();
        drop(usage);
        let _ = app.emit("token-usage-updated", &payload);
        payload
    }
}
