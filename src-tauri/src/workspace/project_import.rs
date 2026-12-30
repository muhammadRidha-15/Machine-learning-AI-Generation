// filepath: src-tauri/src/workspace/project_import.rs
//
// Transactional archive import. This module keeps all mutable import work
// private until the source has been re-verified immediately before promotion.

use std::path::{Path, PathBuf};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use std::time::{Duration, Instant};

use uuid::Uuid;

use crate::models::{DatasetProfile, ProjectImportResult, ProjectReplayState, SessionInfo};
use crate::state::AppState;
use crate::workspace::project_archive::{
    read_project_archive_with_budget, stage_project_artifacts_with_budget, RestoredProject,
};
use crate::workspace::project_artifact_store::ImportArtifactTransaction;
use crate::workspace::project_file_store::BoundProjectSource;
use crate::workspace::project_schema_registry::{ArchiveValidationBudget, ProjectValidationError};

const IMPORT_TIMEOUT: Duration = Duration::from_secs(30);

pub(crate) struct ImportSupervisor {
    deadline: Instant,
    cancelled: Arc<AtomicBool>,
}

impl ImportSupervisor {
    pub(crate) fn new(timeout: Duration) -> Self {
        Self {
            deadline: Instant::now() + timeout,
            cancelled: Arc::new(AtomicBool::new(false)),
        }
    }

    #[cfg(test)]
    pub(crate) fn cancel(&self) {
        self.cancelled.store(true, Ordering::Release);
    }

    fn check_status(&self) -> Result<(), ProjectValidationError> {
        if self.cancelled.load(Ordering::Acquire) {
            return Err(ProjectValidationError::new(
                "import-cancelled",
                "Import proyek dibatalkan sebelum promotion.",
            ));
        }
        if Instant::now() > self.deadline {
            return Err(ProjectValidationError::new(
                "import-timeout",
                "Import proyek melewati batas waktu keamanan.",
            ));
        }
        Ok(())
    }
}

impl ArchiveValidationBudget for ImportSupervisor {
    fn checkpoint(&mut self) -> Result<(), ProjectValidationError> {
        self.check_status()
    }
}

struct TemporaryImportState {
    restored: RestoredProject,
    artifact_transaction: ImportArtifactTransaction,
    project_dir: PathBuf,
    dataset_path: PathBuf,
    session_id: String,
}

impl TemporaryImportState {
    fn stage(
        source: &BoundProjectSource,
        app_data_dir: &Path,
        state: &AppState,
        supervisor: &mut ImportSupervisor,
    ) -> Result<Self, String> {
        supervisor.check_status().map_err(project_import_failure)?;
        let restored = read_project_archive_with_budget(source.path(), supervisor)
            .map_err(project_import_failure)?;
        state.project_file_store.verify_import_source(source)?;
        supervisor.check_status().map_err(project_import_failure)?;

        let artifact_transaction = state.artifact_store.begin_import()?;
        if let Err(error) = stage_project_artifacts_with_budget(
            source.path(),
            &restored.manifest,
            &state.artifact_store,
            &artifact_transaction,
            supervisor,
        ) {
            return Err(rollback_artifacts(
                state,
                &artifact_transaction,
                project_import_failure(error),
            ));
        }
        if let Err(error) = state.project_file_store.verify_import_source(source) {
            return Err(rollback_artifacts(state, &artifact_transaction, error));
        }
        supervisor.check_status().map_err(|error| {
            rollback_artifacts(state, &artifact_transaction, project_import_failure(error))
        })?;

        let session_id = Uuid::new_v4().to_string();
        let project_dir = app_data_dir.join("projects").join(&session_id);
        let dataset_path = project_dir.join("primary.csv");
        let result = (|| -> Result<(), String> {
            std::fs::create_dir_all(&project_dir)
                .map_err(|error| format!("Tidak dapat menyiapkan proyek: {error}"))?;
            std::fs::write(&dataset_path, &restored.dataset)
                .map_err(|error| format!("Tidak dapat memulihkan dataset: {error}"))?;
            Ok(())
        })();
        if let Err(error) = result {
            let error = rollback_artifacts(state, &artifact_transaction, error);
            return Err(cleanup_project_dir(&project_dir, error));
        }
        Ok(Self {
            restored,
            artifact_transaction,
            project_dir,
            dataset_path,
            session_id,
        })
    }

