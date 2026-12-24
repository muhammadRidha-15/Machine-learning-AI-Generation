// filepath: src-tauri/src/workspace/project_archive.rs
//
// Phase 8 replay archive. This module owns replay packaging only; schema,
// canonical JSON, ZIP validation, limits, and migration live in the registry.

use std::fs::File;
use std::io::{Read, Write};
use std::path::Path;

use sha2::{Digest, Sha256};
use zip::write::SimpleFileOptions;
use zip::{ZipArchive, ZipWriter};

use crate::models::{
    EngineCompatibility, ProjectDataset, ProjectManifest, ProjectSession,
    ProjectSessionCatalogStep, ProjectStep, EXECUTION_MANIFEST_VERSION, PROJECT_SCHEMA_VERSION,
};
use crate::workspace::project_artifact_store::{
    ArtifactSnapshotLease, ImportArtifactTransaction, ProjectArtifactStore,
};
use crate::workspace::project_schema_registry::{
    canonical_json_bytes, parse_canonical_json_bytes, ArchiveValidationBudget,
    DeadlineValidationBudget, ProjectSchemaRegistry, ProjectValidationError,
    SchemaValidationResult, ValidatedArchive, CANONICAL_JSON_PROFILE,
};

const MANIFEST_PATH: &str = "manifest.json";
const PROJECT_PATH: &str = "project.json";
const LEGACY_MANIFEST_PATH: &str = "project/manifest.json";
const DATASET_PATH: &str = "dataset/primary.csv";

pub(crate) struct ProjectArchiveInput<'a> {
    pub training_started: Option<bool>,
    pub dataset_path: &'a Path,
    pub dataset_name: &'a str,
    pub source_path_hint: &'a str,
    pub algorithm: Option<String>,
    pub dataset_access_mode: Option<crate::ai::DatasetAccessMode>,
    pub session_step_catalog: Vec<ProjectSessionCatalogStep>,
    pub objective: Option<crate::models::ObjectiveSpec>,
    pub steps: Vec<ProjectStep>,
    pub execution_manifest: serde_json::Value,
    pub artifact_lease: Option<&'a ArtifactSnapshotLease>,
}

#[derive(Debug)]
pub(crate) struct RestoredProject {
    pub manifest: ProjectManifest,
    pub dataset: Vec<u8>,
    pub replay_manifest: serde_json::Value,
    pub schema_validation: SchemaValidationResult,
}

