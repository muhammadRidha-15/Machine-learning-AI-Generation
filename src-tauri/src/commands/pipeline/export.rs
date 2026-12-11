// filepath: src/commands/pipeline/export.rs

use std::path::Path;

use crate::models::{
    schema_contract, validate_schema_contract, DiscardPreparedArchiveArgs, DiscardPreparedArchiveDto,
    PrepareProjectArchiveArgs, PreparedArchiveDto, ProjectImportResult, PublicationOutcomeDto,
    PublishProjectArchiveArgs, ReconcileUncertainPublicationArgs, SchemaContractDto,
    TargetInspectionDto, PROJECT_SCHEMA_VERSION,
};
use crate::state::AppState;
use crate::workspace::project_archive::{
    read_project_archive, write_project_archive, ProjectArchiveInput,
};
use crate::workspace::project_file_store::{ProjectFileFingerprint, TargetInspectionResult};
use crate::workspace::project_import::import_project_from_archive;
use crate::workspace::project_schema_registry::ProjectValidationError;
use crate::workspace::step_catalog::CatalogMode;
use serde::Serialize;
use sha2::Digest;
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ExportProjectResult {
    status: &'static str,
    active_path: String,
    exported_fingerprint: Option<ProjectFileFingerprint>,
    schema_version: String,
}

#[tauri::command]
pub async fn reconcile_project_schema(
    _state: State<'_, AppState>,
) -> Result<SchemaContractDto, String> {
    Ok(schema_contract())
}

#[tauri::command]
pub async fn inspect_project_target(
    target_path: String,
    state: State<'_, AppState>,
) -> Result<TargetInspectionDto, String> {
    state
        .project_file_store
        .inspect_persistence_target(&target_path, 0)
}

#[tauri::command]
pub async fn prepare_project_archive(
    request: PrepareProjectArchiveArgs,
    state: State<'_, AppState>,
) -> Result<PreparedArchiveDto, String> {
    let _operation = state.workspace_operation()?;
    validate_schema_contract(&request.schema)?;
    let session = state
        .session
        .get_current_session()?
        .ok_or_else(|| "Tidak ada proyek aktif untuk diekspor".to_string())?;
    let dataset_path = state.session.require_source_csv()?;
    let objective = state.session.get_objective_spec()?;
    let dataset_access_mode = state.session.get_dataset_access_mode()?;
    let (algorithm, steps, session_step_catalog) = {
        let db = state.db()?;
        let details = db
            .get_session_details(&session.id)
            .map_err(|error| error.to_string())?;
        let steps: Vec<crate::models::ProjectStep> = db
            .get_project_steps(&session.id)
            .map_err(|error| error.to_string())?;
        let session_step_catalog = db
            .collect_export_session_catalog(&session.id, &steps)
            .map_err(|error| error.to_string())?;
        (details.and_then(|detail| detail.2), steps, session_step_catalog)
    };
    let execution_manifest = capture_replay_manifest(&state, &dataset_path, &steps).await;
    let training_started = state.db()?.training_started(&session.id)?;
    let artifact_lease = if state.db()?.artifacts_invalidated(&session.id)? { None }
        else { state.artifact_store.lease_for_project(&session.id)? };
    state.project_file_store.prepare_archive(
        &request.operation_id,
        &request.target_path,
        request.project_revision,
        request.schema.clone(),
        request.source_baseline,
        |staging_path| {
            write_project_archive(
                staging_path,
                ProjectArchiveInput {
                    training_started,
                    dataset_path: Path::new(&dataset_path),
                    dataset_name: &session.dataset_name,
                    source_path_hint: &dataset_path,
                    algorithm,
                    dataset_access_mode,
                    session_step_catalog,
                    objective,
                    steps,
                    execution_manifest,
                    artifact_lease: artifact_lease.as_ref(),
                },
            )
        },
        |staging_path| {
            read_project_archive(staging_path)
                .map(|_| ())
                .map_err(project_import_failure)
        },
    )
}