    fn promote(
        self,
        source: &BoundProjectSource,
        state: &AppState,
        supervisor: &ImportSupervisor,
    ) -> Result<CommittedImport, String> {
        supervisor.check_status().map_err(project_import_failure)?;
        if let Err(error) = state.project_file_store.verify_import_source(source) {
            return Err(self.rollback(state, error));
        }
        let dataset_path = self.dataset_path.to_string_lossy().to_string();
        let payload_result = (|| -> Result<(), String> {
            let mut db = state.db()?;
            db.restore_project_session(
                &self.session_id,
                &self.restored.manifest.session.dataset_name,
                &dataset_path,
                self.restored
                    .manifest
                    .objective
                    .as_ref()
                    .map(|objective| objective.problem_type.as_str()),
                self.restored.manifest.session.algorithm.as_deref(),
                self.restored.manifest.session.dataset_access_mode,
                &self.restored.manifest.steps,
                &self.restored.manifest.session.session_step_catalog,
            )
            .map_err(|error| error.to_string())?;
            db.restore_training_history(&self.session_id, self.restored.manifest.session.training_started)?;
            if let Some(spec) = &self.restored.manifest.objective { db.save_session_objective(&self.session_id, spec)?; }
            Ok(())
        })();
        if let Err(error) = payload_result {
            return Err(self.rollback(state, error));
        }
        if let Err(error) = state
            .artifact_store
            .promote(&self.artifact_transaction, &self.session_id)
        {
            let cleanup_error = match state.db() {
                Ok(mut db) => db
                    .discard_restored_project_session(&self.session_id)
                    .map_err(|cleanup| cleanup.to_string()),
                Err(cleanup) => Err(cleanup),
            };
            let failure = match cleanup_error {
                Ok(()) => error,
                Err(cleanup) => format!("{error}; cleanup payload staging gagal: {cleanup}"),
            };
            return Err(cleanup_project_dir(&self.project_dir, failure));
        }
        Ok(CommittedImport {
            restored: self.restored,
            dataset_path,
            session_id: self.session_id,
        })
    }

    fn rollback(self, state: &AppState, failure: String) -> String {
        cleanup_project_dir(
            &self.project_dir,
            rollback_artifacts(state, &self.artifact_transaction, failure),
        )
    }
}

struct CommittedImport {
    restored: RestoredProject,
    dataset_path: String,
    session_id: String,
}

struct ImportedWorkspaceBootstrap {
    python_session_id: String,
    profile: DatasetProfile,
    replay: ProjectReplayState,
}

pub(crate) async fn import_project_from_archive<F>(
    source_path: &str,
    app_data_dir: &Path,
    state: &AppState,
    report_progress: F,
) -> Result<ProjectImportResult, String>
where
    F: Fn(serde_json::Value) -> Result<(), String>,
{
    let mut supervisor = ImportSupervisor::new(IMPORT_TIMEOUT);
    import_project_with_supervisor(
        source_path,
        app_data_dir,
        state,
        &mut supervisor,
        report_progress,
    )
    .await
}

async fn import_project_with_supervisor<F>(
    source_path: &str,
    app_data_dir: &Path,
    state: &AppState,
    supervisor: &mut ImportSupervisor,
    report_progress: F,
) -> Result<ProjectImportResult, String>
where
    F: Fn(serde_json::Value) -> Result<(), String>,
{
    let source = state
        .project_file_store
        .bind_import_source(Path::new(source_path))?;
    let old_python_session_id = state.session.get_python_session_id()?;
    let temporary = TemporaryImportState::stage(&source, app_data_dir, state, supervisor)?;
    let bootstrap = match bootstrap_staged_import(&temporary, state, &report_progress).await {
        Ok(bootstrap) => bootstrap,
        Err(error) => return Err(temporary.rollback(state, error)),
    };
    let new_python_session_id = bootstrap.python_session_id.clone();
    let committed = match temporary.promote(&source, state, supervisor) {
        Ok(committed) => committed,
        Err(error) => {
            if let Err(cleanup) = state.python_client.end_session(&new_python_session_id).await {
                eprintln!("[import] Failed to clean up staged kernel: {cleanup}");
            }
            return Err(error);
        }
    };
    let result = activate_promoted_workspace(committed, bootstrap, state);
    let cleanup_id = if result.is_ok() {
        old_python_session_id.filter(|id| id != &new_python_session_id)
    } else {
        Some(new_python_session_id)
    };
    if let Some(id) = cleanup_id {
        if let Err(cleanup) = state.python_client.end_session(&id).await {
            eprintln!("[import] Failed to clean up kernel: {cleanup}");
        }
    }
    result
}

async fn bootstrap_staged_import<F>(
    temporary: &TemporaryImportState,
    state: &AppState,
    report_progress: &F,
) -> Result<ImportedWorkspaceBootstrap, String>
where
    F: Fn(serde_json::Value) -> Result<(), String>,
{
    report_progress(serde_json::json!({ "stage": "kernel", "status": "running" }))?;
    let target_column = temporary
        .restored
        .manifest
        .objective
        .as_ref()
        .map(|objective| objective.target_column.as_str());
    let (python_session_id, raw_profile) = state
        .python_client
        .create_session(&temporary.dataset_path.to_string_lossy(), target_column)
        .await
        .map_err(|error| format!("Bootstrap kernel proyek gagal: {error}"))?;
    let result = finish_bootstrap(temporary, state, report_progress, &python_session_id, raw_profile).await;
    if result.is_err() {
        if let Err(cleanup) = state.python_client.end_session(&python_session_id).await {
            eprintln!("[import] Failed to clean up staged kernel: {cleanup}");
        }
    }
    result
}

