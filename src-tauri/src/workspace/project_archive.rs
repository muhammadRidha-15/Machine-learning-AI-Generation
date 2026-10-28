// filepath: src-tauri/src/workspace/project_archive.rs
//
// Phase 8 archive format. This module deliberately persists reproducible inputs
// only; kernels, connection files, ports, and arbitrary globals are excluded.

use std::fs::File;
use std::io::{Read, Write};
use std::path::Path;

use sha2::{Digest, Sha256};
use zip::write::SimpleFileOptions;
use zip::{ZipArchive, ZipWriter};

use crate::models::{
    EngineCompatibility, ProjectArtifact, ProjectDataset, ProjectManifest, ProjectSession,
    ProjectStep, EXECUTION_MANIFEST_VERSION, PROJECT_SCHEMA_VERSION,
};

const MANIFEST_PATH: &str = "project/manifest.json";
const DATASET_PATH: &str = "dataset/primary.csv";

pub(crate) struct ProjectArchiveInput<'a> {
    pub dataset_path: &'a Path,
    pub dataset_name: &'a str,
    pub source_path_hint: &'a str,
    pub algorithm: Option<String>,
    pub objective: Option<crate::models::ObjectiveSpec>,
    pub steps: Vec<ProjectStep>,
    pub execution_manifest: serde_json::Value,
}

pub(crate) struct RestoredProject {
    pub manifest: ProjectManifest,
    pub dataset: Vec<u8>,
    pub replay_manifest: serde_json::Value,
}

pub(crate) fn write_project_archive(destination: &Path, input: ProjectArchiveInput<'_>) -> Result<(), String> {
    let dataset = std::fs::read(input.dataset_path)
        .map_err(|error| format!("Tidak dapat membaca dataset proyek: {error}"))?;
    let dataset_sha256 = hash_bytes(&dataset);
    let (mut execution_manifest, scripts) = package_replay_scripts(input.execution_manifest, &input.steps)?;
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
            sha256: execution_manifest["dataset"]["sha256"].as_str().unwrap_or_default().to_string(),
            source_path_hint: normalize_path(input.source_path_hint),
        },
        objective: input.objective,
        session: ProjectSession { dataset_name: input.dataset_name.to_string(), algorithm: input.algorithm },
        steps: input.steps,
        execution_manifest,
        artifacts: Vec::<ProjectArtifact>::new(),
    };

    let file = File::create(destination).map_err(|error| format!("Tidak dapat membuat proyek: {error}"))?;
    let mut archive = ZipWriter::new(file);
    let options = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    write_entry(&mut archive, DATASET_PATH, &dataset, options)?;
    for (path, script) in scripts {
        write_entry(&mut archive, &path, script.as_bytes(), options)?;
    }
    let manifest_bytes = serde_json::to_vec_pretty(&manifest)
        .map_err(|error| format!("Tidak dapat menyandikan manifest proyek: {error}"))?;
    write_entry(&mut archive, MANIFEST_PATH, &manifest_bytes, options)?;
    archive.finish().map_err(|error| format!("Tidak dapat menyelesaikan proyek: {error}"))?;
    Ok(())
}

pub(crate) fn read_project_archive(source: &Path) -> Result<RestoredProject, String> {
    let file = File::open(source).map_err(|error| format!("Tidak dapat membuka proyek: {error}"))?;
    let mut archive = ZipArchive::new(file).map_err(|error| format!("File .mlflow bukan ZIP valid: {error}"))?;
    let manifest_bytes = read_entry(&mut archive, MANIFEST_PATH)?;
    let manifest: ProjectManifest = serde_json::from_slice(&manifest_bytes)
        .map_err(|error| format!("Manifest proyek tidak valid: {error}"))?;
    validate_project_manifest(&manifest)?;
    let dataset = read_entry(&mut archive, &manifest.dataset.archive_path)?;
    if hash_bytes(&dataset) != manifest.dataset.sha256 {
        return Err("Integritas dataset proyek gagal diverifikasi".to_string());
    }
    let replay_manifest = hydrate_replay_scripts(&mut archive, &manifest.execution_manifest)?;
    Ok(RestoredProject { manifest, dataset, replay_manifest })
}

