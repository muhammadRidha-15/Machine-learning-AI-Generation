// filepath: src-tauri/src/workspace/project_artifact_store.rs
//
// Immutable, disk-backed project artifacts. Import writes only to a private
// transaction; callers can publish it atomically or discard it. Export leases
// pin a committed generation and expose readers, never artifact bytes.

use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::models::ProjectArtifact;

pub(crate) const MAX_ARTIFACT_BYTES: u64 = 128 * 1024 * 1024;
pub(crate) const MAX_TOTAL_ARTIFACT_BYTES: u64 = 896 * 1024 * 1024;
const STREAM_CHUNK_BYTES: usize = 64 * 1024;

#[derive(Debug)]
struct TransactionState {
    root: PathBuf,
    artifacts: HashMap<String, StoredArtifact>,
    total_bytes: u64,
}

#[derive(Debug, Clone)]
struct StoredArtifact {
    descriptor: ProjectArtifact,
    file_name: String,
}

#[derive(Debug)]
struct CommittedGeneration {
    root: PathBuf,
    artifacts: HashMap<String, StoredArtifact>,
    lease_count: usize,
    retired: bool,
}

#[derive(Debug, Default)]
struct StoreState {
    transactions: HashMap<String, TransactionState>,
    generations: HashMap<u64, CommittedGeneration>,
    active_generation: Option<u64>,
}

/// Deep module owning artifact staging, immutable committed generations, and
/// reference-counted export leases.
#[derive(Debug)]
pub(crate) struct ProjectArtifactStore {
    root: PathBuf,
    state: Mutex<StoreState>,
}

#[derive(Debug, Clone)]
pub(crate) struct ImportArtifactTransaction {
    id: String,
}

/// A lease is intentionally not serializable: its references stay backend-only.
pub(crate) struct ArtifactSnapshotLease {
    store: Arc<ProjectArtifactStore>,
    generation: u64,
    artifacts: Vec<ProjectArtifact>,
}

impl ProjectArtifactStore {
    pub(crate) fn new(root: PathBuf) -> Self {
        Self {
            root,
            state: Mutex::new(StoreState::default()),
        }
    }

    pub(crate) fn begin_import(&self) -> Result<ImportArtifactTransaction, String> {
        let id = Uuid::new_v4().to_string();
        let root = self.root.join("staging").join(&id);
        fs::create_dir_all(&root)
            .map_err(|error| format!("Tidak dapat menyiapkan artifact staging: {error}"))?;
        let mut state = self.lock()?;
        state.transactions.insert(
            id.clone(),
            TransactionState {
                root,
                artifacts: HashMap::new(),
                total_bytes: 0,
            },
        );
        Ok(ImportArtifactTransaction { id })
    }

    pub(crate) fn stage_reader<R: Read>(
        &self,
        transaction: &ImportArtifactTransaction,
        artifact_id: &str,
        archive_path: &str,
        kind: &str,
        reader: &mut R,
    ) -> Result<ProjectArtifact, String> {
        if artifact_id.trim().is_empty() || archive_path.trim().is_empty() || kind.trim().is_empty()
        {
            return Err("Descriptor artifact tidak valid.".to_string());
        }
        let (destination, existing_total) = {
            let state = self.lock()?;
            let transaction = state
                .transactions
                .get(&transaction.id)
                .ok_or_else(|| "Transaksi artifact tidak tersedia.".to_string())?;
            if transaction.artifacts.contains_key(artifact_id) {
                return Err("Artifact staging memiliki identifier duplikat.".to_string());
            }
            (
                transaction.root.join(format!("{artifact_id}.blob")),
                transaction.total_bytes,
            )
        };
        let mut output = File::create(&destination)
            .map_err(|error| format!("Tidak dapat membuat artifact staging: {error}"))?;
        let mut buffer = [0_u8; STREAM_CHUNK_BYTES];
        let mut size = 0_u64;
        let mut hasher = Sha256::new();
        let streamed = (|| -> Result<(), String> {
            loop {
                let read = reader
                    .read(&mut buffer)
                    .map_err(|error| format!("Tidak dapat membaca artifact: {error}"))?;
                if read == 0 {
                    break;
                }
                size = size
                    .checked_add(read as u64)
                    .ok_or_else(|| "Ukuran artifact tidak valid.".to_string())?;
                if size > MAX_ARTIFACT_BYTES
                    || existing_total.saturating_add(size) > MAX_TOTAL_ARTIFACT_BYTES
                {
                    return Err("Quota artifact proyek terlampaui.".to_string());
                }
                hasher.update(&buffer[..read]);
                output
                    .write_all(&buffer[..read])
                    .map_err(|error| format!("Tidak dapat menulis artifact staging: {error}"))?;
            }
            output
                .flush()
                .map_err(|error| format!("Tidak dapat menutup artifact staging: {error}"))
        })();
        drop(output); // Windows requires this handle closed before rollback/promotion.
        if let Err(error) = streamed {
            let _ = fs::remove_file(&destination);
            return Err(error);
        }
        let descriptor = ProjectArtifact {
            artifact_id: artifact_id.to_string(),
            kind: kind.to_string(),
            path: archive_path.to_string(),
            sha256: format!("{:x}", hasher.finalize()),
            byte_size: size,
            regenerable: false,
        };
        let mut state = self.lock()?;
        let transaction = state
            .transactions
            .get_mut(&transaction.id)
            .ok_or_else(|| "Transaksi artifact tidak tersedia.".to_string())?;
        transaction.total_bytes = transaction
            .total_bytes
            .checked_add(size)
            .ok_or_else(|| "Ukuran artifact tidak valid.".to_string())?;
        transaction.artifacts.insert(
            artifact_id.to_string(),
            StoredArtifact {
                descriptor: descriptor.clone(),
                file_name: format!("{artifact_id}.blob"),
            },
        );
        Ok(descriptor)
    }

