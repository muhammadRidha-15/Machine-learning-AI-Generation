use std::sync::{Arc, Mutex};
use crate::db::Database;
use crate::sidecar::client::PythonSidecarClient;
use crate::ai::router::Router9;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DatasetProfile {
    pub shape: Vec<i64>,
    pub columns: Vec<String>,
    pub dtypes: serde_json::Value,
    pub missing_values: serde_json::Value,
    pub missing_ratio: serde_json::Value,
    pub numeric_cols: Vec<String>,
    pub categorical_cols: Vec<String>,
    pub unique_counts: serde_json::Value,
    pub sample: serde_json::Value,
    pub problem_type: Option<String>,
    pub target_candidates: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionInfo {
    pub id: String,
    pub dataset_name: String,
}

pub struct AppState {
    pub db: Arc<Mutex<Database>>,
    pub python_client: Arc<PythonSidecarClient>,
    pub ai_router: Arc<Mutex<Router9>>,
    pub current_csv: Mutex<Option<String>>,
    pub python_session_id: Mutex<Option<String>>,
    pub dataset_profile: Mutex<Option<DatasetProfile>>,
    pub current_session: Mutex<Option<SessionInfo>>,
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
        }
    }
}