#[tauri::command]
pub async fn publish_project_archive(
    request: PublishProjectArchiveArgs,
    state: State<'_, AppState>,
) -> Result<PublicationOutcomeDto, String> {
    validate_schema_contract(&request.schema)?;
    state.project_file_store.publish_prepared(&request)
}

#[tauri::command]
pub async fn discard_prepared_archive(
    request: DiscardPreparedArchiveArgs,
    state: State<'_, AppState>,
) -> Result<DiscardPreparedArchiveDto, String> {
    state.project_file_store.discard_prepared(&request)
}

#[tauri::command]
pub async fn reconcile_uncertain_publication(
    request: ReconcileUncertainPublicationArgs,
    state: State<'_, AppState>,
) -> Result<PublicationOutcomeDto, String> {
    validate_schema_contract(&request.expected_schema)?;
    state.project_file_store.reconcile_publication(
        &request.operation_id,
        &request.target_path,
        &request.expected_archive_fingerprint,
        request.expected_project_revision,
    )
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
    let _operation = state.workspace_operation()?;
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
    let _operation = state.workspace_operation()?;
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
                        .or_else(|| metrics.get("val_accuracy"))
                        .or_else(|| metrics.get("f1_weighted"))
                        .or_else(|| metrics.get("f1"))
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
                    "load_data" | "training" | "evaluation"
                );
                !is_excluded
                    && s.user_decision.as_deref() == Some("approved")
                    && s.generated_script
                        .as_ref()
                        .map(|sc| !sc.trim().is_empty())
                        .unwrap_or(false)
            })
            .collect();

        (steps_json, final_acc, algo, approved_steps)
    };

    let id = {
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
                    let is_user_created = step.step_type == "custom"
                        || step.step_type == "custom_transformation";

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

        id
    };

    let _ = user_feedback;
    let _ = notes;

    // Promosi otomatis fail-closed kandidat sesi yang lolos seluruh gerbang kualitas.
    // Kegagalan promosi hanya dicatat sebagai warning dan tidak menggagalkan finalisasi.
    if state.catalog_mode == CatalogMode::Interactive {
        let promoted = crate::workspace::step_catalog_service::promote_eligible_session_candidates(
            &state,
            &session.id,
        )
        .await;
        if promoted > 0 {
            eprintln!(
                "[export] {promoted} kandidat step sesi dipromosikan ke katalog global saat finalisasi."
            );
        }
    }

    Ok(id)
}