    pub(crate) fn rollback(&self, transaction: ImportArtifactTransaction) -> Result<(), String> {
        let staged = self.lock()?.transactions.remove(&transaction.id);
        if let Some(staged) = staged {
            fs::remove_dir_all(staged.root)
                .map_err(|error| format!("Tidak dapat membersihkan artifact staging: {error}"))?;
        }
        Ok(())
    }

    pub(crate) fn promote(
        &self,
        transaction: ImportArtifactTransaction,
        generation: u64,
    ) -> Result<(), String> {
        let staged = {
            let mut state = self.lock()?;
            state
                .transactions
                .remove(&transaction.id)
                .ok_or_else(|| "Transaksi artifact tidak tersedia.".to_string())?
        };
        let committed_root = self.root.join("committed").join(generation.to_string());
        if committed_root.exists() {
            return Err("Generation artifact sudah ada.".to_string());
        }
        if let Some(parent) = committed_root.parent() {
            fs::create_dir_all(parent)
                .map_err(|error| format!("Tidak dapat menyiapkan artifact committed: {error}"))?;
        }
        fs::rename(&staged.root, &committed_root)
            .map_err(|error| format!("Tidak dapat mempromosikan artifact staged: {error}"))?;
        let mut state = self.lock()?;
        if let Some(previous) = state.active_generation {
            if let Some(previous) = state.generations.get_mut(&previous) {
                previous.retired = true;
            }
        }
        state.generations.insert(
            generation,
            CommittedGeneration {
                root: committed_root,
                artifacts: staged.artifacts,
                lease_count: 0,
                retired: false,
            },
        );
        state.active_generation = Some(generation);
        self.collect_retired_locked(&mut state)
    }

    pub(crate) fn next_generation(&self) -> Result<u64, String> {
        let state = self.lock()?;
        state
            .generations
            .keys()
            .max()
            .copied()
            .unwrap_or(0)
            .checked_add(1)
            .ok_or_else(|| "Generation artifact tidak valid.".to_string())
    }

    pub(crate) fn lease_active(self: &Arc<Self>) -> Result<Option<ArtifactSnapshotLease>, String> {
        let mut state = self.lock()?;
        let Some(generation) = state.active_generation else {
            return Ok(None);
        };
        let committed = state
            .generations
            .get_mut(&generation)
            .ok_or_else(|| "Generation artifact aktif tidak tersedia.".to_string())?;
        committed.lease_count += 1;
        Ok(Some(ArtifactSnapshotLease {
            store: Arc::clone(self),
            generation,
            artifacts: committed
                .artifacts
                .values()
                .map(|item| item.descriptor.clone())
                .collect(),
        }))
    }

    fn open(&self, generation: u64, artifact_id: &str) -> Result<File, String> {
        let state = self.lock()?;
        let committed = state
            .generations
            .get(&generation)
            .ok_or_else(|| "Generation artifact tidak tersedia.".to_string())?;
        let artifact = committed
            .artifacts
            .get(artifact_id)
            .ok_or_else(|| "Artifact tidak tersedia pada lease.".to_string())?;
        File::open(committed.root.join(&artifact.file_name))
            .map_err(|error| format!("Tidak dapat membuka artifact lease: {error}"))
    }