pub(crate) fn write_project_archive(
    destination: &Path,
    input: ProjectArchiveInput<'_>,
) -> Result<(), String> {
    let dataset = std::fs::read(input.dataset_path)
        .map_err(|error| format!("Tidak dapat membaca dataset proyek: {error}"))?;
    let dataset_sha256 = hash_bytes(&dataset);
    let (mut execution_manifest, mut scripts) =
        package_replay_scripts(input.execution_manifest, &input.steps)?;
    execution_manifest["dataset"] = serde_json::json!({
        "source_path_hint": normalize_path(input.source_path_hint),
        "sha256": dataset_sha256,
    });
    let manifest = ProjectManifest {
        project_schema_version: PROJECT_SCHEMA_VERSION,
        engine_compatibility: EngineCompatibility {
            minimum_execution_manifest_version: EXECUTION_MANIFEST_VERSION,
            execution_engine: "jupyter-replay".to_string(),
        },
        dataset: ProjectDataset {
            archive_path: DATASET_PATH.to_string(),
            sha256: execution_manifest["dataset"]["sha256"]
                .as_str()
                .unwrap_or_default()
                .to_string(),
            source_path_hint: normalize_path(input.source_path_hint),
        },
        objective: input.objective,
        session: ProjectSession {
            training_started: input.training_started,
            dataset_name: input.dataset_name.to_string(),
            algorithm: input.algorithm,
            dataset_access_mode: input.dataset_access_mode,
            session_step_catalog: input.session_step_catalog,
        },
        steps: input.steps,
        execution_manifest,
        artifacts: input
            .artifact_lease
            .map(|lease| lease.artifacts().to_vec())
            .unwrap_or_default(),
    };
    ProjectSchemaRegistry
        .validate_manifest(&manifest)
        .map_err(|error| error.to_string())?;

    let archive_manifest = serde_json::json!({
        "canonical_json_profile": CANONICAL_JSON_PROFILE,
        "project_schema_version": PROJECT_SCHEMA_VERSION,
    });
    let project_json = serde_json::to_value(&manifest)
        .map_err(|error| format!("Tidak dapat menyandikan project: {error}"))?;
    let manifest_bytes =
        canonical_json_bytes(&archive_manifest).map_err(|error| error.to_string())?;
    let project_bytes = canonical_json_bytes(&project_json).map_err(|error| error.to_string())?;

    scripts.sort_unstable_by(|left, right| left.0.cmp(&right.0));
    scripts.dedup_by(|left, right| left.0 == right.0);
    let file = File::create(destination)
        .map_err(|error| format!("Tidak dapat membuat proyek: {error}"))?;
    let mut archive = ZipWriter::new(file);
    let options = SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated)
        .unix_permissions(0o100644);
    write_entry(&mut archive, MANIFEST_PATH, &manifest_bytes, options)?;
    write_entry(&mut archive, PROJECT_PATH, &project_bytes, options)?;
    write_entry(&mut archive, DATASET_PATH, &dataset, options)?;
    for (path, script) in scripts {
        write_entry(&mut archive, &path, script.as_bytes(), options)?;
    }
    if let Some(lease) = input.artifact_lease {
        let mut artifacts = lease.artifacts().to_vec();
        artifacts.sort_unstable_by(|left, right| left.path.cmp(&right.path));
        for artifact in artifacts {
            let mut reader = lease.open(&artifact.artifact_id)?;
            write_stream_entry(
                &mut archive,
                &artifact.path,
                &mut reader,
                options,
                artifact.byte_size,
            )?;
        }
    }
    archive
        .finish()
        .map_err(|error| format!("Tidak dapat menyelesaikan proyek: {error}"))?;
    Ok(())
}

pub(crate) fn stage_project_artifacts_with_budget(
    source: &Path,
    manifest: &ProjectManifest,
    store: &ProjectArtifactStore,
    transaction: &ImportArtifactTransaction,
    budget: &mut dyn ArchiveValidationBudget,
) -> Result<(), ProjectValidationError> {
    let registry = ProjectSchemaRegistry;
    let validated = registry.validate_archive_with_budget(source, budget)?;
    let file =
        File::open(source).map_err(|_| archive_error("Archive proyek tidak dapat dibuka."))?;
    let mut archive =
        ZipArchive::new(file).map_err(|_| archive_error("File .mlflow bukan ZIP valid."))?;
    for artifact in &manifest.artifacts {
        if artifact.artifact_id.is_empty()
            || artifact.path.is_empty()
            || artifact.kind.is_empty()
            || artifact.byte_size > crate::workspace::project_artifact_store::MAX_ARTIFACT_BYTES
        {
            return Err(archive_error("Descriptor artifact proyek tidak valid."));
        }
        if validated.entry_size(&artifact.path) != Some(artifact.byte_size) {
            return Err(archive_error("Ukuran artifact proyek tidak konsisten."));
        }
        let mut entry = archive
            .by_name(&artifact.path)
            .map_err(|_| archive_error("Artifact proyek tidak ditemukan."))?;
        let staged = store
            .stage_reader(
                transaction,
                &artifact.artifact_id,
                &artifact.path,
                &artifact.kind,
                &mut entry,
            )
            .map_err(archive_error)?;
        if staged.sha256 != artifact.sha256 || staged.byte_size != artifact.byte_size {
            return Err(archive_error(
                "Integritas artifact proyek gagal diverifikasi.",
            ));
        }
    }
    Ok(())
}

pub(crate) fn read_project_archive(
    source: &Path,
) -> Result<RestoredProject, ProjectValidationError> {
    let mut budget = DeadlineValidationBudget::for_archive_validation();
    read_project_archive_with_budget(source, &mut budget)
}

