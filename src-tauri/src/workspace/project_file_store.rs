// filepath: src-tauri/src/workspace/project_file_store.rs

use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::models::{
    DiscardPreparedArchiveArgs, DiscardPreparedArchiveDto, PreparedArchiveDto, ProjectBaselineDto,
    PublicationOutcomeDto, PublishProjectArchiveArgs, SchemaContractDto, TargetInspectionDto,
};

const TOKEN_TTL: Duration = Duration::from_secs(60);

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProjectFileFingerprint {
    pub file_size: u64,
    pub modified_at_ms: u128,
    pub file_identity: Option<String>,
    pub content_hash: String,
    pub object_kind: String,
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
#[serde(tag = "status", rename_all = "kebab-case", rename_all_fields = "camelCase")]
pub(crate) enum TargetInspectionResult {
    Missing {
        display_path: String,
    },
    Conflict {
        display_path: String,
        fingerprint: ProjectFileFingerprint,
        approval_token: String,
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

#[derive(Debug, Clone)]
struct PreparedProjectArchive {
    operation_id: String,
    target_path: PathBuf,
    staging_path: PathBuf,
    project_revision: u64,
    schema: SchemaContractDto,
    source_baseline: Option<ProjectBaselineDto>,
    archive_fingerprint: String,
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
    prepared_archives: Mutex<HashMap<String, PreparedProjectArchive>>,
    publication_outcomes: Mutex<HashMap<String, PublicationOutcomeDto>>,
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
            prepared_archives: Mutex::new(HashMap::new()),
            publication_outcomes: Mutex::new(HashMap::new()),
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

        // The token binds the replacement to the exact target identity and content
        // observed here, so a later comparison-and-replace cannot clobber external edits.
        let approval_token = self.approve_existing_target(inspected.clone())?;
        Ok(TargetInspectionResult::Conflict {
            display_path,
            fingerprint: inspected.fingerprint,
            approval_token,
        })
    }

    pub(crate) fn inspect_persistence_target(
        &self,
        requested_path: &str,
        project_revision: u64,
    ) -> Result<TargetInspectionDto, String> {
        let target = normalize_target(requested_path)?;
        let inspected_at = unix_timestamp_ms().to_string();
        if !target.exists() {
            return Ok(TargetInspectionDto {
                target_path: target.display().to_string(),
                target_exists: false,
                target_kind: "missing".to_string(),
                native_overwrite_capability: "supported".to_string(),
                create_only_capability: "supported".to_string(),
                baseline: None,
                inspected_at,
            });
        }
        let fingerprint = fingerprint_path(&target)?;
        Ok(TargetInspectionDto {
            target_path: target.display().to_string(),
            target_exists: true,
            target_kind: "regular-file".to_string(),
            native_overwrite_capability: "supported".to_string(),
            create_only_capability: "supported".to_string(),
            baseline: Some(ProjectBaselineDto {
                target_path: target.display().to_string(),
                fingerprint,
                observed_at_revision: project_revision,
            }),
            inspected_at,
        })
    }

    pub(crate) fn prepare_archive<F, V>(
        &self,
        operation_id: &str,
        requested_path: &str,
        project_revision: u64,
        schema: SchemaContractDto,
        source_baseline: Option<ProjectBaselineDto>,
        write_archive: F,
        validate_archive: V,
    ) -> Result<PreparedArchiveDto, String>
    where
        F: FnOnce(&Path) -> Result<(), String>,
        V: FnOnce(&Path) -> Result<(), String>,
    {
        if operation_id.trim().is_empty() {
            return Err("operation-id-required".to_string());
        }
        let target = normalize_target(requested_path)?;
        let parent = target
            .parent()
            .ok_or_else(|| "Target project tidak memiliki parent directory.".to_string())?;
        let parent = fs::canonicalize(parent)
            .map_err(|error| format!("Tidak dapat membuka direktori target project: {error}"))?;
        let file_name = target
            .file_name()
            .and_then(|name| name.to_str())
            .ok_or_else(|| "Nama target project tidak valid.".to_string())?;
        let target_path = parent.join(file_name);
        if target_path.exists() {
            let baseline = source_baseline
                .as_ref()
                .ok_or_else(|| "target-approval-required".to_string())?;
            if !baseline_matches(&target_path, baseline) {
                return Err("target-changed".to_string());
            }
        }
        let prepared_archive_id = Uuid::new_v4().to_string();
        let staging_path = parent.join(format!(".{file_name}.{prepared_archive_id}.mlflow.staging"));

        let result = (|| {
            write_archive(&staging_path)?;
            sync_and_close(&staging_path)?;
            validate_archive(&staging_path)?;
            let archive_fingerprint = fingerprint_path(&staging_path)?.content_hash;
            let prepared = PreparedProjectArchive {
                operation_id: operation_id.to_string(),
                target_path: target_path.clone(),
                staging_path: staging_path.clone(),
                project_revision,
                schema: schema.clone(),
                source_baseline: source_baseline.clone(),
                archive_fingerprint: archive_fingerprint.clone(),
            };
            self.prepared_archives
                .lock()
                .map_err(|_| "Prepared archive lock rusak.".to_string())?
                .insert(prepared_archive_id.clone(), prepared);
            Ok(PreparedArchiveDto {
                operation_id: operation_id.to_string(),
                prepared_archive_id,
                staging_path: staging_path.display().to_string(),
                target_path: target_path.display().to_string(),
                project_revision,
                schema,
                source_baseline,
                archive_fingerprint,
                staging_handle_state: "closed".to_string(),
                baseline_handle_state: "closed".to_string(),
                prepared_at: unix_timestamp_ms().to_string(),
            })
        })();
        if result.is_err() && staging_path.exists() {
            let _ = fs::remove_file(&staging_path);
        }
        result
    }

    pub(crate) fn publish_prepared(
        &self,
        request: &PublishProjectArchiveArgs,
    ) -> Result<PublicationOutcomeDto, String> {
        let prepared = self.prepared_for_operation(
            &request.prepared_archive_id,
            &request.operation_id,
        )?;
        if canonical_target_path(&request.target_path)? != prepared.target_path {
            return Err("prepared-target-mismatch".to_string());
        }
        if request.schema != prepared.schema {
            return Err("registry-failed: Kontrak schema proyek berubah sebelum publikasi.".to_string());
        }
        let prepared = self.take_prepared(&request.prepared_archive_id, &request.operation_id)?;
        let outcome = if prepared.target_path.exists() {
            publish_prepared_replacement(&prepared)
        } else {
            match publish_no_clobber(&prepared.staging_path, &prepared.target_path) {
                Ok(()) => publication_after_write(&prepared),
                Err(error) if error == "target-exists" => PublicationOutcomeDto::Conflict {
                    reason: "target-appeared".to_string(),
                },
                Err(error) if error.to_ascii_lowercase().contains("permission") => {
                    PublicationOutcomeDto::PermissionDenied { os_code: None }
                }
                Err(_) => PublicationOutcomeDto::PublicationUnverified { os_code: None },
            }
        };
        if prepared.staging_path.exists() {
            let _ = fs::remove_file(&prepared.staging_path);
        }
        self.record_outcome(&prepared.operation_id, outcome.clone())?;
        Ok(outcome)
    }

    pub(crate) fn discard_prepared(
        &self,
        request: &DiscardPreparedArchiveArgs,
    ) -> Result<DiscardPreparedArchiveDto, String> {
        let mut prepared_archives = self
            .prepared_archives
            .lock()
            .map_err(|_| "Prepared archive lock rusak.".to_string())?;
        let prepared = prepared_archives.get(&request.prepared_archive_id).cloned();
        let status = match prepared {
            Some(prepared) => {
                if prepared.operation_id != request.operation_id {
                    return Err("prepared-operation-mismatch".to_string());
                }
                prepared_archives.remove(&request.prepared_archive_id);
                drop(prepared_archives);
                if prepared.staging_path.exists() {
                    fs::remove_file(&prepared.staging_path)
                        .map_err(|error| format!("Tidak dapat menghapus archive staged: {error}"))?;
                    "discarded"
                } else {
                    "already-absent"
                }
            }
            None => "already-absent",
        };
        Ok(DiscardPreparedArchiveDto {
            operation_id: request.operation_id.clone(),
            prepared_archive_id: request.prepared_archive_id.clone(),
            status: status.to_string(),
        })
    }

    pub(crate) fn reconcile_publication(
        &self,
        operation_id: &str,
        target_path: &str,
        expected_archive_fingerprint: &str,
        project_revision: u64,
    ) -> Result<PublicationOutcomeDto, String> {
        if let Some(outcome) = self
            .publication_outcomes
            .lock()
            .map_err(|_| "Publication outcome lock rusak.".to_string())?
            .get(operation_id)
            .cloned()
        {
            return Ok(outcome);
        }
        let target = normalize_target(target_path)?;
        let outcome = match fingerprint_path(&target) {
            Ok(fingerprint) if fingerprint.content_hash == expected_archive_fingerprint => {
                PublicationOutcomeDto::VerifiedSuccess {
                    baseline: ProjectBaselineDto {
                        target_path: target.display().to_string(),
                        fingerprint,
                        observed_at_revision: project_revision,
                    },
                }
            }
            Ok(_) => PublicationOutcomeDto::Conflict {
                reason: "content-changed".to_string(),
            },
            Err(_) => PublicationOutcomeDto::PublicationUnverified { os_code: None },
        };
        self.record_outcome(operation_id, outcome.clone())?;
        Ok(outcome)
    }

    fn take_prepared(
        &self,
        prepared_archive_id: &str,
        operation_id: &str,
    ) -> Result<PreparedProjectArchive, String> {
        let mut prepared_archives = self
            .prepared_archives
            .lock()
            .map_err(|_| "Prepared archive lock rusak.".to_string())?;
        let prepared = prepared_archives
            .get(prepared_archive_id)
            .ok_or_else(|| "prepared-archive-not-found".to_string())?;
        if prepared.operation_id != operation_id {
            return Err("prepared-operation-mismatch".to_string());
        }
        prepared_archives
            .remove(prepared_archive_id)
            .ok_or_else(|| "prepared-archive-not-found".to_string())
    }

    fn prepared_for_operation(
        &self,
        prepared_archive_id: &str,
        operation_id: &str,
    ) -> Result<PreparedProjectArchive, String> {
        let prepared_archives = self
            .prepared_archives
            .lock()
            .map_err(|_| "Prepared archive lock rusak.".to_string())?;
        let prepared = prepared_archives
            .get(prepared_archive_id)
            .ok_or_else(|| "prepared-archive-not-found".to_string())?;
        if prepared.operation_id != operation_id {
            return Err("prepared-operation-mismatch".to_string());
        }
        Ok(prepared.clone())
    }

    fn record_outcome(&self, operation_id: &str, outcome: PublicationOutcomeDto) -> Result<(), String> {
        self.publication_outcomes
            .lock()
            .map_err(|_| "Publication outcome lock rusak.".to_string())?
            .insert(operation_id.to_string(), outcome);
        Ok(())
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
            return self.publish_existing(&target, approved_target_token, write_archive, validate_archive);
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

    /// Replaces the approved target atomically after proving it still matches the
    /// fingerprint captured at inspection time.
    fn publish_existing<F, V>(
        &self,
        target: &Path,
        token: Option<&str>,
        write_archive: F,
        validate_archive: V,
    ) -> Result<PublishedProject, String>
    where
        F: FnOnce(&Path) -> Result<(), String>,
        V: FnOnce(&Path) -> Result<(), String>,
    {
        let token = token.ok_or_else(|| "target-approval-required".to_string())?;
        let approval = self.peek_approval(token)?;
        if approval.request_nonce.is_empty() {
            return Err("stale-approval-token".to_string());
        }
        // Inspect the path the caller handed us so the canonical path (and its
        // on-disk casing) is exactly what the approval was minted from.
        let current = inspect_existing_target(target)?;
        if current.canonical_path != approval.target.canonical_path
            || current.fingerprint != approval.target.fingerprint
        {
            return Err("target-changed".to_string());
        }
        let canonical_target = current.canonical_path;
        let parent = canonical_target
            .parent()
            .ok_or_else(|| "Target project tidak memiliki parent directory.".to_string())?;
        let file_name = canonical_target
            .file_name()
            .and_then(|name| name.to_str())
            .ok_or_else(|| "Nama target project tidak valid.".to_string())?;
        let staging_path =
            parent.join(format!(".{file_name}.{}.mlflow.staging", Uuid::new_v4()));

        let result = (|| {
            // Claim the one-shot approval only once the target has been proven
            // unchanged, so a transient mismatch does not burn the token.
            self.take_approval(token)?;
            write_archive(&staging_path)?;
            sync_and_close(&staging_path)?;
            validate_archive(&staging_path)?;
            let staged_fingerprint = fingerprint_path(&staging_path)?;

            // Re-check immediately before the replacement so edits made after the
            // inspection cannot be overwritten silently.
            let recheck = inspect_existing_target(&canonical_target)?;
            if recheck.fingerprint != approval.target.fingerprint {
                return Err("target-changed".to_string());
            }

            fs::rename(&staging_path, &canonical_target)
                .map_err(|error| format!("Tidak dapat mengganti file proyek: {error}"))?;

            let display_path = canonical_target.display().to_string();
            match fingerprint_path(&canonical_target) {
                Ok(fingerprint) if fingerprint.content_hash == staged_fingerprint.content_hash => {
                    Ok(PublishedProject {
                        display_path,
                        fingerprint: Some(fingerprint),
                    })
                }
                _ => Ok(PublishedProject {
                    display_path,
                    fingerprint: None,
                }),
            }
        })();
        if staging_path.exists() {
            let _ = fs::remove_file(&staging_path);
        }
        result
    }

    fn approve_existing_target(&self, inspected: InspectedTarget) -> Result<String, String> {
        let token = Uuid::new_v4().to_string();
        let mut approvals = self
            .approvals
            .lock()
            .map_err(|_| "Project target approval lock rusak.".to_string())?;
        let now = SystemTime::now();
        approvals.retain(|_, approval| approval.expires_at >= now);
        approvals.insert(
            token.clone(),
            ApprovedTarget {
                target: inspected,
                request_nonce: Uuid::new_v4().to_string(),
                expires_at: now + TOKEN_TTL,
            },
        );
        Ok(token)
    }

    /// Reads a live approval without consuming it so callers can validate the
    /// target before committing to the one-shot replacement.
    fn peek_approval(&self, token: &str) -> Result<ApprovedTarget, String> {
        let approvals = self
            .approvals
            .lock()
            .map_err(|_| "Project target approval lock rusak.".to_string())?;
        let approval = approvals
            .get(token)
            .ok_or_else(|| "stale-approval-token".to_string())?;
        if SystemTime::now() > approval.expires_at {
            return Err("stale-approval-token".to_string());
        }
        Ok(approval.clone())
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

fn publish_prepared_replacement(prepared: &PreparedProjectArchive) -> PublicationOutcomeDto {
    let Some(baseline) = prepared.source_baseline.as_ref() else {
        return PublicationOutcomeDto::Conflict {
            reason: "target-appeared".to_string(),
        };
    };
    if !baseline_matches(&prepared.target_path, baseline) {
        return PublicationOutcomeDto::Conflict {
            reason: "target-changed".to_string(),
        };
    }
    match fs::rename(&prepared.staging_path, &prepared.target_path) {
        Ok(()) => publication_after_write(prepared),
        Err(error) if error.kind() == std::io::ErrorKind::PermissionDenied => {
            PublicationOutcomeDto::PermissionDenied { os_code: None }
        }
        Err(_) => PublicationOutcomeDto::PublicationUnverified { os_code: None },
    }
}

fn publication_after_write(prepared: &PreparedProjectArchive) -> PublicationOutcomeDto {
    match fingerprint_path(&prepared.target_path) {
        Ok(fingerprint) if fingerprint.content_hash == prepared.archive_fingerprint => {
            PublicationOutcomeDto::VerifiedSuccess {
                baseline: ProjectBaselineDto {
                    target_path: prepared.target_path.display().to_string(),
                    fingerprint,
                    observed_at_revision: prepared.project_revision,
                },
            }
        }
        _ => PublicationOutcomeDto::PublicationUnverified { os_code: None },
    }
}

fn baseline_matches(target: &Path, baseline: &ProjectBaselineDto) -> bool {
    let Ok(baseline_path) = canonical_target_path(&baseline.target_path) else {
        return false;
    };
    if baseline_path != target {
        return false;
    }
    matches!(fingerprint_path(target), Ok(fingerprint) if fingerprint == baseline.fingerprint)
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

fn canonical_target_path(requested_path: &str) -> Result<PathBuf, String> {
    let target = normalize_target(requested_path)?;
    let parent = target
        .parent()
        .ok_or_else(|| "Target project tidak memiliki parent directory.".to_string())?;
    let parent = fs::canonicalize(parent)
        .map_err(|error| format!("Tidak dapat membuka direktori target project: {error}"))?;
    let file_name = target
        .file_name()
        .ok_or_else(|| "Nama target project tidak valid.".to_string())?;
    Ok(parent.join(file_name))
}

fn unix_timestamp_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |duration| duration.as_millis())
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
        object_kind: "regular-file".to_string(),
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
    fn conflict_inspection_serializes_camel_case_fields_for_the_frontend() {
        let directory = directory("conflict-serialization");
        let target = directory.join("project.mlflow");
        fs::write(&target, b"original").expect("write original");
        let store = ProjectFileStore::new();
        let inspection = store
            .inspect_target(target.to_str().expect("path"))
            .expect("inspect existing target");

        let value = serde_json::to_value(&inspection).expect("serialize inspection");
        assert_eq!(value["status"], "conflict");
        assert_eq!(value["displayPath"], target.to_string_lossy().as_ref());
        assert!(value["approvalToken"]
            .as_str()
            .is_some_and(|token| !token.is_empty()));
        assert!(value["fingerprint"]["contentHash"].is_string());
        assert!(value["fingerprint"]["fileSize"].is_number());
        let _ = fs::remove_dir_all(directory);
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
    fn publish_new_requires_approval_before_touching_an_existing_target() {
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
            .expect_err("existing target is refused without approval");
        assert_eq!(error, "target-approval-required");
        assert_eq!(fs::read(&target).expect("read original"), b"original");
        assert!(fs::read_dir(&directory)
            .expect("read directory")
            .all(|entry| !entry
                .expect("entry")
                .file_name()
                .to_string_lossy()
                .contains(".staging")));
        let _ = fs::remove_dir_all(directory);
    }

    #[test]
    fn approved_existing_target_is_replaced_atomically_and_verified() {
        let directory = directory("approved-replace");
        let target = directory.join("existing.mlflow");
        fs::write(&target, b"original").expect("write original");
        let store = ProjectFileStore::new();
        let inspection = store
            .inspect_target(target.to_str().expect("path"))
            .expect("inspect existing target");
        let approval_token = match inspection {
            TargetInspectionResult::Conflict { approval_token, .. } => approval_token,
            other => panic!("expected conflict inspection, got {other:?}"),
        };

        let published = store
            .publish_new(
                target.to_str().expect("path"),
                Some(&approval_token),
                |staging| fs::write(staging, b"replacement").map_err(|error| error.to_string()),
                |staging| match fs::read(staging) {
                    Ok(content) if content == b"replacement" => Ok(()),
                    _ => Err("archive-invalid".to_string()),
                },
            )
            .expect("approved replacement");

        assert_eq!(fs::read(&target).expect("read target"), b"replacement");
        let expected_hash = fingerprint_path(&target)
            .expect("fingerprint target")
            .content_hash;
        assert_eq!(
            published
                .fingerprint
                .expect("replacement fingerprint")
                .content_hash,
            expected_hash
        );
        let _ = fs::remove_dir_all(directory);
    }

    #[test]
    fn approval_token_is_single_use() {
        let directory = directory("single-use-approval");
        let target = directory.join("existing.mlflow");
        fs::write(&target, b"original").expect("write original");
        let store = ProjectFileStore::new();
        let approval_token = match store
            .inspect_target(target.to_str().expect("path"))
            .expect("inspect existing target")
        {
            TargetInspectionResult::Conflict { approval_token, .. } => approval_token,
            other => panic!("expected conflict inspection, got {other:?}"),
        };
        store
            .publish_new(
                target.to_str().expect("path"),
                Some(&approval_token),
                |staging| fs::write(staging, b"replacement").map_err(|error| error.to_string()),
                |_| Ok(()),
            )
            .expect("first replacement");

        assert_eq!(
            store
                .publish_new(
                    target.to_str().expect("path"),
                    Some(&approval_token),
                    |staging| fs::write(staging, b"second").map_err(|error| error.to_string()),
                    |_| Ok(()),
                )
                .expect_err("token cannot be reused"),
            "stale-approval-token"
        );
        assert_eq!(fs::read(&target).expect("read target"), b"replacement");
        let _ = fs::remove_dir_all(directory);
    }

    #[test]
    fn approval_is_rejected_for_a_different_target_path() {
        let directory = directory("approval-wrong-target");
        let inspected_target = directory.join("inspected.mlflow");
        let other_target = directory.join("other.mlflow");
        fs::write(&inspected_target, b"original").expect("write inspected");
        fs::write(&other_target, b"other").expect("write other");
        let store = ProjectFileStore::new();
        let approval_token = match store
            .inspect_target(inspected_target.to_str().expect("path"))
            .expect("inspect existing target")
        {
            TargetInspectionResult::Conflict { approval_token, .. } => approval_token,
            other => panic!("expected conflict inspection, got {other:?}"),
        };

        assert_eq!(
            store
                .publish_new(
                    other_target.to_str().expect("path"),
                    Some(&approval_token),
                    |staging| fs::write(staging, b"replacement").map_err(|error| error.to_string()),
                    |_| Ok(()),
                )
                .expect_err("token is bound to its target"),
            "target-changed"
        );
        assert_eq!(fs::read(&other_target).expect("read other"), b"other");
        let _ = fs::remove_dir_all(directory);
    }

    #[test]
    fn approval_is_rejected_when_the_target_changed_after_inspection() {
        let directory = directory("changed-after-inspection");
        let target = directory.join("existing.mlflow");
        fs::write(&target, b"original").expect("write original");
        let store = ProjectFileStore::new();
        let approval_token = match store
            .inspect_target(target.to_str().expect("path"))
            .expect("inspect existing target")
        {
            TargetInspectionResult::Conflict { approval_token, .. } => approval_token,
            other => panic!("expected conflict inspection, got {other:?}"),
        };

        fs::write(&target, b"external-edit").expect("external edit");

        let error = store
            .publish_new(
                target.to_str().expect("path"),
                Some(&approval_token),
                |staging| fs::write(staging, b"replacement").map_err(|error| error.to_string()),
                |_| Ok(()),
            )
            .expect_err("changed target must be refused");
        assert_eq!(error, "target-changed");
        assert_eq!(fs::read(&target).expect("read target"), b"external-edit");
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

    #[test]
    fn prepared_archive_publishes_once_and_records_a_verified_baseline() {
        let directory = directory("prepared-publish");
        let target = directory.join("new.mlflow");
        let store = ProjectFileStore::new();
        let prepared = store
            .prepare_archive(
                "operation-1",
                target.to_str().expect("path"),
                7,
                crate::models::schema_contract(),
                None,
                |staging| fs::write(staging, b"archive").map_err(|error| error.to_string()),
                |_| Ok(()),
            )
            .expect("prepare archive");

        let outcome = store
            .publish_prepared(&PublishProjectArchiveArgs {
                operation_id: "operation-1".to_string(),
                prepared_archive_id: prepared.prepared_archive_id,
                target_path: target.to_string_lossy().to_string(),
                schema: crate::models::schema_contract(),
            })
            .expect("publish archive");

        assert!(matches!(outcome, PublicationOutcomeDto::VerifiedSuccess { .. }));
        assert_eq!(fs::read(&target).expect("read target"), b"archive");
        let _ = fs::remove_dir_all(directory);
    }

    #[test]
    fn prepared_archive_replaces_an_existing_target_when_its_baseline_matches() {
        let directory = directory("prepared-replace");
        let target = directory.join("existing.mlflow");
        fs::write(&target, b"original").expect("write original");
        let store = ProjectFileStore::new();
        let baseline = store
            .inspect_persistence_target(target.to_str().expect("path"), 1)
            .expect("inspect target")
            .baseline
            .expect("existing target baseline");

        let prepared = store
            .prepare_archive(
                "operation-1",
                target.to_str().expect("path"),
                2,
                crate::models::schema_contract(),
                Some(baseline),
                |staging| fs::write(staging, b"replacement").map_err(|error| error.to_string()),
                |_| Ok(()),
            )
            .expect("prepare replacement archive");
        let outcome = store
            .publish_prepared(&PublishProjectArchiveArgs {
                operation_id: "operation-1".to_string(),
                prepared_archive_id: prepared.prepared_archive_id,
                target_path: target.to_string_lossy().to_string(),
                schema: crate::models::schema_contract(),
            })
            .expect("publish replacement archive");

        assert!(matches!(outcome, PublicationOutcomeDto::VerifiedSuccess { .. }));
        assert_eq!(fs::read(&target).expect("read target"), b"replacement");
        let _ = fs::remove_dir_all(directory);
    }

    #[test]
    fn prepared_archive_refuses_a_baseline_that_no_longer_matches() {
        let directory = directory("prepared-stale-baseline");
        let target = directory.join("existing.mlflow");
        fs::write(&target, b"original").expect("write original");
        let store = ProjectFileStore::new();
        let baseline = store
            .inspect_persistence_target(target.to_str().expect("path"), 1)
            .expect("inspect target")
            .baseline
            .expect("existing target baseline");
        fs::write(&target, b"external-edit").expect("external edit");

        assert_eq!(
            store
                .prepare_archive(
                    "operation-1",
                    target.to_str().expect("path"),
                    2,
                    crate::models::schema_contract(),
                    Some(baseline),
                    |staging| fs::write(staging, b"replacement").map_err(|error| error.to_string()),
                    |_| Ok(()),
                )
                .expect_err("stale baseline is refused"),
            "target-changed"
        );
        assert_eq!(fs::read(&target).expect("read target"), b"external-edit");
        let _ = fs::remove_dir_all(directory);
    }

    #[test]
    fn discard_rejects_a_different_operation_without_removing_staging() {
        let directory = directory("prepared-discard");
        let target = directory.join("new.mlflow");
        let store = ProjectFileStore::new();
        let prepared = store
            .prepare_archive(
                "operation-1",
                target.to_str().expect("path"),
                1,
                crate::models::schema_contract(),
                None,
                |staging| fs::write(staging, b"archive").map_err(|error| error.to_string()),
                |_| Ok(()),
            )
            .expect("prepare archive");

        assert_eq!(
            store
                .discard_prepared(&DiscardPreparedArchiveArgs {
                    operation_id: "operation-2".to_string(),
                    prepared_archive_id: prepared.prepared_archive_id.clone(),
                })
                .expect_err("mismatched operation"),
            "prepared-operation-mismatch"
        );
        assert!(Path::new(&prepared.staging_path).is_file());
        store
            .discard_prepared(&DiscardPreparedArchiveArgs {
                operation_id: "operation-1".to_string(),
                prepared_archive_id: prepared.prepared_archive_id,
            })
            .expect("discard matching archive");
        let _ = fs::remove_dir_all(directory);
    }
}