#[tauri::command]
pub async fn cmd_export_project(
    destination_path: String,
    approved_target_token: Option<String>,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<ExportProjectResult, String> {
    let _operation = state.workspace_operation()?;
    app.emit(
        "project-replay-progress",
        serde_json::json!({ "stage": "validating", "status": "running" }),
    )
    .map_err(|error| error.to_string())?;
    let session = state
        .session
        .get_current_session()?
        .ok_or_else(|| "Tidak ada proyek aktif untuk diekspor".to_string())?;
    let dataset_path = state.session.require_source_csv()?;
    let objective = state.session.get_objective_spec()?;
    let dataset_access_mode = state.session.get_dataset_access_mode()?;
    let (algorithm, steps, session_step_catalog) = {
        let db = state.db()?;
        let details = db
            .get_session_details(&session.id)
            .map_err(|error| error.to_string())?;
        let algorithm = details.and_then(|detail| detail.2);
        let steps: Vec<crate::models::ProjectStep> = db
            .get_project_steps(&session.id)
            .map_err(|error| error.to_string())?;
        let session_step_catalog = db
            .collect_export_session_catalog(&session.id, &steps)
            .map_err(|error| error.to_string())?;
        (algorithm, steps, session_step_catalog)
    };
    let execution_manifest = capture_replay_manifest(&state, &dataset_path, &steps).await;
    let training_started = state.db()?.training_started(&session.id)?;
    let artifact_lease = if state.db()?.artifacts_invalidated(&session.id)? { None }
        else { state.artifact_store.lease_for_project(&session.id)? };
    let published = state.project_file_store.publish_new(
        &destination_path,
        approved_target_token.as_deref(),
        |temporary_path| {
            write_project_archive(
                temporary_path,
                ProjectArchiveInput {
                    training_started,
                    dataset_path: Path::new(&dataset_path),
                    dataset_name: &session.dataset_name,
                    source_path_hint: &dataset_path,
                    algorithm,
                    dataset_access_mode,
                    session_step_catalog,
                    objective,
                    steps: steps.to_vec(),
                    execution_manifest,
                    artifact_lease: artifact_lease.as_ref(),
                },
            )
        },
        |temporary_path| {
            read_project_archive(temporary_path)
                .map(|_| ())
                .map_err(project_import_failure)
        },
    )?;
    let result = match published.fingerprint {
        Some(exported_fingerprint) => ExportProjectResult {
            status: "exported",
            active_path: published.display_path,
            exported_fingerprint: Some(exported_fingerprint),
            schema_version: PROJECT_SCHEMA_VERSION.to_string(),
        },
        None => {
            eprintln!("[export] Project published but fingerprint verification failed");
            ExportProjectResult {
                status: "published-unverified",
                active_path: published.display_path,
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
pub async fn cmd_inspect_project_target(
    destination_path: String,
    state: State<'_, AppState>,
) -> Result<TargetInspectionResult, String> {
    state.project_file_store.inspect_target(&destination_path)
}

#[tauri::command]
pub async fn cmd_import_project(
    source_path: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<ProjectImportResult, String> {
    let _operation = state.workspace_operation()?;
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

fn project_import_failure(error: ProjectValidationError) -> String {
    serde_json::to_string(&error.into_failure()).unwrap_or_else(|_| {
        "{\"code\":\"invalid-archive\",\"reason\":\"Archive proyek tidak dapat divalidasi.\"}"
            .to_string()
    })
}

fn build_persisted_replay_manifest(
    dataset_path: &str,
    steps: &[crate::models::ProjectStep],
) -> serde_json::Value {
    let dataset_sha256 = std::fs::read(dataset_path)
        .map(|bytes| format!("{:x}", sha2::Sha256::digest(&bytes)))
        .unwrap_or_default();
    let replay_steps = steps
        .iter()
        .filter_map(|step| {
            (step.status == "success" && step.user_decision.as_deref() == Some("approved"))
                .then(|| step.generated_script.as_ref().map(|code| (step, code)))
                .flatten()
        })
        .enumerate()
        .map(|(idx, (step, code))| {
            serde_json::json!({
                "step_id": step.id,
                "position": idx + 1,
                "status": "success",
                "validated": true,
                "replayable": true,
                "code": code,
                "code_sha256": format!("{:x}", sha2::Sha256::digest(code.as_bytes())),
            })
        })
        .collect::<Vec<_>>();
    serde_json::json!({
        "execution_manifest_version": 1,
        "dataset": { "source_path_hint": dataset_path.replace('\\', "/"), "sha256": dataset_sha256 },
        "objective": {},
        "steps": replay_steps,
        "artifacts": [],
    })
}

async fn capture_replay_manifest(
    state: &AppState,
    dataset_path: &str,
    steps: &[crate::models::ProjectStep],
) -> serde_json::Value {
    match state.session.get_python_session_id() {
        Ok(Some(session_id)) => state
            .python_client
            .get_session_replay_manifest(&session_id)
            .await
            .unwrap_or_else(|_| build_persisted_replay_manifest(dataset_path, steps)),
        _ => build_persisted_replay_manifest(dataset_path, steps),
    }
}

#[cfg(test)]
mod tests {
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::path::{Path, PathBuf};
    use std::sync::Arc;
    use std::thread;

    use serde_json::{json, Value};
    use uuid::Uuid;

    use super::*;
    use crate::db::Database;
    use crate::models::{DatasetProfile, ObjectiveSpec, ProjectStep, SessionInfo};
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
                reason: Some("Handle missing values".into()),
                technique_reason: Some("Preserve rows".into()),
                recommended_technique: Some("fillna".into()),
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
                reason: None,
                technique_reason: None,
                recommended_technique: None,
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
                reason: None,
                technique_reason: None,
                recommended_technique: None,
                parameters: None,
            },
        ]
    }

    fn write_archive(directory: &Path) -> PathBuf {
        let dataset_path = directory.join("source.csv");
        std::fs::write(&dataset_path, "feature,target\n1,0\n,1\n").expect("write source dataset");
        let archive_path = directory.join("project.mlflow");
        write_project_archive(&archive_path, ProjectArchiveInput {
            training_started: Some(true),
            dataset_path: &dataset_path,
            dataset_name: "source.csv",
            source_path_hint: "C:/old-session/source.csv",
            algorithm: Some("logistic_regression".to_string()),
            dataset_access_mode: Some(crate::ai::DatasetAccessMode::SampleData),
            session_step_catalog: Vec::new(),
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

    fn start_sidecar_with_capacity(replay: Value, capacity: usize) -> (String, thread::JoinHandle<Vec<String>>) {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind test sidecar");
        let address = listener.local_addr().expect("read test sidecar address");
        let server = thread::spawn(move || {
            let mut requests = Vec::new();
            for _ in 0..capacity {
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

    fn start_sidecar(replay: Value) -> (String, thread::JoinHandle<Vec<String>>) {
        start_sidecar_with_capacity(replay, 4)
    }

    fn test_state(sidecar_url: &str) -> AppState {
        let mut state = AppState::test_state(
            Database::open(Path::new(":memory:")).expect("open test database"),
        )
        .expect("create test state");
        state.python_client = Arc::new(PythonSidecarClient::new(sidecar_url));
        state
    }

    fn request_body(request: &str) -> Value {
        serde_json::from_str(request.split("\r\n\r\n").nth(1).expect("HTTP request body"))
            .expect("JSON request body")
    }

    fn old_workspace_profile() -> DatasetProfile {
        DatasetProfile {
            shape: vec![1, 1],
            columns: vec!["old".to_string()],
            dtypes: json!({}),
            missing_values: json!({}),
            missing_ratio: json!({}),
            numeric_cols: vec![],
            categorical_cols: vec![],
            text_cols: vec![],
            unique_counts: json!({}),
            sample: json!([]),
            problem_type: None,
            target_candidates: vec![],
        }
    }

    fn seed_old_workspace(state: &AppState) {
        state
            .session
            .store_upload(
                "old.csv".to_string(),
                Some("old-python".to_string()),
                old_workspace_profile(),
                SessionInfo {
                    id: "old-session".to_string(),
                    dataset_name: "old.csv".to_string(),
                },
            )
            .expect("seed active workspace");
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
            start_sidecar_with_capacity(json!({ "success": true, "completed_steps": [{ "position": 1 }] }), 5);
        let state = test_state(&sidecar_url);
        seed_old_workspace(&state);

        let result = import_project_from_archive(
            archive_path.to_str().expect("archive path is UTF-8"),
            &directory.join("app-data"),
            &state,
            |_| Ok(()),
        )
        .await
        .expect("import project");
        let requests = server.join().expect("test sidecar thread");

        assert!(requests.iter().any(|request| request.starts_with("DELETE /session/old-python ")));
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
        assert_eq!(db.training_started(&result.session_id).expect("restored training history"), Some(true));
        let restored_steps = db
            .get_project_steps(&result.session_id)
            .expect("read restored pipeline");
        assert_eq!(restored_steps.len(), 3);
        let loaded_steps = db.get_session_steps(&result.session_id).expect("load restored session");
        assert_eq!(loaded_steps[0].reason, "Handle missing values");
        assert_eq!(loaded_steps[0].technique_reason.as_deref(), Some("Preserve rows"));
        assert_eq!(loaded_steps[0].recommended_technique.as_deref(), Some("fillna"));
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
    async fn import_project_reimport_survives_existing_step_ids() {
        let directory = temporary_dir("reimport");
        let archive_path = write_archive(&directory);
        let (sidecar_url, server) =
            start_sidecar_with_capacity(json!({ "success": true, "completed_steps": [{ "position": 1 }] }), 8);
        let state = test_state(&sidecar_url);

        let result1 = import_project_from_archive(
            archive_path.to_str().expect("archive path is UTF-8"),
            &directory.join("app-data-1"),
            &state,
            |_| Ok(()),
        )
        .await
        .expect("first import succeeds");
        assert_eq!(result1.replay.status, "success");

        let result2 = import_project_from_archive(
            archive_path.to_str().expect("archive path is UTF-8"),
            &directory.join("app-data-2"),
            &state,
            |_| Ok(()),
        )
        .await
        .expect("second import succeeds without unique constraint collision");
        assert_eq!(result2.replay.status, "success");

        let _requests = server.join().expect("test sidecar thread");
        let _ = std::fs::remove_dir_all(directory);
    }

    #[tokio::test]
    async fn import_replay_bootstrap_failure_keeps_the_previous_workspace_active() {
        let directory = temporary_dir("recovery");
        let archive_path = write_archive(&directory);
        let (sidecar_url, _server) = start_sidecar(
            json!({ "success": false, "failed_step_id": "approved-step", "error": "replay failed after restoring the dataset" }),
        );
        let state = test_state(&sidecar_url);
        seed_old_workspace(&state);

        let error = import_project_from_archive(
            archive_path.to_str().expect("archive path is UTF-8"),
            &directory.join("app-data"),
            &state,
            |_| Ok(()),
        )
        .await
        .expect_err("replay bootstrap must fail before promotion");
        assert!(error.contains("Replay proyek gagal"));
        assert_eq!(
            state
                .session
                .get_current_session()
                .expect("read workspace session")
                .expect("previous workspace remains")
                .id,
            "old-session"
        );
        assert_eq!(
            state
                .session
                .get_python_session_id()
                .expect("read Python session"),
            Some("old-python".to_string())
        );

        let _ = std::fs::remove_dir_all(directory);
    }

    #[tokio::test]
    async fn import_kernel_bootstrap_failure_keeps_the_previous_workspace_active() {
        let directory = temporary_dir("kernel-recovery");
        let archive_path = write_archive(&directory);
        let state = test_state("http://127.0.0.1:9");
        seed_old_workspace(&state);

        let error = import_project_from_archive(
            archive_path.to_str().expect("archive path is UTF-8"),
            &directory.join("app-data"),
            &state,
            |_| Ok(()),
        )
        .await
        .expect_err("kernel bootstrap must fail before promotion");
        assert!(error.contains("Bootstrap kernel proyek gagal"));
        assert_eq!(
            state
                .session
                .get_current_session()
                .expect("read previous workspace")
                .expect("previous workspace")
                .id,
            "old-session"
        );
        assert_eq!(
            state.session.get_python_session_id().expect("read kernel"),
            Some("old-python".to_string())
        );
        let _ = std::fs::remove_dir_all(directory);
    }

    #[tokio::test]
    async fn invalid_import_keeps_the_previous_workspace_active() {
        let directory = temporary_dir("invalid-source");
        let archive_path = directory.join("invalid.mlflow");
        std::fs::write(&archive_path, b"not a zip").expect("write invalid source");
        let state = test_state("http://127.0.0.1:9");
        seed_old_workspace(&state);

        assert!(import_project_from_archive(
            archive_path.to_str().expect("archive path is UTF-8"),
            &directory.join("app-data"),
            &state,
            |_| Ok(()),
        )
        .await
        .is_err());
        assert_eq!(
            state
                .session
                .get_current_session()
                .expect("read old workspace")
                .expect("old workspace")
                .id,
            "old-session"
        );
        assert_eq!(
            state.session.require_csv_path().expect("read old path"),
            "old.csv"
        );
        assert_eq!(
            state
                .session
                .get_python_session_id()
                .expect("read old kernel"),
            Some("old-python".to_string())
        );
        let _ = std::fs::remove_dir_all(directory);
    }
}
