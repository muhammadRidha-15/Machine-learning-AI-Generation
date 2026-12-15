// filepath: src-tauri/src/state.rs

use crate::ai::router::Router9;
use crate::db::Database;
use crate::sidecar::client::PythonSidecarClient;
use crate::workspace::close_guard::CloseGuardRegistry;
use crate::workspace::project_artifact_store::ProjectArtifactStore;
use crate::workspace::project_file_store::ProjectFileStore;
use crate::workspace::step_catalog::CatalogMode;
use crate::workspace::WorkspaceSession;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tokio::sync::watch;

struct StepCancelEntry {
    sender: watch::Sender<bool>,
    kernel_active: Arc<AtomicBool>,
    active_session_id: Arc<Mutex<Option<String>>>,
}

#[derive(Default)]
struct StepCancelRegistry {
    entries: Mutex<HashMap<String, StepCancelEntry>>,
}

pub(crate) struct StepCancelGuard {
    step_id: String,
    registry: Arc<StepCancelRegistry>,
    sender: watch::Sender<bool>,
    receiver: watch::Receiver<bool>,
    kernel_active: Arc<AtomicBool>,
    active_session_id: Arc<Mutex<Option<String>>>,
}

impl StepCancelGuard {
    pub(crate) fn is_cancelled(&self) -> bool {
        *self.receiver.borrow()
    }

    pub(crate) fn set_kernel_active(&self, active: bool) {
        self.kernel_active.store(active, Ordering::SeqCst);
    }

    pub(crate) fn set_active_session_id(&self, session_id: Option<&str>) {
        *self
            .active_session_id
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner()) =
            session_id.map(str::to_owned);
    }

    pub(crate) async fn cancelled(&mut self) {
        if self.is_cancelled() {
            return;
        }
        let _ = self.receiver.changed().await;
    }

    pub(crate) async fn run_cancellable<T>(
        &mut self,
        future: impl std::future::Future<Output = T>,
    ) -> Option<T> {
        tokio::select! {
            biased;
            _ = self.cancelled() => None,
            result = future => Some(result),
        }
    }
}

impl Drop for StepCancelGuard {
    fn drop(&mut self) {
        let mut entries = self
            .registry
            .entries
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if entries
            .get(&self.step_id)
            .is_some_and(|entry| entry.sender.same_channel(&self.sender))
        {
            entries.remove(&self.step_id);
        }
    }
}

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
    step_cancels: Arc<StepCancelRegistry>,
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
            step_cancels: Arc::new(StepCancelRegistry::default()),
        })
    }

    pub(crate) fn register_step_cancel(&self, step_id: &str) -> StepCancelGuard {
        let (sender, receiver) = watch::channel(false);
        let kernel_active = Arc::new(AtomicBool::new(false));
        let active_session_id = Arc::new(Mutex::new(None));
        {
            let mut entries = self
                .step_cancels
                .entries
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            entries.insert(
                step_id.to_string(),
                StepCancelEntry {
                    sender: sender.clone(),
                    kernel_active: Arc::clone(&kernel_active),
                    active_session_id: Arc::clone(&active_session_id),
                },
            );
        }
        StepCancelGuard {
            step_id: step_id.to_string(),
            registry: Arc::clone(&self.step_cancels),
            sender,
            receiver,
            kernel_active,
            active_session_id,
        }
    }

    pub(crate) fn cancel_step(&self, step_id: &str) -> (bool, bool, Option<String>) {
        let entries = self
            .step_cancels
            .entries
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        match entries.get(step_id) {
            Some(entry) => {
                let _ = entry.sender.send(true);
                let session_id = entry
                    .active_session_id
                    .lock()
                    .unwrap_or_else(|poisoned| poisoned.into_inner())
                    .clone();
                (
                    true,
                    entry.kernel_active.load(Ordering::SeqCst),
                    session_id,
                )
            }
            None => (false, false, None),
        }
    }

    #[cfg(test)]
    pub(crate) fn has_step_cancel(&self, step_id: &str) -> bool {
        self.step_cancels
            .entries
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .contains_key(step_id)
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
    fn step_cancel_registry_signals_and_guard_cleans_entry() {
        let state = AppState::test_state(open_test_db()).expect("create state");
        let guard = state.register_step_cancel("step-1");
        guard.set_kernel_active(true);
        guard.set_active_session_id(Some("kernel-session"));
        assert!(state.has_step_cancel("step-1"));
        assert_eq!(
            state.cancel_step("step-1"),
            (true, true, Some("kernel-session".to_string()))
        );
        assert!(guard.is_cancelled());
        drop(guard);
        assert!(!state.has_step_cancel("step-1"));
        assert_eq!(state.cancel_step("step-1"), (false, false, None));
    }

    #[tokio::test]
    async fn step_cancel_registry_wakes_waiter_and_ignores_unknown_step() {
        let state = AppState::test_state(open_test_db()).expect("create state");
        let mut guard = state.register_step_cancel("step-2");
        let (signalled, kernel_active, session_id) = state.cancel_step("step-2");
        assert!(signalled);
        assert!(!kernel_active);
        assert_eq!(session_id, None);
        tokio::time::timeout(std::time::Duration::from_millis(100), guard.cancelled())
            .await
            .expect("cancel waiter wakes");
        assert_eq!(state.cancel_step("missing"), (false, false, None));
    }

    #[test]
    fn bootstrap_uses_the_fallible_database_accessor() {
        let bootstrap = include_str!("lib.rs");

        assert!(bootstrap.contains("s.db()"));
        assert!(!bootstrap.contains("s.db.lock()"));
    }
}
