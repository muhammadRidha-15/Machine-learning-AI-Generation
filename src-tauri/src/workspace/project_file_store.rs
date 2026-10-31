// filepath: src-tauri/src/workspace/project_file_store.rs

use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use sha2::{Digest, Sha256};
use uuid::Uuid;

const TOKEN_TTL: Duration = Duration::from_secs(60);

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProjectFileFingerprint {
    pub file_size: u64,
    pub modified_at_ms: u128,
    pub file_identity: Option<String>,
    pub content_hash: String,
    pub object_kind: &'static str,
}

#[derive(Debug, Clone)]
struct InspectedTarget {
    canonical_path: PathBuf,
    fingerprint: ProjectFileFingerprint,
}

#[derive(Debug, Clone)]
struct ApprovedTarget {
    target: InspectedTarget,
    request_nonce: String,
    expires_at: SystemTime,
}

#[derive(Debug, Serialize)]
#[serde(tag = "status", rename_all = "kebab-case")]
pub(crate) enum TargetInspectionResult {
    Missing {
        display_path: String,
    },
    OverwriteUnsupported {
        display_path: String,
        reason: &'static str,
    },
    Unsafe {
        display_path: Option<String>,
        reason: String,
    },
}

#[derive(Debug)]
pub(crate) struct PublishedProject {
    pub display_path: String,
    pub fingerprint: Option<ProjectFileFingerprint>,
}

/// A source archive whose identity and complete content fingerprint were
/// captured before import work begins.
#[derive(Debug, Clone)]
pub(crate) struct BoundProjectSource {
    canonical_path: PathBuf,
    fingerprint: ProjectFileFingerprint,
}

impl BoundProjectSource {
    pub(crate) fn path(&self) -> &Path {
        &self.canonical_path
    }
}

/// Owns target inspection and publishing so archive writers never write to a final path.
pub(crate) struct ProjectFileStore {
    approvals: Mutex<HashMap<String, ApprovedTarget>>,
}

impl Default for ProjectFileStore {
    fn default() -> Self {
        Self::new()
    }
}

impl ProjectFileStore {
    pub(crate) fn new() -> Self {
        Self {
            approvals: Mutex::new(HashMap::new()),
        }
    }

    pub(crate) fn inspect_target(
        &self,
        requested_path: &str,
    ) -> Result<TargetInspectionResult, String> {
        let target = normalize_target(requested_path)?;
        let display_path = target.display().to_string();
        if !target.exists() {
            return Ok(TargetInspectionResult::Missing { display_path });
        }
        let inspected = match inspect_existing_target(&target) {
            Ok(inspected) => inspected,
            Err(reason) => {
                return Ok(TargetInspectionResult::Unsafe {
                    display_path: Some(display_path),
                    reason,
                });
            }
        };

        // Native filesystem APIs expose no compare-and-replace operation bound to this
        // inspected object. Never issue a token that could be mistaken for safe overwrite.
        let _ = inspected;
        Ok(TargetInspectionResult::OverwriteUnsupported {
            display_path,
            reason: "overwrite-unsupported",
        })
    }

    /// Rejects links and non-files, then records the exact source identity.
    /// Import callers must re-check this binding before promotion.
    pub(crate) fn bind_import_source(&self, source: &Path) -> Result<BoundProjectSource, String> {
        let metadata = fs::symlink_metadata(source)
            .map_err(|error| format!("Tidak dapat membaca archive proyek: {error}"))?;
        if metadata.file_type().is_symlink() || !metadata.is_file() {
            return Err("unsafe-source: Archive proyek bukan regular file.".to_string());
        }
        let canonical_path = fs::canonicalize(source)
            .map_err(|error| format!("Tidak dapat menormalisasi archive proyek: {error}"))?;
        Ok(BoundProjectSource {
            fingerprint: fingerprint_path(&canonical_path)?,
            canonical_path,
        })
    }

    pub(crate) fn verify_import_source(&self, source: &BoundProjectSource) -> Result<(), String> {
        let current = self.bind_import_source(source.path())?;
        if current.canonical_path != source.canonical_path
            || current.fingerprint != source.fingerprint
        {
            return Err("source-changed: Archive proyek berubah selama import.".to_string());
        }
        Ok(())
    }

