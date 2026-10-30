// filepath: src/commands/pipeline/export.rs

use std::{fs::File, io::Read, path::Path, time::UNIX_EPOCH};

use crate::models::{ProjectImportResult, ProjectReplayState, SessionInfo, PROJECT_SCHEMA_VERSION};
use crate::state::AppState;
use crate::workspace::project_archive::{
    read_project_archive, stage_project_artifacts, write_project_archive, ProjectArchiveInput,
};
use crate::workspace::project_schema_registry::ProjectValidationError;
use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager, State};
use uuid::Uuid;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ProjectFileFingerprint {
    file_size: u64,
    modified_at_ms: u128,
    file_identity: Option<String>,
    content_hash: String,
    object_kind: &'static str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ExportProjectResult {
    status: &'static str,
    active_path: String,
    exported_fingerprint: Option<ProjectFileFingerprint>,
    schema_version: String,
}

fn read_project_file_fingerprint(path: &Path) -> Result<ProjectFileFingerprint, String> {
    let metadata = std::fs::metadata(path)
        .map_err(|error| format!("Tidak dapat membaca metadata project export: {error}"))?;
    if !metadata.is_file() {
        return Err("Project export bukan regular file".to_string());
    }

    let modified_at_ms = metadata
        .modified()
        .map_err(|error| format!("Tidak dapat membaca waktu modifikasi project export: {error}"))?
        .duration_since(UNIX_EPOCH)
        .map_err(|error| format!("Waktu modifikasi project export tidak valid: {error}"))?
        .as_millis();
    let mut file = File::open(path).map_err(|error| {
        format!("Tidak dapat membuka project export untuk fingerprint: {error}")
    })?;
    let mut hasher = Sha256::new();
    let mut buffer = [0_u8; 8_192];

    loop {
        let bytes_read = file.read(&mut buffer).map_err(|error| {
            format!("Tidak dapat membaca project export untuk fingerprint: {error}")
        })?;
        if bytes_read == 0 {
            break;
        }
        hasher.update(&buffer[..bytes_read]);
    }

    Ok(ProjectFileFingerprint {
        file_size: metadata.len(),
        modified_at_ms,
        file_identity: None,
        content_hash: format!("{:x}", hasher.finalize()),
        object_kind: "regular-file",
    })
}

#[tauri::command]
pub async fn cmd_export_file(
    dest_path: String,
    source_path: Option<String>,
    content: Option<String>,
) -> Result<(), String> {
    if let Some(src) = source_path {
        std::fs::copy(&src, &dest_path)
            .map_err(|e| format!("Gagal menyalin file dataset: {}", e))?;
    } else if let Some(text) = content {
        std::fs::write(&dest_path, text)
            .map_err(|e| format!("Gagal menyimpan file kode: {}", e))?;
    } else {
        return Err("Tidak ada konten atau file sumber untuk diekspor".to_string());
    }
    Ok(())
}

#[tauri::command]
pub async fn cmd_export_dataset_from_session(
    dest_path: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let session_id_opt = state.session.get_python_session_id()?;
    let sid = session_id_opt.ok_or_else(|| "Tidak ada sesi Python aktif".to_string())?;

    let temp_csv = state
        .python_client
        .export_session_csv(&sid)
        .await
        .map_err(|e| format!("Gagal mengekspor dataset: {}", e))?;

    std::fs::copy(&temp_csv, &dest_path)
        .map_err(|e| format!("Gagal menyimpan dataset ke tujuan: {}", e))?;

    let _ = std::fs::remove_file(temp_csv);
    Ok(())
}

#[tauri::command]
pub async fn cmd_end_python_session(state: State<'_, AppState>) -> Result<(), String> {
    let session_id_opt = state.session.take_python_session_id()?;
    if let Some(sid) = session_id_opt {
        let _ = state.python_client.end_session(&sid).await;
    }
    Ok(())
}