fn package_replay_scripts(
    mut execution_manifest: serde_json::Value,
    steps: &[ProjectStep],
) -> Result<(serde_json::Value, Vec<(String, String)>), String> {
    let approved_scripts: Vec<&ProjectStep> = steps.iter().filter(|step| {
        step.status == "success"
            && step.user_decision.as_deref() == Some("approved")
            && step.step_type != "load_data"
            && step.generated_script.as_ref().is_some_and(|script| !script.trim().is_empty())
    }).collect();
    let Some(entries) = execution_manifest.get_mut("steps").and_then(serde_json::Value::as_array_mut) else {
        return Err("Manifest replay sidecar tidak memiliki daftar step".to_string());
    };
    let mut scripts = Vec::new();
    let mut selected = Vec::new();
    for entry in entries.iter() {
        let Some(code) = entry.get("code").and_then(serde_json::Value::as_str) else { continue };
        let Some(step) = approved_scripts.iter().find(|step| step.generated_script.as_deref() == Some(code)) else { continue };
        let path = format!("pipeline/scripts/{:04}-{}.py", step.step_order, step.id);
        let mut persisted = entry.clone();
        persisted["step_id"] = serde_json::Value::String(step.id.clone());
        persisted["position"] = serde_json::json!(step.step_order);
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

fn hydrate_replay_scripts(archive: &mut ZipArchive<File>, persisted: &serde_json::Value) -> Result<serde_json::Value, String> {
    let mut manifest = persisted.clone();
    let Some(steps) = manifest.get_mut("steps").and_then(serde_json::Value::as_array_mut) else {
        return Err("Manifest replay proyek tidak memiliki daftar step".to_string());
    };
    for step in steps {
        let path = step.get("script_path").and_then(serde_json::Value::as_str)
            .ok_or_else(|| "Step replay tidak memiliki path script".to_string())?;
        let script = read_entry(archive, path)?;
        let code = String::from_utf8(script).map_err(|_| "Script proyek bukan UTF-8 valid".to_string())?;
        let hash = step.get("script_sha256").and_then(serde_json::Value::as_str).unwrap_or_default();
        if hash_bytes(code.as_bytes()) != hash {
            return Err(format!("Integritas script replay gagal: {path}"));
        }
        step["code"] = serde_json::Value::String(code);
    }
    Ok(manifest)
}

fn validate_project_manifest(manifest: &ProjectManifest) -> Result<(), String> {
    if manifest.project_schema_version != PROJECT_SCHEMA_VERSION {
        return Err(format!("Proyek memakai schema v{} yang tidak didukung. Perbarui MLFlow Studio atau ekspor ulang proyek.", manifest.project_schema_version));
    }
    if manifest.engine_compatibility.minimum_execution_manifest_version > EXECUTION_MANIFEST_VERSION {
        return Err("Proyek memerlukan execution engine yang lebih baru".to_string());
    }
    if manifest.execution_manifest.get("execution_manifest_version") != Some(&serde_json::json!(EXECUTION_MANIFEST_VERSION)) {
        return Err("Versi execution manifest proyek tidak didukung".to_string());
    }
    if !manifest.dataset.archive_path.starts_with("dataset/") || manifest.dataset.archive_path.contains("..") {
        return Err("Path dataset proyek tidak aman".to_string());
    }
    Ok(())
}

fn write_entry(writer: &mut ZipWriter<File>, path: &str, bytes: &[u8], options: SimpleFileOptions) -> Result<(), String> {
    writer.start_file(path, options).map_err(|error| format!("Tidak dapat menulis {path}: {error}"))?;
    writer.write_all(bytes).map_err(|error| format!("Tidak dapat menulis {path}: {error}"))
}

fn read_entry(archive: &mut ZipArchive<File>, path: &str) -> Result<Vec<u8>, String> {
    if path.contains("..") || path.starts_with('/') || path.starts_with('\\') {
        return Err("Archive berisi path tidak aman".to_string());
    }
    let mut entry = archive.by_name(path).map_err(|_| format!("Archive tidak memiliki {path}"))?;
    let mut bytes = Vec::new();
    entry.read_to_end(&mut bytes).map_err(|error| format!("Tidak dapat membaca {path}: {error}"))?;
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
        std::env::temp_dir().join(format!("mlflow-project-{name}-{}.mlflow", uuid::Uuid::new_v4()))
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
            parameters: None,
        }
    }

    #[test]
    fn archive_round_trip_keeps_only_approved_successful_replay_steps() {
        let dataset_path = temporary_path("dataset").with_extension("csv");
        std::fs::write(&dataset_path, "feature,target\n1,0\n").expect("write dataset");
        let archive_path = temporary_path("round-trip");
        let mut ignored = approved_step();
        ignored.id = "step-2".to_string();
        ignored.status = "failed".to_string();
        let manifest = serde_json::json!({
            "execution_manifest_version": 1,
            "dataset": { "source_path_hint": "ignored", "sha256": "ignored" },
            "objective": {},
            "steps": [
                { "code": "df = df.fillna(0)", "status": "success", "validated": true, "replayable": true },
                { "code": "raise RuntimeError()", "status": "success", "validated": true, "replayable": true }
            ],
            "artifacts": []
        });

        write_project_archive(
            &archive_path,
            ProjectArchiveInput {
                dataset_path: &dataset_path,
                dataset_name: "dataset.csv",
                source_path_hint: "C:\\private\\dataset.csv",
                algorithm: None,
                objective: None,
                steps: vec![approved_step(), ignored],
                execution_manifest: manifest,
            },
        ).expect("write archive");

        let restored = read_project_archive(&archive_path).expect("read archive");
        assert_eq!(restored.replay_manifest["steps"].as_array().map(Vec::len), Some(1));
        assert_eq!(restored.replay_manifest["steps"][0]["step_id"], "step-1");
        assert_eq!(restored.replay_manifest["steps"][0]["code"], "df = df.fillna(0)");
        assert!(!serde_json::to_string(&restored.manifest).expect("serialize manifest").contains("kernel.json"));

        let _ = std::fs::remove_file(dataset_path);
        let _ = std::fs::remove_file(archive_path);
    }

    #[test]
    fn future_project_schema_has_clear_compatibility_error() {
        let manifest = ProjectManifest {
            project_schema_version: PROJECT_SCHEMA_VERSION + 1,
            engine_compatibility: EngineCompatibility {
                minimum_execution_manifest_version: EXECUTION_MANIFEST_VERSION,
                execution_engine: "jupyter-replay".to_string(),
            },
            dataset: ProjectDataset { archive_path: DATASET_PATH.to_string(), sha256: "hash".to_string(), source_path_hint: "dataset.csv".to_string() },
            objective: None,
            session: ProjectSession { dataset_name: "dataset.csv".to_string(), algorithm: None },
            steps: Vec::new(),
            execution_manifest: serde_json::json!({ "execution_manifest_version": 1 }),
            artifacts: Vec::new(),
        };
        assert!(validate_project_manifest(&manifest).expect_err("future version must fail").contains("schema v"));
    }

    #[test]
    fn corrupt_or_tampered_archive_is_rejected_before_a_project_is_restored() {
        let corrupt_path = temporary_path("corrupt");
        std::fs::write(&corrupt_path, "not a zip archive").expect("write corrupt archive");
        let corrupt_error = match read_project_archive(&corrupt_path) {
            Ok(_) => panic!("corrupt archive must fail"),
            Err(error) => error,
        };
        assert!(corrupt_error.contains("bukan ZIP valid"));

        let dataset_path = temporary_path("tampered-dataset").with_extension("csv");
        std::fs::write(&dataset_path, "feature,target\n1,0\n").expect("write dataset");
        let tampered_path = temporary_path("tampered-script");
        let script_path = "pipeline/scripts/0001-step-1.py";
        let expected_script = "df = df.fillna(0)";
        let dataset = std::fs::read(&dataset_path).expect("read dataset");
        let manifest = ProjectManifest {
            project_schema_version: PROJECT_SCHEMA_VERSION,
            engine_compatibility: EngineCompatibility {
                minimum_execution_manifest_version: EXECUTION_MANIFEST_VERSION,
                execution_engine: "jupyter-replay".to_string(),
            },
            dataset: ProjectDataset {
                archive_path: DATASET_PATH.to_string(),
                sha256: hash_bytes(&dataset),
                source_path_hint: "dataset.csv".to_string(),
            },
            objective: None,
            session: ProjectSession { dataset_name: "dataset.csv".to_string(), algorithm: None },
            steps: vec![approved_step()],
            execution_manifest: serde_json::json!({
                "execution_manifest_version": EXECUTION_MANIFEST_VERSION,
                "dataset": { "source_path_hint": "dataset.csv", "sha256": hash_bytes(&dataset) },
                "objective": {},
                "steps": [{
                    "step_id": "step-1",
                    "position": 1,
                    "status": "success",
                    "validated": true,
                    "replayable": true,
                    "script_path": script_path,
                    "script_sha256": hash_bytes(expected_script.as_bytes())
                }],
                "artifacts": []
            }),
            artifacts: Vec::new(),
        };
        let file = File::create(&tampered_path).expect("create tampered archive");
        let mut writer = ZipWriter::new(file);
        let options = SimpleFileOptions::default();
        write_entry(&mut writer, DATASET_PATH, &dataset, options).expect("write dataset entry");
        write_entry(&mut writer, script_path, b"df = df.fillna(999)", options).expect("write tampered script");
        let manifest_bytes = serde_json::to_vec(&manifest).expect("serialize manifest");
        write_entry(&mut writer, MANIFEST_PATH, &manifest_bytes, options).expect("write manifest entry");
        writer.finish().expect("finish tampered archive");

        let tampered_error = match read_project_archive(&tampered_path) {
            Ok(_) => panic!("tampered script must fail"),
            Err(error) => error,
        };
        assert!(tampered_error.contains("Integritas script replay gagal"));

        let _ = std::fs::remove_file(corrupt_path);
        let _ = std::fs::remove_file(dataset_path);
        let _ = std::fs::remove_file(tampered_path);
    }
}