    pub(crate) fn publish_new<F, V>(
        &self,
        requested_path: &str,
        approved_target_token: Option<&str>,
        write_archive: F,
        validate_archive: V,
    ) -> Result<PublishedProject, String>
    where
        F: FnOnce(&Path) -> Result<(), String>,
        V: FnOnce(&Path) -> Result<(), String>,
    {
        let target = normalize_target(requested_path)?;
        if target.exists() {
            return self.publish_existing(&target, approved_target_token);
        }
        let parent = target
            .parent()
            .ok_or_else(|| "Target project tidak memiliki parent directory.".to_string())?;
        let canonical_parent = fs::canonicalize(parent)
            .map_err(|error| format!("Tidak dapat membuka direktori target project: {error}"))?;
        let canonical_target = canonical_parent.join(
            target
                .file_name()
                .ok_or_else(|| "Nama target project tidak valid.".to_string())?,
        );
        let temporary = canonical_parent.join(format!(
            ".{}.{}.tmp",
            canonical_target
                .file_name()
                .and_then(|name| name.to_str())
                .unwrap_or("project.mlflow"),
            Uuid::new_v4()
        ));

        let result = (|| {
            write_archive(&temporary)?;
            sync_and_close(&temporary)?;
            validate_archive(&temporary)?;
            publish_no_clobber(&temporary, &canonical_target)?;
            match fingerprint_path(&canonical_target) {
                Ok(fingerprint) => Ok(PublishedProject {
                    display_path: canonical_target.display().to_string(),
                    fingerprint: Some(fingerprint),
                }),
                Err(_) => Ok(PublishedProject {
                    display_path: canonical_target.display().to_string(),
                    fingerprint: None,
                }),
            }
        })();
        if temporary.exists() {
            fs::remove_file(&temporary).map_err(|error| {
                format!(
                    "{}; cleanup archive temporary gagal: {error}",
                    result.as_ref().err().cloned().unwrap_or_default()
                )
            })?;
        }
        result
    }

    fn publish_existing(
        &self,
        target: &Path,
        token: Option<&str>,
    ) -> Result<PublishedProject, String> {
        let Some(token) = token else {
            return Err("overwrite-unsupported".to_string());
        };
        let approval = self.take_approval(token)?;
        if approval.target.canonical_path != target || approval.request_nonce.is_empty() {
            return Err("stale-approval-token".to_string());
        }
        let current = inspect_existing_target(target)?;
        if current.fingerprint != approval.target.fingerprint {
            return Err("target-changed".to_string());
        }
        Err("overwrite-unsupported".to_string())
    }

    #[allow(dead_code)]
    fn approve_existing_target(&self, inspected: InspectedTarget) -> Result<String, String> {
        let token = Uuid::new_v4().to_string();
        self.approvals
            .lock()
            .map_err(|_| "Project target approval lock rusak.".to_string())?
            .insert(
                token.clone(),
                ApprovedTarget {
                    target: inspected,
                    request_nonce: Uuid::new_v4().to_string(),
                    expires_at: SystemTime::now() + TOKEN_TTL,
                },
            );
        Ok(token)
    }

    fn take_approval(&self, token: &str) -> Result<ApprovedTarget, String> {
        let approval = self
            .approvals
            .lock()
            .map_err(|_| "Project target approval lock rusak.".to_string())?
            .remove(token)
            .ok_or_else(|| "stale-approval-token".to_string())?;
        if SystemTime::now() > approval.expires_at {
            return Err("stale-approval-token".to_string());
        }
        Ok(approval)
    }
}

fn normalize_target(requested_path: &str) -> Result<PathBuf, String> {
    let requested = Path::new(requested_path.trim());
    if requested.as_os_str().is_empty() {
        return Err("Path target project kosong.".to_string());
    }
    let mut target = requested.to_path_buf();
    if target.extension().is_none() {
        target.set_extension("mlflow");
    }
    if target
        .extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| extension.eq_ignore_ascii_case("mlflow"))
        != Some(true)
    {
        return Err("Target project harus menggunakan ekstensi .mlflow.".to_string());
    }
    if target.file_name().is_none() {
        return Err("Nama target project tidak valid.".to_string());
    }
    Ok(target)
}

fn inspect_existing_target(target: &Path) -> Result<InspectedTarget, String> {
    let metadata = fs::symlink_metadata(target)
        .map_err(|error| format!("Tidak dapat membaca target project: {error}"))?;
    if metadata.file_type().is_symlink() || !metadata.is_file() {
        return Err("Target project bukan regular file aman.".to_string());
    }
    let canonical_path = fs::canonicalize(target)
        .map_err(|error| format!("Tidak dapat menormalisasi target project: {error}"))?;
    Ok(InspectedTarget {
        canonical_path,
        fingerprint: fingerprint_path(target)?,
    })
}