#[tauri::command]
pub async fn cmd_finalize_session(
    user_feedback: Option<String>,
    notes: Option<String>,
    state: State<'_, AppState>,
) -> Result<i64, String> {
    let session = state
        .session
        .get_current_session()?
        .ok_or_else(|| "Tidak ada sesi aktif untuk difinalisasi".to_string())?;

    let profile = state.session.require_dataset_profile()?;
    let profile_json = serde_json::to_string(&profile).unwrap_or_default();
    let dataset_hash = crate::ai::memory_retriever::calculate_dataset_structural_hash(&profile);

    let (steps_json, final_accuracy, algorithm, approved_steps) = {
        let db = state.db()?;
        let steps = db
            .get_session_steps(&session.id)
            .map_err(|e| e.to_string())?;
        let steps_json = serde_json::to_string(&steps).unwrap_or_default();

        let details = db.get_session_details(&session.id).ok().flatten();
        let algo = details.as_ref().and_then(|d| d.2.clone());
        let mut final_acc = details.as_ref().and_then(|d| d.3);

        if final_acc.is_none() {
            if let Ok(Some(last_tr)) = state.session.get_last_training_result() {
                if let Some(metrics) = last_tr.get("metrics") {
                    final_acc = metrics
                        .get("accuracy")
                        .or_else(|| metrics.get("r2"))
                        .or_else(|| metrics.get("f1"))
                        .or_else(|| metrics.get("val_accuracy"))
                        .or_else(|| metrics.get("roc_auc"))
                        .and_then(|v| v.as_f64());
                }
            }
            if let Some(acc) = final_acc {
                if let Err(db_err) = db.update_session_accuracy(&session.id, acc) {
                    eprintln!(
                        "[export] Warning: Failed to update session accuracy: {}",
                        db_err
                    );
                }
            }
        }

        let approved_steps: Vec<_> = steps
            .into_iter()
            .filter(|s| {
                let is_excluded = matches!(
                    s.step_type.as_str(),
                    "load_data" | "training" | "evaluation" | "download_model"
                );
                !is_excluded
                    && (s.user_decision.as_deref() == Some("approved")
                        || s.reason.contains("User decision: Some(\"approved\")")
                        || s.reason.contains("User decision: Some(approved)"))
                    && s.generated_script
                        .as_ref()
                        .map(|sc| !sc.trim().is_empty())
                        .unwrap_or(false)
            })
            .collect();

        (steps_json, final_acc, algo, approved_steps)
    };

    let db = state.db()?;
    let id = db
        .save_episodic_memory(
            &session.id,
            &session.dataset_name,
            Some(&dataset_hash),
            &profile_json,
            profile.problem_type.as_deref().unwrap_or("classification"),
            algorithm.as_deref(),
            &steps_json,
            final_accuracy,
            Some("accuracy"),
        )
        .map_err(|e| format!("Gagal menyimpan episodic memory: {}", e))?;

    for step in approved_steps {
        if let Some(script) = step.generated_script {
            if !script.trim().is_empty() {
                let is_user_created =
                    step.step_type == "custom" || step.step_type == "custom_transformation";

                let input = crate::models::SaveCustomStepInput {
                    step_type: step.step_type.clone(),
                    step_name: step.step_name.clone(),
                    python_script: script,
                    trigger_condition: step.reason.clone(),
                    dataset_pattern: None,
                    score_improvement: final_accuracy.unwrap_or(0.01),
                    session_id: session.id.clone(),
                    is_user_created,
                    is_library_validated: false,
                    validation_reasoning: None,
                };
                if let Err(save_err) =
                    crate::ai::self_learning::save_user_step_on_improvement(&db, &input)
                {
                    eprintln!(
                        "[export] Warning: Failed to save user step to library on improvement: {}",
                        save_err
                    );
                }
            }
        }
    }

    let _ = user_feedback;
    let _ = notes;

    Ok(id)
}