pub(crate) fn read_project_archive_with_budget(
    source: &Path,
    budget: &mut dyn ArchiveValidationBudget,
) -> Result<RestoredProject, ProjectValidationError> {
    let registry = ProjectSchemaRegistry;
    let validated = registry.validate_archive_with_budget(source, budget)?;
    budget.checkpoint()?;
    let file =
        File::open(source).map_err(|_| archive_error("Archive proyek tidak dapat dibuka."))?;
    let mut archive =
        ZipArchive::new(file).map_err(|_| archive_error("File .mlflow bukan ZIP valid."))?;
    budget.checkpoint()?;
    let (manifest, schema_validation) = if validated.contains(MANIFEST_PATH) {
        let archive_manifest = parse_canonical_json_bytes(
            &read_entry(&mut archive, &validated, MANIFEST_PATH, budget).map_err(archive_error)?,
        )?;
        if archive_manifest
            .get("canonical_json_profile")
            .and_then(serde_json::Value::as_str)
            != Some(CANONICAL_JSON_PROFILE)
        {
            return Err(archive_error(
                "Profil canonical JSON archive tidak didukung.",
            ));
        }
        let project_value = parse_canonical_json_bytes(
            &read_entry(&mut archive, &validated, PROJECT_PATH, budget).map_err(archive_error)?,
        )?;
        let manifest: ProjectManifest = serde_json::from_value(project_value)
            .map_err(|_| archive_error("Project archive tidak valid."))?;
        if archive_manifest
            .get("project_schema_version")
            .and_then(serde_json::Value::as_u64)
            != Some(u64::from(manifest.project_schema_version))
        {
            return Err(archive_error(
                "Versi schema manifest dan project tidak konsisten.",
            ));
        }
        let migrated = registry.migrate_manifest(manifest)?;
        (migrated.manifest, migrated.validation)
    } else {
        let legacy: ProjectManifest = serde_json::from_slice(
            &read_entry(&mut archive, &validated, LEGACY_MANIFEST_PATH, budget)
                .map_err(archive_error)?,
        )
        .map_err(|_| archive_error("Manifest proyek tidak valid."))?;
        let migrated = registry.migrate_manifest(legacy)?;
        let mut validation = migrated.validation;
        validation.requires_resave = true;
        (migrated.manifest, validation)
    };

    let dataset = read_entry(
        &mut archive,
        &validated,
        &manifest.dataset.archive_path,
        budget,
    )
    .map_err(archive_error)?;
    if hash_bytes(&dataset) != manifest.dataset.sha256 {
        return Err(archive_error(
            "Integritas dataset proyek gagal diverifikasi.",
        ));
    }
    let mut replay_manifest = hydrate_replay_scripts(
        &mut archive,
        &validated,
        &manifest.execution_manifest,
        budget,
    )
    .map_err(archive_error)?;
    if replay_manifest.get("dataset").is_some() {
        replay_manifest["dataset"]["sha256"] =
            serde_json::Value::String(manifest.dataset.sha256.clone());
    } else {
        replay_manifest["dataset"] = serde_json::json!({
            "source_path_hint": manifest.dataset.source_path_hint,
            "sha256": manifest.dataset.sha256,
        });
    }
    Ok(RestoredProject {
        manifest,
        dataset,
        replay_manifest,
        schema_validation,
    })
}

fn archive_error(reason: impl Into<String>) -> ProjectValidationError {
    ProjectValidationError::new("invalid-archive", reason)
}