fn fingerprint_path(path: &Path) -> Result<ProjectFileFingerprint, String> {
    let metadata = fs::symlink_metadata(path)
        .map_err(|error| format!("Tidak dapat membaca metadata project export: {error}"))?;
    if metadata.file_type().is_symlink() || !metadata.is_file() {
        return Err("Project export bukan regular file.".to_string());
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
    let mut buffer = [0_u8; 8192];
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

fn sync_and_close(path: &Path) -> Result<(), String> {
    let mut file = File::options()
        .write(true)
        .open(path)
        .map_err(|error| format!("Tidak dapat membuka archive temporary: {error}"))?;
    file.flush()
        .map_err(|error| format!("Tidak dapat flush archive temporary: {error}"))?;
    file.sync_all()
        .map_err(|error| format!("Tidak dapat sync archive temporary: {error}"))?;
    drop(file);
    Ok(())
}

fn publish_no_clobber(temporary: &Path, target: &Path) -> Result<(), String> {
    fs::hard_link(temporary, target).map_err(|error| {
        if target.exists() {
            "target-exists".to_string()
        } else {
            format!("publish-no-clobber-unsupported: {error}")
        }
    })?;
    fs::remove_file(temporary).map_err(|error| {
        format!("Project sudah dipublikasikan tetapi cleanup temporary gagal: {error}")
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn directory(name: &str) -> PathBuf {
        let path =
            std::env::temp_dir().join(format!("project-file-store-{name}-{}", Uuid::new_v4()));
        fs::create_dir_all(&path).expect("create test directory");
        path
    }

    #[test]
    fn normalizes_missing_mlflow_extension() {
        assert_eq!(
            normalize_target("project").expect("normalize"),
            PathBuf::from("project.mlflow")
        );
    }

    #[test]
    fn bound_import_source_rejects_content_changes() {
        let directory = directory("source-binding");
        let source = directory.join("project.mlflow");
        fs::write(&source, b"original").expect("write source");
        let store = ProjectFileStore::new();
        let bound = store.bind_import_source(&source).expect("bind source");

        fs::write(&source, b"changed").expect("change source");

        assert_eq!(
            store
                .verify_import_source(&bound)
                .expect_err("reject changed source"),
            "source-changed: Archive proyek berubah selama import."
        );
        let _ = fs::remove_dir_all(directory);
    }

    #[cfg(windows)]
    #[test]
    fn bound_import_source_rejects_symlink_reparse_points() {
        use std::os::windows::fs::symlink_file;

        let directory = directory("source-reparse");
        let target = directory.join("target.mlflow");
        let link = directory.join("link.mlflow");
        fs::write(&target, b"archive").expect("write target");
        symlink_file(&target, &link).expect("create file symlink");

        assert!(ProjectFileStore::new().bind_import_source(&link).is_err());
        let _ = fs::remove_dir_all(directory);
    }

    #[test]
    fn publish_new_never_clobbers_existing_target_and_cleans_temporary() {
        let directory = directory("no-clobber");
        let target = directory.join("existing.mlflow");
        fs::write(&target, b"original").expect("write original");
        let store = ProjectFileStore::new();
        let error = store
            .publish_new(
                target.to_str().expect("path"),
                None,
                |temporary| fs::write(temporary, b"new").map_err(|error| error.to_string()),
                |_| Ok(()),
            )
            .expect_err("existing target is refused");
        assert_eq!(error, "overwrite-unsupported");
        assert_eq!(fs::read(&target).expect("read original"), b"original");
        assert!(fs::read_dir(&directory)
            .expect("read directory")
            .all(|entry| !entry
                .expect("entry")
                .file_name()
                .to_string_lossy()
                .contains(".tmp")));
        let _ = fs::remove_dir_all(directory);
    }

    #[test]
    fn validation_failure_keeps_target_absent_and_removes_temporary() {
        let directory = directory("validation");
        let target = directory.join("new.mlflow");
        let store = ProjectFileStore::new();
        let error = store
            .publish_new(
                target.to_str().expect("path"),
                None,
                |temporary| fs::write(temporary, b"invalid").map_err(|error| error.to_string()),
                |_| Err("archive-invalid".to_string()),
            )
            .expect_err("validation fails");
        assert_eq!(error, "archive-invalid");
        assert!(!target.exists());
        assert!(fs::read_dir(&directory)
            .expect("read directory")
            .all(|entry| !entry
                .expect("entry")
                .file_name()
                .to_string_lossy()
                .contains(".tmp")));
        let _ = fs::remove_dir_all(directory);
    }
}