#[tauri::command]
pub async fn cmd_export_project(
    destination_path: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<ExportProjectResult, String> {
    app.emit(
        "project-replay-progress",
        serde_json::json!({ "stage": "validating", "status": "running" }),
    )
    .map_err(|error| error.to_string())?;
    let session = state
        .session
        .get_current_session()?
        .ok_or_else(|| "Tidak ada proyek aktif untuk diekspor".to_string())?;
    let dataset_path = state.session.require_csv_path()?;
    let objective = state.session.get_objective_spec()?;
    let (algorithm, steps) = {
        let db = state.db()?;
        let details = db
            .get_session_details(&session.id)
            .map_err(|error| error.to_string())?;
        let algorithm = details.and_then(|detail| detail.2);
        let steps: Vec<crate::models::ProjectStep> = db
            .get_project_steps(&session.id)
            .map_err(|error| error.to_string())?;
        (algorithm, steps)
    };
    let execution_manifest = match state.session.get_python_session_id()? {
        Some(session_id) => state
            .python_client
            .get_session_replay_manifest(&session_id)
            .await
            .unwrap_or_else(|_| build_persisted_replay_manifest(&dataset_path, &steps)),
        None => build_persisted_replay_manifest(&dataset_path, &steps),
    };
    let artifact_lease = state.artifact_store.lease_for_project(&session.id)?;
    write_project_archive(
        Path::new(&destination_path),
        ProjectArchiveInput {
            dataset_path: Path::new(&dataset_path),
            dataset_name: &session.dataset_name,
            source_path_hint: &dataset_path,
            algorithm,
            objective,
            steps: steps.to_vec(),
            execution_manifest,
            artifact_lease: artifact_lease.as_ref(),
        },
    )?;
    let result = match read_project_file_fingerprint(Path::new(&destination_path)) {
        Ok(exported_fingerprint) => ExportProjectResult {
            status: "exported",
            active_path: destination_path,
            exported_fingerprint: Some(exported_fingerprint),
            schema_version: PROJECT_SCHEMA_VERSION.to_string(),
        },
        Err(error) => {
            eprintln!("[export] Project published but fingerprint verification failed: {error}");
            ExportProjectResult {
                status: "published-unverified",
                active_path: destination_path,
                exported_fingerprint: None,
                schema_version: PROJECT_SCHEMA_VERSION.to_string(),
            }
        }
    };
    app.emit(
        "project-replay-progress",
        serde_json::json!({ "stage": "exported", "status": "success" }),
    )
    .map_err(|error| error.to_string())?;
    Ok(result)
}

#[tauri::command]
pub async fn cmd_import_project(
    source_path: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<ProjectImportResult, String> {
    app.emit(
        "project-replay-progress",
        serde_json::json!({ "stage": "validating", "status": "running" }),
    )
    .map_err(|error| error.to_string())?;
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    import_project_from_archive(&source_path, &app_data_dir, &state, |progress| {
        app.emit("project-replay-progress", progress)
            .map_err(|error| error.to_string())
    })
    .await
}

async fn import_project_from_archive<F>(
    source_path: &str,
    app_data_dir: &Path,
    state: &AppState,
    report_progress: F,
) -> Result<ProjectImportResult, String>
where
    F: Fn(serde_json::Value) -> Result<(), String>,
{
    let restored = read_project_archive(Path::new(source_path)).map_err(project_import_failure)?;
    let artifact_transaction = state.artifact_store.begin_import()?;
    if let Err(error) = stage_project_artifacts(
        Path::new(source_path),
        &restored.manifest,
        &state.artifact_store,
        &artifact_transaction,
    ) {
        return Err(rollback_import_failure(&state.artifact_store, &artifact_transaction, project_import_failure(error)));
    }
    let project_id = Uuid::new_v4().to_string();
    let project_dir = app_data_dir.join("projects").join(&project_id);
    if let Err(error) = std::fs::create_dir_all(&project_dir) {
        return Err(rollback_import_failure(&state.artifact_store, &artifact_transaction, format!("Tidak dapat menyiapkan proyek: {error}")));
    }
    let dataset_path = project_dir.join("primary.csv");
    if let Err(error) = std::fs::write(&dataset_path, &restored.dataset) {
        return Err(rollback_import_failure(&state.artifact_store, &artifact_transaction, format!("Tidak dapat memulihkan dataset: {error}")));
    }
    let dataset_path_string = dataset_path.to_string_lossy().to_string();
    let session_id = Uuid::new_v4().to_string();
    if let Err(error) = (|| -> Result<(), String> {
        let db = state.db()?;
        db.create_session(&session_id, &restored.manifest.session.dataset_name)
            .map_err(|error| error.to_string())?;
        db.set_project_session_metadata(
            &session_id,
            &dataset_path_string,
            restored
                .manifest
                .objective
                .as_ref()
                .map(|objective| objective.problem_type.as_str()),
            restored.manifest.session.algorithm.as_deref(),
        )
        .map_err(|error| error.to_string())?;
        db.restore_project_steps(&session_id, &restored.manifest.steps)
            .map_err(|error| error.to_string())?;
        Ok(())
    })() {
        return Err(rollback_import_failure(&state.artifact_store, &artifact_transaction, error));
    }
    if let Err(error) = state
        .artifact_store
        .promote(&artifact_transaction, &session_id)
    {
        return Err(rollback_import_failure(
            &state.artifact_store,
            &artifact_transaction,
            error,
        ));
    }
    report_progress(serde_json::json!({ "stage": "kernel", "status": "running" }))?;
    let target_column = restored
        .manifest
        .objective
        .as_ref()
        .map(|objective| objective.target_column.as_str());
    let (python_session_id, profile) = match state
        .python_client
        .create_session(&dataset_path_string, target_column)
        .await
    {
        Ok(created) => created,
        Err(error) => {
            return Ok(ProjectImportResult {
                session_id,
                dataset_path: dataset_path_string,
                replay: ProjectReplayState {
                    status: "recovery_required".to_string(),
                    failed_step_id: None,
                    message: Some(format!(
                        "Project data restored, but the new kernel could not start: {error}"
                    )),
                },
                validation: restored.schema_validation,
            })
        }
    };
    let profile = serde_json::from_value(profile)
        .map_err(|error| format!("Profil proyek tidak valid: {error}"))?;
    state.session.store_upload(
        dataset_path_string.clone(),
        Some(python_session_id.clone()),
        profile,
        SessionInfo {
            id: session_id.clone(),
            dataset_name: restored.manifest.session.dataset_name.clone(),
        },
    )?;
    if let Some(objective) = restored.manifest.objective.clone() {
        state
            .session
            .set_target_column(objective.target_column.clone())?;
        state.session.set_objective_spec(objective)?;
    }
    report_progress(serde_json::json!({ "stage": "replaying", "status": "running" }))?;
    let replay = match state
        .python_client
        .replay_session_manifest(&python_session_id, &restored.replay_manifest)
        .await
    {
        Ok(report) if report.get("success").and_then(serde_json::Value::as_bool) == Some(true) => {
            ProjectReplayState {
                status: "success".to_string(),
                failed_step_id: None,
                message: None,
            }
        }
        Ok(report) => ProjectReplayState {
            status: "recovery_required".to_string(),
            failed_step_id: report
                .get("failed_step_id")
                .and_then(serde_json::Value::as_str)
                .map(str::to_owned),
            message: report
                .get("error")
                .and_then(serde_json::Value::as_str)
                .map(str::to_owned),
        },
        Err(error) => ProjectReplayState {
            status: "recovery_required".to_string(),
            failed_step_id: None,
            message: Some(error.to_string()),
        },
    };
    report_progress(
        serde_json::json!({ "stage": "replayed", "status": replay.status, "failed_step_id": replay.failed_step_id }),
    )?;
    Ok(ProjectImportResult {
        session_id,
        dataset_path: dataset_path_string,
        replay,
        validation: restored.schema_validation,
    })
}

fn project_import_failure(error: ProjectValidationError) -> String {
    serde_json::to_string(&error.into_failure()).unwrap_or_else(|_| {
        "{\"code\":\"invalid-archive\",\"reason\":\"Archive proyek tidak dapat divalidasi.\"}"
            .to_string()
    })
}

fn rollback_import_failure(
    store: &crate::workspace::project_artifact_store::ProjectArtifactStore,
    transaction: &crate::workspace::project_artifact_store::ImportArtifactTransaction,
    failure: String,
) -> String {
    match store.rollback(transaction) {
        Ok(()) => failure,
        Err(cleanup) => format!("{failure}; cleanup artifact staging gagal: {cleanup}"),
    }
}

fn build_persisted_replay_manifest(
    dataset_path: &str,
    steps: &[crate::models::ProjectStep],
) -> serde_json::Value {
    let replay_steps =
        steps
            .iter()
            .filter_map(|step| {
                (step.status == "success" && step.user_decision.as_deref() == Some("approved"))
                    .then(|| {
                        step.generated_script.as_ref().map(|code| serde_json::json!({
                "step_id": step.id,
                "position": step.step_order,
                "status": "success",
                "validated": true,
                "replayable": true,
                "code": code,
                "code_sha256": format!("{:x}", sha2::Sha256::digest(code.as_bytes())),
            }))
                    })
                    .flatten()
            })
            .collect::<Vec<_>>();
    serde_json::json!({
        "execution_manifest_version": 1,
        "dataset": { "source_path_hint": dataset_path.replace('\\', "/"), "sha256": "" },
        "objective": {},
        "steps": replay_steps,
        "artifacts": [],
    })
}

#[cfg(test)]
mod tests {
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::path::{Path, PathBuf};
    use std::sync::Arc;
    use std::thread;

    use serde_json::{json, Value};

    use super::*;
    use crate::db::Database;
    use crate::models::{ObjectiveSpec, ProjectStep};
    use crate::sidecar::client::PythonSidecarClient;

    fn temporary_dir(name: &str) -> PathBuf {
        let path = std::env::temp_dir().join(format!("mlflow-import-{name}-{}", Uuid::new_v4()));
        std::fs::create_dir_all(&path).expect("create temporary test directory");
        path
    }

    fn project_steps() -> Vec<ProjectStep> {
        vec![
            ProjectStep {
                id: "approved-step".to_string(),
                step_type: "missing_values".to_string(),
                step_name: "Fill missing values".to_string(),
                step_order: 1,
                status: "success".to_string(),
                user_decision: Some("approved".to_string()),
                generated_script: Some("df['feature'] = df['feature'].fillna(0)".to_string()),
                parameters: None,
            },
            ProjectStep {
                id: "failed-step".to_string(),
                step_type: "outlier".to_string(),
                step_name: "Failed step".to_string(),
                step_order: 2,
                status: "failed".to_string(),
                user_decision: Some("approved".to_string()),
                generated_script: Some("raise RuntimeError('must not replay')".to_string()),
                parameters: None,
            },
            ProjectStep {
                id: "pending-step".to_string(),
                step_type: "scaling".to_string(),
                step_name: "Pending step".to_string(),
                step_order: 3,
                status: "pending".to_string(),
                user_decision: None,
                generated_script: Some("raise RuntimeError('must not replay')".to_string()),
                parameters: None,
            },
        ]
    }

    fn write_archive(directory: &Path) -> PathBuf {
        let dataset_path = directory.join("source.csv");
        std::fs::write(&dataset_path, "feature,target\n1,0\n,1\n").expect("write source dataset");
        let archive_path = directory.join("project.mlflow");
        write_project_archive(&archive_path, ProjectArchiveInput {
            dataset_path: &dataset_path,
            dataset_name: "source.csv",
            source_path_hint: "C:/old-session/source.csv",
            algorithm: Some("logistic_regression".to_string()),
            objective: Some(ObjectiveSpec { objective_text: "Classify the target".to_string(), problem_type: "classification".to_string(), target_column: "target".to_string(), target_label_transform: None, algorithm: Some("logistic_regression".to_string()), notes: None, training_mode: None, multi_model_candidates: None }),
            steps: project_steps(),
            execution_manifest: json!({
                "execution_manifest_version": 1,
                "dataset": { "source_path_hint": "old", "sha256": "old" },
                "objective": {},
                "steps": [
                    { "step_id": "old-kernel-step", "position": 99, "status": "success", "validated": true, "replayable": true, "code": "df['feature'] = df['feature'].fillna(0)", "code_sha256": "unused" },
                    { "step_id": "old-failed-step", "position": 100, "status": "success", "validated": true, "replayable": true, "code": "raise RuntimeError('must not replay')", "code_sha256": "unused" }
                ],
                "artifacts": []
            }),
            artifact_lease: None,
        }).expect("write project archive");
        archive_path
    }

    #[test]
    fn project_file_fingerprint_describes_the_exported_archive() {
        let directory = temporary_dir("fingerprint");
        let archive_path = write_archive(&directory);

        let fingerprint =
            read_project_file_fingerprint(&archive_path).expect("fingerprint archive");

        assert_eq!(
            fingerprint.file_size,
            std::fs::metadata(&archive_path)
                .expect("archive metadata")
                .len()
        );
        assert_eq!(fingerprint.content_hash.len(), 64);
        assert_eq!(fingerprint.object_kind, "regular-file");
        let _ = std::fs::remove_dir_all(directory);
    }

    fn read_request(stream: &mut std::net::TcpStream) -> String {
        let mut request = Vec::new();
        let mut buffer = [0; 4096];
        let header_end = loop {
            let read = stream.read(&mut buffer).expect("read request");
            assert_ne!(read, 0, "client closed request before headers");
            request.extend_from_slice(&buffer[..read]);
            if let Some(index) = request.windows(4).position(|window| window == b"\r\n\r\n") {
                break index + 4;
            }
        };
        let headers = String::from_utf8_lossy(&request[..header_end]);
        let content_length = headers
            .lines()
            .find_map(|line| {
                line.strip_prefix("content-length: ")
                    .or_else(|| line.strip_prefix("Content-Length: "))
            })
            .and_then(|value| value.parse::<usize>().ok())
            .unwrap_or(0);
        while request.len() < header_end + content_length {
            let read = stream.read(&mut buffer).expect("read request body");
            assert_ne!(read, 0, "client closed request before body");
            request.extend_from_slice(&buffer[..read]);
        }
        String::from_utf8(request).expect("request is UTF-8")
    }

    fn respond(stream: &mut std::net::TcpStream, body: Value) {
        let body = body.to_string();
        write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", body.len(), body).expect("write response");
    }

    fn start_sidecar(replay: Value) -> (String, thread::JoinHandle<Vec<String>>) {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind test sidecar");
        let address = listener.local_addr().expect("read test sidecar address");
        let server = thread::spawn(move || {
            let mut requests = Vec::new();
            for _ in 0..4 {
                let (mut stream, _) = listener.accept().expect("accept test sidecar request");
                let request = read_request(&mut stream);
                if request.starts_with("POST /session/create ") {
                    respond(
                        &mut stream,
                        json!({ "session_id": "fresh-python-session", "profile": { "shape": [2, 2], "columns": ["feature", "target"], "dtypes": {}, "missing_values": {}, "missing_ratio": {}, "numeric_cols": ["feature"], "categorical_cols": [], "unique_counts": {}, "sample": [], "problem_type": "classification", "target_candidates": ["target"] } }),
                    );
                } else if request.starts_with("POST /session/fresh-python-session/replay ") {
                    respond(&mut stream, replay.clone());
                } else {
                    respond(&mut stream, json!({ "status": "ok" }));
                }
                requests.push(request);
            }
            requests
        });
        (format!("http://{address}"), server)
    }

    fn test_state(sidecar_url: &str) -> AppState {
        let mut state = AppState::new(Database::open(Path::new(":memory:")).expect("open test database"))
            .expect("create test state");
        state.python_client = Arc::new(PythonSidecarClient::new(sidecar_url));
        state
    }

    fn request_body(request: &str) -> Value {
        serde_json::from_str(request.split("\r\n\r\n").nth(1).expect("HTTP request body"))
            .expect("JSON request body")
    }

    #[test]
    fn project_import_failure_uses_the_safe_registry_error_contract() {
        let encoded = project_import_failure(ProjectValidationError::new(
            "unsupported-schema",
            "Versi proyek lebih baru dan belum didukung aplikasi ini.",
        ));
        let failure: crate::models::ProjectValidationFailure =
            serde_json::from_str(&encoded).expect("safe error JSON");

        assert_eq!(failure.code, "unsupported-schema");
    }

    #[tokio::test]
    async fn import_project_restores_archive_then_replays_it_in_a_fresh_python_session() {
        let directory = temporary_dir("success");
        let archive_path = write_archive(&directory);
        let (sidecar_url, server) =
            start_sidecar(json!({ "success": true, "completed_steps": [{ "position": 1 }] }));
        let state = test_state(&sidecar_url);

        let result = import_project_from_archive(
            archive_path.to_str().expect("archive path is UTF-8"),
            &directory.join("app-data"),
            &state,
            |_| Ok(()),
        )
        .await
        .expect("import project");
        let requests = server.join().expect("test sidecar thread");

        assert_eq!(result.replay.status, "success");
        assert!(!result.validation.requires_resave);
        assert_eq!(
            result.validation.active_schema_version.to_string(),
            PROJECT_SCHEMA_VERSION.to_string()
        );
        assert_eq!(
            state
                .session
                .get_python_session_id()
                .expect("read Python session"),
            Some("fresh-python-session".to_string())
        );
        assert_eq!(
            state
                .session
                .require_csv_path()
                .expect("read restored dataset"),
            result.dataset_path
        );
        assert_eq!(
            std::fs::read_to_string(&result.dataset_path).expect("read restored dataset"),
            "feature,target\n1,0\n,1\n"
        );
        assert_eq!(
            state
                .session
                .get_objective_spec()
                .expect("read objective")
                .expect("objective restored")
                .target_column,
            "target"
        );

        let db = state.db().expect("read test database");
        let restored_steps = db
            .get_project_steps(&result.session_id)
            .expect("read restored pipeline");
        assert_eq!(restored_steps.len(), 3);
        assert_eq!(
            restored_steps
                .iter()
                .map(|step| step.status.as_str())
                .collect::<Vec<_>>(),
            vec!["success", "failed", "pending"]
        );
        drop(db);

        let create_request = requests
            .iter()
            .find(|request| request.starts_with("POST /session/create "))
            .expect("create session request");
        let create_body = request_body(create_request);
        assert_eq!(
            create_body["csv_path"].as_str(),
            Some(result.dataset_path.as_str())
        );
        assert_eq!(create_body["target_column"].as_str(), Some("target"));
        let replay_request = requests
            .iter()
            .find(|request| request.starts_with("POST /session/fresh-python-session/replay "))
            .expect("replay request");
        assert!(replay_request.contains("approved-step"));
        assert!(!replay_request.contains("failed-step"));
        assert!(!replay_request.contains("pending-step"));
        assert!(!replay_request.contains("must not replay"));

        let _ = std::fs::remove_dir_all(directory);
    }

    #[tokio::test]
    async fn import_project_keeps_restored_workspace_available_when_replay_requires_recovery() {
        let directory = temporary_dir("recovery");
        let archive_path = write_archive(&directory);
        let (sidecar_url, server) = start_sidecar(
            json!({ "success": false, "failed_step_id": "approved-step", "error": "replay failed after restoring the dataset" }),
        );
        let state = test_state(&sidecar_url);

        let result = import_project_from_archive(
            archive_path.to_str().expect("archive path is UTF-8"),
            &directory.join("app-data"),
            &state,
            |_| Ok(()),
        )
        .await
        .expect("import project with replay recovery");
        let requests = server.join().expect("test sidecar thread");

        assert_eq!(result.replay.status, "recovery_required");
        assert_eq!(
            result.replay.failed_step_id.as_deref(),
            Some("approved-step")
        );
        assert_eq!(
            result.replay.message.as_deref(),
            Some("replay failed after restoring the dataset")
        );
        assert_eq!(
            state
                .session
                .get_current_session()
                .expect("read workspace session")
                .expect("workspace session restored")
                .id,
            result.session_id
        );
        assert_eq!(
            state
                .session
                .get_python_session_id()
                .expect("read Python session"),
            Some("fresh-python-session".to_string())
        );
        assert!(Path::new(&result.dataset_path).is_file());
        assert_eq!(
            state
                .db()
                .expect("read test database")
                .get_project_steps(&result.session_id)
                .expect("read restored pipeline")
                .len(),
            3
        );
        assert!(requests
            .iter()
            .any(|request| request.starts_with("POST /session/fresh-python-session/replay ")));

        let _ = std::fs::remove_dir_all(directory);
    }
}