async fn finish_bootstrap<F>(
    temporary: &TemporaryImportState,
    state: &AppState,
    report_progress: &F,
    python_session_id: &str,
    raw_profile: serde_json::Value,
) -> Result<ImportedWorkspaceBootstrap, String>
where
    F: Fn(serde_json::Value) -> Result<(), String>,
{
    let profile: DatasetProfile = serde_json::from_value(raw_profile)
        .map_err(|error| format!("Profil proyek tidak valid: {error}"))?;
    report_progress(serde_json::json!({ "stage": "replaying", "status": "running" }))?;
    let replay = match state
        .python_client
        .replay_session_manifest(
            &python_session_id,
            &temporary.restored.replay_manifest,
        )
        .await
    {
        Ok(report) if report.get("success").and_then(serde_json::Value::as_bool) == Some(true) => {
            ProjectReplayState {
                status: "success".to_string(),
                failed_step_id: None,
                message: None,
            }
        }
        Ok(report) => return Err(format!(
            "Replay proyek gagal: {}",
            report
                .get("error")
                .and_then(serde_json::Value::as_str)
                .unwrap_or("status replay tidak valid")
        )),
        Err(error) => return Err(format!("Replay proyek gagal: {error}")),
    };
    report_progress(
        serde_json::json!({ "stage": "replayed", "status": replay.status, "failed_step_id": replay.failed_step_id }),
    )?;
    Ok(ImportedWorkspaceBootstrap {
        python_session_id: python_session_id.to_string(),
        profile,
        replay,
    })
}

fn activate_promoted_workspace(
    committed: CommittedImport,
    bootstrap: ImportedWorkspaceBootstrap,
    state: &AppState,
) -> Result<ProjectImportResult, String> {
    let CommittedImport {
        restored,
        dataset_path,
        session_id,
    } = committed;
    let session = SessionInfo {
        id: session_id.clone(),
        dataset_name: restored.manifest.session.dataset_name.clone(),
    };
    let dataset_access_mode = restored.manifest.session.dataset_access_mode;
    activate_restored_workspace(
        state,
        &dataset_path,
        Some(bootstrap.python_session_id),
        Some(bootstrap.profile),
        session,
        restored.manifest.objective.clone(),
        dataset_access_mode,
    )?;
    Ok(ProjectImportResult {
        session_id,
        dataset_path,
        replay: bootstrap.replay,
        validation: restored.schema_validation,
        dataset_access_mode,
    })
}

fn activate_restored_workspace(
    state: &AppState,
    dataset_path: &str,
    python_session_id: Option<String>,
    profile: Option<DatasetProfile>,
    session: SessionInfo,
    objective: Option<crate::models::ObjectiveSpec>,
    dataset_access_mode: Option<crate::ai::DatasetAccessMode>,
) -> Result<(), String> {
    state.session.restore_import(
        dataset_path.to_string(),
        python_session_id,
        profile,
        session,
        dataset_access_mode,
    )?;
    if let Some(objective) = objective {
        state
            .session
            .set_target_column(objective.target_column.clone())?;
        state.session.set_objective_spec(objective)?;
    }
    Ok(())
}

fn rollback_artifacts(
    state: &AppState,
    transaction: &ImportArtifactTransaction,
    failure: String,
) -> String {
    match state.artifact_store.rollback(transaction) {
        Ok(()) => failure,
        Err(cleanup) => format!("{failure}; cleanup artifact staging gagal: {cleanup}"),
    }
}

fn cleanup_project_dir(project_dir: &Path, failure: String) -> String {
    if !project_dir.exists() {
        return failure;
    }
    match std::fs::remove_dir_all(project_dir) {
        Ok(()) => failure,
        Err(cleanup) => format!("{failure}; cleanup project staging gagal: {cleanup}"),
    }
}

fn project_import_failure(error: ProjectValidationError) -> String {
    serde_json::to_string(&error.into_failure()).unwrap_or_else(|_| {
        "{\"code\":\"invalid-archive\",\"reason\":\"Archive proyek tidak dapat divalidasi.\"}"
            .to_string()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cancelled_supervisor_rejects_work_before_promotion() {
        let supervisor = ImportSupervisor::new(Duration::from_secs(1));
        supervisor.cancel();

        assert_eq!(
            supervisor
                .check_status()
                .expect_err("cancelled import")
                .code(),
            "import-cancelled"
        );
    }

    #[test]
    fn expired_supervisor_rejects_work_before_promotion() {
        let supervisor = ImportSupervisor::new(Duration::ZERO);

        assert_eq!(
            supervisor
                .check_status()
                .expect_err("expired import")
                .code(),
            "import-timeout"
        );
    }
}