fn package_replay_scripts(
    mut execution_manifest: serde_json::Value,
    steps: &[ProjectStep],
) -> Result<(serde_json::Value, Vec<(String, String)>), String> {
    let mut approved_scripts: Vec<&ProjectStep> = steps
        .iter()
        .filter(|step| {
            step.status == "success"
                && step.user_decision.as_deref() == Some("approved")
                && step.step_type != "load_data"
                && step
                    .generated_script
                    .as_ref()
                    .is_some_and(|script| !script.trim().is_empty())
        })
        .collect();
    approved_scripts.sort_by_key(|step| step.step_order);
    let Some(entries) = execution_manifest
        .get_mut("steps")
        .and_then(serde_json::Value::as_array_mut)
    else {
        return Err("Manifest replay sidecar tidak memiliki daftar step".to_string());
    };
    let mut scripts = Vec::new();
    let mut selected = Vec::new();
    for step in approved_scripts {
        let Some(code) = step.generated_script.as_deref() else {
            continue;
        };
        let entry = entries
            .iter()
            .rfind(|entry| {
                entry.get("step_id").and_then(serde_json::Value::as_str) == Some(step.id.as_str())
            })
            .or_else(|| {
                entries.iter().rfind(|entry| {
                    entry.get("code").and_then(serde_json::Value::as_str) == Some(code)
                })
            });
        let path = format!("pipeline/scripts/{:04}-{}.py", step.step_order, step.id);
        let mut persisted = entry.cloned().unwrap_or_else(|| {
            serde_json::json!({
                "validated": true,
                "replayable": true,
                "result_summary": { "execution_time_ms": 0 }
            })
        });
        persisted["step_id"] = serde_json::Value::String(step.id.clone());
        persisted["position"] = serde_json::json!(selected.len() + 1);
        persisted["status"] = serde_json::Value::String("success".to_string());
        persisted["script_version"] = serde_json::json!(1);
        persisted["script_path"] = serde_json::Value::String(path.clone());
        persisted["script_sha256"] = serde_json::Value::String(hash_bytes(code.as_bytes()));
        persisted.as_object_mut().map(|value| value.remove("code"));
        scripts.push((path, code.to_string()));
        selected.push(persisted);
    }
    execution_manifest["steps"] = serde_json::Value::Array(selected);
    Ok((execution_manifest, scripts))
}

fn hydrate_replay_scripts(
    archive: &mut ZipArchive<File>,
    validated: &ValidatedArchive,
    persisted: &serde_json::Value,
    budget: &mut dyn ArchiveValidationBudget,
) -> Result<serde_json::Value, String> {
    let mut manifest = persisted.clone();
    let Some(steps) = manifest
        .get_mut("steps")
        .and_then(serde_json::Value::as_array_mut)
    else {
        return Err("Manifest replay proyek tidak memiliki daftar step".to_string());
    };
    for step in steps {
        let path = step
            .get("script_path")
            .and_then(serde_json::Value::as_str);
        if let Some(path) = path {
            let script = read_entry(archive, validated, path, budget)?;
            let code =
                String::from_utf8(script).map_err(|_| "Script proyek bukan UTF-8 valid".to_string())?;
            let hash = step
                .get("script_sha256")
                .and_then(serde_json::Value::as_str)
                .unwrap_or_default();
            if hash_bytes(code.as_bytes()) != hash {
                return Err(format!("Integritas script replay gagal: {path}"));
            }
            step["code"] = serde_json::Value::String(code);
        } else if step.get("code").and_then(serde_json::Value::as_str).is_none() {
            return Err("Step replay tidak memiliki path script".to_string());
        }
    }
    Ok(manifest)
}

fn write_entry(
    writer: &mut ZipWriter<File>,
    path: &str,
    bytes: &[u8],
    options: SimpleFileOptions,
) -> Result<(), String> {
    writer
        .start_file(path, options)
        .map_err(|error| format!("Tidak dapat menulis {path}: {error}"))?;
    writer
        .write_all(bytes)
        .map_err(|error| format!("Tidak dapat menulis {path}: {error}"))
}

fn write_stream_entry<R: Read>(
    writer: &mut ZipWriter<File>,
    path: &str,
    reader: &mut R,
    options: SimpleFileOptions,
    expected_size: u64,
) -> Result<(), String> {
    writer
        .start_file(path, options)
        .map_err(|error| format!("Tidak dapat menulis {path}: {error}"))?;
    let written = std::io::copy(reader, writer)
        .map_err(|error| format!("Tidak dapat menulis {path}: {error}"))?;
    if written != expected_size {
        return Err(format!("Ukuran artifact berubah saat diekspor: {path}"));
    }
    Ok(())
}

