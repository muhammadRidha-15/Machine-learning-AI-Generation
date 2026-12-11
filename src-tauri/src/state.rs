// filepath: src-tauri/src/state.rs

use crate::ai::router::Router9;
use crate::db::Database;
use crate::sidecar::client::PythonSidecarClient;
use crate::workspace::close_guard::CloseGuardRegistry;
use crate::workspace::project_artifact_store::ProjectArtifactStore;
use crate::workspace::project_file_store::ProjectFileStore;
use crate::workspace::step_catalog::CatalogMode;
use crate::workspace::WorkspaceSession;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

#[derive(Clone)]
pub struct AppState {
    pub db: Arc<Mutex<Database>>,
    pub python_client: Arc<PythonSidecarClient>,
    pub ai_router: Arc<Mutex<Router9>>,
    pub session: WorkspaceSession,
    pub artifact_store: Arc<ProjectArtifactStore>,
    pub project_file_store: Arc<ProjectFileStore>,
    pub close_guard: Arc<Mutex<CloseGuardRegistry>>,
    pub catalog_mode: CatalogMode,
    workspace_operation: Arc<tokio::sync::Mutex<()>>,
}

impl AppState {
    #[cfg(test)]
    pub(crate) fn test_state(db: Database) -> Result<Self, String> {
        let root = std::env::temp_dir().join(format!("mlflow-artifacts-{}", uuid::Uuid::new_v4()));
        Self::new_with_artifact_root(db, root)
    }

    pub(crate) fn new_with_artifact_root(
        db: Database,
        artifact_root: PathBuf,
    ) -> Result<Self, String> {
        Ok(AppState {
            db: Arc::new(Mutex::new(db)),
            python_client: Arc::new(PythonSidecarClient::new("http://127.0.0.1:47821")),
            ai_router: Arc::new(Mutex::new(Router9::default())),
            session: WorkspaceSession::new(),
            artifact_store: Arc::new(ProjectArtifactStore::new(artifact_root)?),
            project_file_store: Arc::new(ProjectFileStore::new()),
            close_guard: Arc::new(Mutex::new(CloseGuardRegistry::new())),
            catalog_mode: CatalogMode::Interactive,
            workspace_operation: Arc::new(tokio::sync::Mutex::new(())),
        })
    }

    #[allow(dead_code)]
    pub(crate) fn with_catalog_mode(mut self, mode: CatalogMode) -> Self {
        self.catalog_mode = mode;
        self
    }

    pub(crate) fn db(&self) -> Result<std::sync::MutexGuard<'_, Database>, String> {
        self.db
            .lock()
            .map_err(|_| "Failed to acquire state lock: mutex poisoned".to_string())
    }

    pub(crate) fn workspace_operation(&self) -> Result<tokio::sync::MutexGuard<'_, ()>, String> {
        self.workspace_operation.try_lock()
            .map_err(|_| "WORKSPACE_BUSY: Tunggu operasi workspace selesai, lalu coba lagi.".to_string())
    }

    pub(crate) fn ai_router(&self) -> Result<std::sync::MutexGuard<'_, Router9>, String> {
        self.ai_router
            .lock()
            .map_err(|_| "Failed to acquire state lock: mutex poisoned".to_string())
    }

    pub(crate) fn close_guard(
        &self,
    ) -> Result<std::sync::MutexGuard<'_, CloseGuardRegistry>, String> {
        self.close_guard
            .lock()
            .map_err(|_| "Failed to acquire close guard lock: mutex poisoned".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    fn open_test_db() -> Database {
        Database::open(Path::new(":memory:")).expect("Failed to open in-memory DB")
    }

    #[test]
    fn test_app_state_lock_acquisition_and_scoping() {
        let state = AppState::test_state(open_test_db()).expect("create state");

        // Test normal acquisition and auto-drop
        {
            let guard = state.db();
            assert!(guard.is_ok());
        }

        {
            let guard = state.ai_router();
            assert!(guard.is_ok());
        }

        // Sequential re-acquisition succeeds (no deadlock)
        assert!(state.db().is_ok());
        assert!(state.ai_router().is_ok());
    }

    #[test]
    fn test_app_state_mutex_poison_recovery_graceful_error() {
        let state = AppState::test_state(open_test_db()).expect("create state");

        // Intentionally poison db mutex in a separate thread
        let db_arc = state.db.clone();
        let _ = std::thread::spawn(move || {
            let _guard = db_arc.lock().unwrap();
            panic!("Intentional panic to poison mutex");
        })
        .join();

        // Calling state.db() should gracefully return Err instead of panicking
        let result = state.db();
        assert!(result.is_err());
        assert_eq!(
            result.err().unwrap(),
            "Failed to acquire state lock: mutex poisoned"
        );
    }

    #[test]
    fn bootstrap_uses_the_fallible_database_accessor() {
        let bootstrap = include_str!("lib.rs");

        assert!(bootstrap.contains("s.db()"));
        assert!(!bootstrap.contains("s.db.lock()"));
    }
}