    fn release(&self, generation: u64) {
        let Ok(mut state) = self.lock() else {
            return;
        };
        if let Some(committed) = state.generations.get_mut(&generation) {
            committed.lease_count = committed.lease_count.saturating_sub(1);
        }
        let _ = self.collect_retired_locked(&mut state);
    }

    fn collect_retired_locked(&self, state: &mut StoreState) -> Result<(), String> {
        let removable: Vec<u64> = state
            .generations
            .iter()
            .filter_map(|(generation, committed)| {
                (committed.retired && committed.lease_count == 0).then_some(*generation)
            })
            .collect();
        for generation in removable {
            if let Some(committed) = state.generations.remove(&generation) {
                fs::remove_dir_all(committed.root).map_err(|error| {
                    format!("Tidak dapat membersihkan artifact retired: {error}")
                })?;
            }
        }
        Ok(())
    }

    fn lock(&self) -> Result<std::sync::MutexGuard<'_, StoreState>, String> {
        self.state
            .lock()
            .map_err(|_| "Artifact store lock rusak.".to_string())
    }
}

impl ArtifactSnapshotLease {
    pub(crate) fn artifacts(&self) -> &[ProjectArtifact] {
        &self.artifacts
    }
    pub(crate) fn open(&self, artifact_id: &str) -> Result<File, String> {
        self.store.open(self.generation, artifact_id)
    }
}

impl Drop for ArtifactSnapshotLease {
    fn drop(&mut self) {
        self.store.release(self.generation);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn store() -> Arc<ProjectArtifactStore> {
        let root = std::env::temp_dir().join(format!("artifact-store-{}", Uuid::new_v4()));
        Arc::new(ProjectArtifactStore::new(root))
    }

    #[test]
    fn staging_is_invisible_until_atomic_promotion() {
        let store = store();
        let transaction = store.begin_import().expect("begin staging");
        store
            .stage_reader(
                &transaction,
                "a",
                "artifacts/a.bin",
                "result",
                &mut Cursor::new(b"data"),
            )
            .expect("stage");
        assert!(store.lease_active().expect("lease").is_none());
        store.promote(transaction, 1).expect("promote");
        assert_eq!(
            store
                .lease_active()
                .expect("lease")
                .expect("active")
                .artifacts()
                .len(),
            1
        );
    }

    #[test]
    fn rollback_removes_staged_artifacts_after_failure() {
        let store = store();
        let transaction = store.begin_import().expect("begin staging");
        store
            .stage_reader(
                &transaction,
                "a",
                "artifacts/a.bin",
                "result",
                &mut Cursor::new(b"data"),
            )
            .expect("stage");
        store.rollback(transaction).expect("rollback");
        assert!(store.lease_active().expect("lease").is_none());
    }

    #[test]
    fn staging_rejects_single_artifact_over_quota() {
        let store = store();
        let transaction = store.begin_import().expect("begin staging");
        let reader = io::repeat(0).take(MAX_ARTIFACT_BYTES + 1);
        assert!(store
            .stage_reader(
                &transaction,
                "a",
                "artifacts/a.bin",
                "result",
                &mut reader.take(MAX_ARTIFACT_BYTES + 1)
            )
            .is_err());
        store.rollback(transaction).expect("rollback");
    }

    #[test]
    fn lease_pins_previous_generation_without_copying_bytes() {
        let store = store();
        let first = store.begin_import().expect("begin first");
        store
            .stage_reader(
                &first,
                "a",
                "artifacts/a.bin",
                "result",
                &mut Cursor::new(b"old"),
            )
            .expect("stage first");
        store.promote(first, 1).expect("promote first");
        let lease = store.lease_active().expect("lease").expect("active");
        let second = store.begin_import().expect("begin second");
        store
            .stage_reader(
                &second,
                "b",
                "artifacts/b.bin",
                "result",
                &mut Cursor::new(b"new"),
            )
            .expect("stage second");
        store.promote(second, 2).expect("promote second");
        let mut bytes = String::new();
        lease
            .open("a")
            .expect("open pinned")
            .read_to_string(&mut bytes)
            .expect("read pinned");
        assert_eq!(bytes, "old");
        drop(lease);
    }
}