fn read_entry(
    archive: &mut ZipArchive<File>,
    validated: &ValidatedArchive,
    path: &str,
    budget: &mut dyn ArchiveValidationBudget,
) -> Result<Vec<u8>, String> {
    let size = validated
        .entry_size(path)
        .ok_or_else(|| format!("Archive tidak memiliki {path}"))?;
    let mut entry = archive
        .by_name(path)
        .map_err(|_| format!("Archive tidak memiliki {path}"))?;
    let mut bytes = Vec::with_capacity(size as usize);
    let mut chunk = [0_u8; 64 * 1024];
    loop {
        budget.checkpoint().map_err(|error| error.to_string())?;
        let read = entry
            .read(&mut chunk)
            .map_err(|error| format!("Tidak dapat membaca {path}: {error}"))?;
        if read == 0 {
            break;
        }
        bytes.extend_from_slice(&chunk[..read]);
    }
    if bytes.len() as u64 != size {
        return Err(format!("Ukuran entry archive berubah saat dibaca: {path}"));
    }
    Ok(bytes)
}

fn hash_bytes(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

fn normalize_path(path: &str) -> String {
    path.replace('\\', "/")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temporary_path(name: &str) -> std::path::PathBuf {
        std::env::temp_dir().join(format!(
            "mlflow-project-{name}-{}.mlflow",
            uuid::Uuid::new_v4()
        ))
    }

    fn approved_step() -> ProjectStep {
        ProjectStep {
            id: "step-1".to_string(),
            step_type: "missing_values".to_string(),
            step_name: "Fill missing values".to_string(),
            step_order: 1,
            status: "success".to_string(),
            user_decision: Some("approved".to_string()),
            generated_script: Some("df = df.fillna(0)".to_string()),
            reason: Some("Handle missing values".to_string()),
            technique_reason: Some("Preserve rows".to_string()),
            recommended_technique: Some("fillna".to_string()),
            parameters: None,
            render_mode: None,
        }
    }

    #[test]
    fn archive_round_trip_uses_canonical_schema_and_keeps_only_approved_replay_steps() {
        let dataset_path = temporary_path("dataset").with_extension("csv");
        std::fs::write(&dataset_path, "feature,target\n1,0\n").expect("write dataset");
        let archive_path = temporary_path("round-trip");
        write_project_archive(&archive_path, ProjectArchiveInput {
            training_started: Some(true),
            dataset_path: &dataset_path, dataset_name: "dataset.csv", source_path_hint: "C:\\private\\dataset.csv",
            algorithm: None, dataset_access_mode: Some(crate::ai::DatasetAccessMode::SampleData), session_step_catalog: Vec::new(), objective: None, steps: vec![approved_step()],
            execution_manifest: serde_json::json!({ "execution_manifest_version": 1, "dataset": {}, "steps": [{ "code": "df = df.fillna(0)" }], "artifacts": [] }),
            artifact_lease: None,
        }).expect("write archive");

        let restored = read_project_archive(&archive_path).expect("read archive");
        assert_eq!(restored.manifest.session.training_started, Some(true));
        assert_eq!(
            restored.manifest.session.dataset_access_mode,
            Some(crate::ai::DatasetAccessMode::SampleData)
        );
        let step = &restored.manifest.steps[0];
        assert_eq!(step.reason.as_deref(), Some("Handle missing values"));
        assert_eq!(step.technique_reason.as_deref(), Some("Preserve rows"));
        assert_eq!(step.recommended_technique.as_deref(), Some("fillna"));
        assert_eq!(
            restored.schema_validation.active_schema_version,
            PROJECT_SCHEMA_VERSION
        );
        assert_eq!(
            restored.replay_manifest["steps"].as_array().map(Vec::len),
            Some(1)
        );
        assert!(!serde_json::to_string(&restored.manifest)
            .expect("serialize manifest")
            .contains("kernel.json"));

        let _ = std::fs::remove_file(dataset_path);
        let _ = std::fs::remove_file(archive_path);
    }

    #[test]
    fn legacy_project_step_without_metadata_deserializes() {
        let mut value = serde_json::to_value(approved_step()).expect("serialize step");
        let object = value.as_object_mut().expect("step object");
        for field in ["reason", "technique_reason", "recommended_technique"] {
            object.remove(field);
        }
        let step: ProjectStep = serde_json::from_value(value).expect("read legacy step");
        assert!(step.reason.is_none());
        assert!(step.technique_reason.is_none());
        assert!(step.recommended_technique.is_none());
    }

    #[test]
    fn archive_packaging_handles_duplicate_execution_entries_safely() {
        let dataset_path = temporary_path("duplicate-dataset").with_extension("csv");
        std::fs::write(&dataset_path, "feature,target\n1,0\n").expect("write dataset");
        let archive_path = temporary_path("duplicate-executions");
        let first = approved_step();
        let mut second = approved_step();
        second.id = "step-2".to_string();
        second.step_order = 3;
        let mut third = approved_step();
        third.id = "step-3".to_string();
        third.step_order = 5;
        third.generated_script = Some("df = df.dropna()".to_string());
        write_project_archive(&archive_path, ProjectArchiveInput {
            training_started: None,
            dataset_path: &dataset_path, dataset_name: "dataset.csv", source_path_hint: "dataset.csv",
            algorithm: None, dataset_access_mode: None, session_step_catalog: Vec::new(), objective: None, steps: vec![third, second, first],
            execution_manifest: serde_json::json!({
                "execution_manifest_version": 1, "dataset": {}, "artifacts": [],
                "steps": [
                    { "step_id": "step-1", "code": "df = df.fillna(0)", "result_summary": { "execution_time_ms": 1 } },
                    { "step_id": "step-1", "code": "df = df.fillna(0)", "result_summary": { "execution_time_ms": 2 } }
                ]
            }),
            artifact_lease: None,
        }).expect("write archive with repeated executions");

        let restored = read_project_archive(&archive_path).expect("read archive");
        let steps = restored.replay_manifest["steps"]
            .as_array()
            .expect("replay steps");
        assert_eq!(steps.len(), 3);
        for (index, step) in steps.iter().enumerate() {
            assert_eq!(step["position"], index + 1);
            assert_eq!(step["step_id"], format!("step-{}", index + 1));
        }
        assert_eq!(steps[0]["result_summary"]["execution_time_ms"], 2);
        assert_eq!(steps[2]["validated"], true);
        assert_eq!(steps[2]["replayable"], true);
        assert_eq!(steps[2]["result_summary"]["execution_time_ms"], 0);
        let archive =
            ZipArchive::new(File::open(&archive_path).expect("open archive")).expect("read zip");
        let names: Vec<_> = archive
            .file_names()
            .filter(|name| name.starts_with("pipeline/scripts/"))
            .collect();
        assert_eq!(
            names,
            vec![
                "pipeline/scripts/0001-step-1.py",
                "pipeline/scripts/0003-step-2.py",
                "pipeline/scripts/0005-step-3.py"
            ]
        );
        drop(archive);
        let _ = std::fs::remove_file(dataset_path);
        let _ = std::fs::remove_file(archive_path);
    }

    #[test]
    fn legacy_schema_archive_migrates_in_temporary_state_and_requires_resave() {
        let archive_path = temporary_path("legacy-schema");
        let dataset = b"feature,target\n1,0\n";
        let legacy_manifest = ProjectManifest {
            project_schema_version: 0,
            engine_compatibility: EngineCompatibility {
                minimum_execution_manifest_version: EXECUTION_MANIFEST_VERSION,
                execution_engine: "jupyter-replay".to_string(),
            },
            dataset: ProjectDataset {
                archive_path: DATASET_PATH.to_string(),
                sha256: hash_bytes(dataset),
                source_path_hint: "dataset.csv".to_string(),
            },
            objective: None,
            session: ProjectSession {
                training_started: None,
                dataset_name: "dataset.csv".to_string(),
                algorithm: None,
                dataset_access_mode: None,
                session_step_catalog: Vec::new(),
            },
            steps: Vec::new(),
            execution_manifest: serde_json::json!({ "execution_manifest_version": EXECUTION_MANIFEST_VERSION, "steps": [] }),
            artifacts: Vec::new(),
        };
        let file = File::create(&archive_path).expect("create legacy archive");
        let mut writer = ZipWriter::new(file);
        let options = SimpleFileOptions::default().unix_permissions(0o100644);
        write_entry(
            &mut writer,
            LEGACY_MANIFEST_PATH,
            &serde_json::to_vec(&legacy_manifest).expect("encode legacy manifest"),
            options,
        )
        .expect("write manifest");
        write_entry(&mut writer, DATASET_PATH, dataset, options).expect("write dataset");
        writer.finish().expect("finish legacy archive");

        let restored = read_project_archive(&archive_path).expect("migrate legacy archive");

        assert!(restored.schema_validation.requires_resave);
        assert_eq!(restored.schema_validation.file_schema_version, 0);
        assert_eq!(
            restored.manifest.project_schema_version,
            PROJECT_SCHEMA_VERSION
        );

        let _ = std::fs::remove_file(archive_path);
    }

    #[test]
    fn archive_rejects_non_canonical_manifest_json() {
        let dataset_path = temporary_path("non-canonical-dataset").with_extension("csv");
        std::fs::write(&dataset_path, "feature,target\n1,0\n").expect("write dataset");
        let archive_path = temporary_path("non-canonical-manifest");
        write_project_archive(&archive_path, ProjectArchiveInput {
            training_started: None,
            dataset_path: &dataset_path, dataset_name: "dataset.csv", source_path_hint: "dataset.csv",
            algorithm: None, dataset_access_mode: None, session_step_catalog: Vec::new(), objective: None, steps: vec![approved_step()],
            execution_manifest: serde_json::json!({ "execution_manifest_version": 1, "dataset": {}, "steps": [{ "code": "df = df.fillna(0)" }], "artifacts": [] }),
            artifact_lease: None,
        }).expect("write archive");

        let source = File::open(&archive_path).expect("open canonical archive");
        let mut source = ZipArchive::new(source).expect("read canonical archive");
        let project = read_entry(
            &mut source,
            &ProjectSchemaRegistry
                .validate_archive(&archive_path)
                .expect("validate archive"),
            PROJECT_PATH,
            &mut DeadlineValidationBudget::for_archive_validation(),
        )
        .expect("read project");
        let dataset = read_entry(
            &mut source,
            &ProjectSchemaRegistry
                .validate_archive(&archive_path)
                .expect("validate archive"),
            DATASET_PATH,
            &mut DeadlineValidationBudget::for_archive_validation(),
        )
        .expect("read dataset");
        let script_path = "pipeline/scripts/0001-step-1.py";
        let script = read_entry(
            &mut source,
            &ProjectSchemaRegistry
                .validate_archive(&archive_path)
                .expect("validate archive"),
            script_path,
            &mut DeadlineValidationBudget::for_archive_validation(),
        )
        .expect("read script");
        drop(source);

        let output = File::create(&archive_path).expect("replace archive");
        let mut writer = ZipWriter::new(output);
        let options = SimpleFileOptions::default().unix_permissions(0o100644);
        write_entry(
            &mut writer,
            MANIFEST_PATH,
            b"{\"project_schema_version\":1,\"canonical_json_profile\":\"MLFlow-JCS-1\"}\n",
            options,
        )
        .expect("write tampered manifest");
        write_entry(&mut writer, PROJECT_PATH, &project, options).expect("write project");
        write_entry(&mut writer, DATASET_PATH, &dataset, options).expect("write dataset");
        write_entry(&mut writer, script_path, &script, options).expect("write script");
        writer.finish().expect("finish tampered archive");

        let error =
            read_project_archive(&archive_path).expect_err("non canonical manifest must fail");
        assert_eq!(error.code(), "non-canonical-json");

        let _ = std::fs::remove_file(dataset_path);
        let _ = std::fs::remove_file(archive_path);
    }
}
