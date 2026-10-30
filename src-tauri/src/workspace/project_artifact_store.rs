// filepath: src-tauri/src/workspace/project_artifact_store.rs
//
// Immutable, disk-backed project artifacts. Import writes only to a private
// transaction; callers publish it for one project owner or discard it. Export
// leases pin a committed generation and expose readers, never artifact bytes.

use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::models::ProjectArtifact;

pub(crate) const MAX_ARTIFACT_BYTES: u64 = 128 * 1024 * 1024;
pub(crate) const MAX_TOTAL_ARTIFACT_BYTES: u64 = 896 * 1024 * 1024;
const STREAM_CHUNK_BYTES: usize = 64 * 1024;
const INDEX_FILE: &str = "index.json";
const INDEX_VERSION: u32 = 1;

#[derive(Debug, Clone, Copy)]
struct ArtifactLimits {
    per_artifact: u64,
    total: u64,
}

impl Default for ArtifactLimits {
    fn default() -> Self {
        Self {
            per_artifact: MAX_ARTIFACT_BYTES,
            total: MAX_TOTAL_ARTIFACT_BYTES,
        }
    }
}

#[derive(Debug)]
struct TransactionState {
    root: PathBuf,
    artifacts: HashMap<String, StoredArtifact>,
    total_bytes: u64,
    pending_promotion: Option<PendingPromotion>,
}

#[derive(Debug, Clone)]
struct PendingPromotion {
    owner_id: String,
    generation: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct StoredArtifact {
    descriptor: ProjectArtifact,
    file_name: String,
}

#[derive(Debug, Clone)]
struct CommittedGeneration {
    root: PathBuf,
    artifacts: HashMap<String, StoredArtifact>,
    lease_count: usize,
    retired: bool,
}

#[derive(Debug, Default)]
struct StoreState {
    transactions: HashMap<String, Arc<Mutex<TransactionState>>>,
    generations: HashMap<u64, CommittedGeneration>,
    owners: HashMap<String, u64>,
}

#[derive(Debug, Serialize, Deserialize)]
struct PersistedStoreIndex {
    version: u32,
    owners: HashMap<String, u64>,
    generations: Vec<PersistedGeneration>,
}

#[derive(Debug, Serialize, Deserialize)]
struct PersistedGeneration {
    generation: u64,
    artifacts: HashMap<String, StoredArtifact>,
    retired: bool,
}

/// Deep module owning artifact staging, immutable committed generations, and
/// reference-counted export leases.
#[derive(Debug)]
pub(crate) struct ProjectArtifactStore {
    root: PathBuf,
    limits: ArtifactLimits,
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
    pub(crate) fn new(root: PathBuf) -> Result<Self, String> {
        Self::with_limits(root, ArtifactLimits::default())
    }

    fn with_limits(root: PathBuf, limits: ArtifactLimits) -> Result<Self, String> {
        fs::create_dir_all(root.join("committed"))
            .map_err(|error| format!("Tidak dapat menyiapkan artifact store: {error}"))?;
        let store = Self {
            root,
            limits,
            state: Mutex::new(StoreState::default()),
        };
        store.recover()?;
        Ok(store)
    }

    pub(crate) fn begin_import(&self) -> Result<ImportArtifactTransaction, String> {
        let id = Uuid::new_v4().to_string();
        let root = self.root.join("staging").join(&id);
        fs::create_dir_all(&root)
            .map_err(|error| format!("Tidak dapat menyiapkan artifact staging: {error}"))?;
        self.lock()?.transactions.insert(
            id.clone(),
            Arc::new(Mutex::new(TransactionState {
                root,
                artifacts: HashMap::new(),
                total_bytes: 0,
                pending_promotion: None,
            })),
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
        if !is_safe_artifact_id(artifact_id)
            || archive_path.trim().is_empty()
            || kind.trim().is_empty()
        {
            return Err("Descriptor artifact tidak valid.".to_string());
        }
        let transaction = self.transaction(&transaction.id)?;
        // The per-transaction lock makes quota accounting atomic for parallel streams.
        let mut transaction = transaction
            .lock()
            .map_err(|_| "Transaksi artifact lock rusak.".to_string())?;
        if transaction.pending_promotion.is_some() {
            return Err("Transaksi artifact sudah dipromosikan.".to_string());
        }
        if transaction.artifacts.contains_key(artifact_id) {
            return Err("Artifact staging memiliki identifier duplikat.".to_string());
        }

        let file_name = format!("artifact-{}.blob", Uuid::new_v4().simple());
        let destination = transaction.root.join(&file_name);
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
                if size > self.limits.per_artifact
                    || transaction.total_bytes.saturating_add(size) > self.limits.total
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
                .map_err(|error| format!("Tidak dapat menulis artifact staging: {error}"))
        })();
        drop(output); // Close before cleanup; Windows will otherwise reject it.
        if let Err(error) = streamed {
            fs::remove_file(&destination)
                .map_err(|cleanup| format!("{error}; cleanup artifact staging gagal: {cleanup}"))?;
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
        transaction.total_bytes = transaction
            .total_bytes
            .checked_add(size)
            .ok_or_else(|| "Ukuran artifact tidak valid.".to_string())?;
        transaction.artifacts.insert(
            artifact_id.to_string(),
            StoredArtifact {
                descriptor: descriptor.clone(),
                file_name,
            },
        );
        Ok(descriptor)
    }

    /// Removes state only after deletion succeeds, so callers can retry cleanup.
    pub(crate) fn rollback(&self, transaction: &ImportArtifactTransaction) -> Result<(), String> {
        let transaction_id = transaction.id.clone();
        let transaction_state = self.transaction(&transaction.id)?;
        let transaction = transaction_state
            .lock()
            .map_err(|_| "Transaksi artifact lock rusak.".to_string())?;
        fs::remove_dir_all(&transaction.root)
            .map_err(|error| format!("Tidak dapat membersihkan artifact staging: {error}"))?;
        drop(transaction);
        self.lock()?.transactions.remove(&transaction_id);
        Ok(())
    }

    /// Publishes a staged transaction for exactly one stable project owner.
    pub(crate) fn promote(
        &self,
        transaction: &ImportArtifactTransaction,
        owner_id: &str,
    ) -> Result<(), String> {
        if owner_id.trim().is_empty() {
            return Err("Owner artifact proyek tidak valid.".to_string());
        }
        let transaction_id = transaction.id.clone();
        let transaction_state = self.transaction(&transaction.id)?;
        let mut transaction = transaction_state
            .lock()
            .map_err(|_| "Transaksi artifact lock rusak.".to_string())?;
        let mut state = self.lock()?;

        let pending = match &transaction.pending_promotion {
            Some(pending) if pending.owner_id == owner_id => pending.clone(),
            Some(_) => return Err("Transaksi artifact dimiliki proyek lain.".to_string()),
            None => {
                let generation = next_generation(&state.generations)?;
                let committed_root = self.committed_root(generation);
                if committed_root.exists() {
                    return Err("Generation artifact sudah ada.".to_string());
                }
                fs::create_dir_all(self.committed_dir()).map_err(|error| {
                    format!("Tidak dapat menyiapkan artifact committed: {error}")
                })?;
                fs::rename(&transaction.root, &committed_root).map_err(|error| {
                    format!("Tidak dapat mempromosikan artifact staged: {error}")
                })?;
                transaction.root = committed_root;
                let pending = PendingPromotion {
                    owner_id: owner_id.to_string(),
                    generation,
                };
                transaction.pending_promotion = Some(pending.clone());
                pending
            }
        };

        let mut generations = state.generations.clone();
        let mut owners = state.owners.clone();
        if let Some(previous) = owners.insert(owner_id.to_string(), pending.generation) {
            if let Some(previous) = generations.get_mut(&previous) {
                previous.retired = true;
            }
        }
        generations.insert(
            pending.generation,
            CommittedGeneration {
                root: transaction.root.clone(),
                artifacts: transaction.artifacts.clone(),
                lease_count: 0,
                retired: false,
            },
        );
        self.persist_index(&owners, &generations)?;
        state.owners = owners;
        state.generations = generations;
        drop(state);
        drop(transaction);
        self.lock()?.transactions.remove(&transaction_id);
        Ok(())
    }

    pub(crate) fn lease_for_project(
        self: &Arc<Self>,
        owner_id: &str,
    ) -> Result<Option<ArtifactSnapshotLease>, String> {
        let mut state = self.lock()?;
        let Some(generation) = state.owners.get(owner_id).copied() else {
            return Ok(None);
        };
        let committed = state
            .generations
            .get_mut(&generation)
            .ok_or_else(|| "Generation artifact proyek tidak tersedia.".to_string())?;
        committed.lease_count = committed.lease_count.saturating_add(1);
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

    fn recover(&self) -> Result<(), String> {
        let staging = self.root.join("staging");
        if staging.exists() {
            fs::remove_dir_all(&staging).map_err(|error| {
                format!("Tidak dapat membersihkan artifact staging lama: {error}")
            })?;
        }
        let index_path = self.index_path();
        if !index_path.exists() {
            return Ok(());
        }
        let index_file = File::open(&index_path)
            .map_err(|error| format!("Tidak dapat membuka index artifact: {error}"))?;
        let index: PersistedStoreIndex = serde_json::from_reader(index_file)
            .map_err(|error| format!("Index artifact tidak valid: {error}"))?;
        if index.version != INDEX_VERSION {
            return Err("Versi index artifact tidak didukung.".to_string());
        }
        let mut generations = HashMap::new();
        for persisted in index.generations {
            let root = self.committed_root(persisted.generation);
            for stored in persisted.artifacts.values() {
                if !is_safe_artifact_id(&stored.descriptor.artifact_id)
                    || !is_safe_file_name(&stored.file_name)
                    || !root.join(&stored.file_name).is_file()
                {
                    return Err("Index artifact tidak konsisten.".to_string());
                }
            }
            generations.insert(
                persisted.generation,
                CommittedGeneration {
                    root,
                    artifacts: persisted.artifacts,
                    lease_count: 0,
                    retired: persisted.retired,
                },
            );
        }
        if index
            .owners
            .values()
            .any(|generation| !generations.contains_key(generation))
        {
            return Err("Index owner artifact tidak konsisten.".to_string());
        }
        let mut state = self.lock()?;
        state.generations = generations;
        state.owners = index.owners;
        Ok(())
    }

    fn transaction(&self, id: &str) -> Result<Arc<Mutex<TransactionState>>, String> {
        self.lock()?
            .transactions
            .get(id)
            .cloned()
            .ok_or_else(|| "Transaksi artifact tidak tersedia.".to_string())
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
    }

    fn persist_index(
        &self,
        owners: &HashMap<String, u64>,
        generations: &HashMap<u64, CommittedGeneration>,
    ) -> Result<(), String> {
        let index = PersistedStoreIndex {
            version: INDEX_VERSION,
            owners: owners.clone(),
            generations: generations
                .iter()
                .map(|(generation, committed)| PersistedGeneration {
                    generation: *generation,
                    artifacts: committed.artifacts.clone(),
                    retired: committed.retired,
                })
                .collect(),
        };
        let temporary = self
            .committed_dir()
            .join(format!(".{INDEX_FILE}.{}.tmp", Uuid::new_v4()));
        let mut file = File::create(&temporary)
            .map_err(|error| format!("Tidak dapat menyimpan index artifact: {error}"))?;
        serde_json::to_writer(&mut file, &index)
            .map_err(|error| format!("Tidak dapat menyandikan index artifact: {error}"))?;
        file.flush()
            .map_err(|error| format!("Tidak dapat menyimpan index artifact: {error}"))?;
        file.sync_all()
            .map_err(|error| format!("Tidak dapat menyimpan index artifact: {error}"))?;
        drop(file); // Close before replacing the index on Windows.
        fs::rename(&temporary, self.index_path())
            .map_err(|error| format!("Tidak dapat menyelesaikan index artifact: {error}"))
    }

    fn committed_dir(&self) -> PathBuf {
        self.root.join("committed")
    }

    fn committed_root(&self, generation: u64) -> PathBuf {
        self.committed_dir().join(generation.to_string())
    }

    fn index_path(&self) -> PathBuf {
        self.committed_dir().join(INDEX_FILE)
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

fn is_safe_artifact_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 128
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
}

fn is_safe_file_name(value: &str) -> bool {
    value.starts_with("artifact-")
        && value.ends_with(".blob")
        && !value.contains(['/', '\\'])
        && !value.contains("..")
}

fn next_generation(generations: &HashMap<u64, CommittedGeneration>) -> Result<u64, String> {
    generations
        .keys()
        .max()
        .copied()
        .unwrap_or(0)
        .checked_add(1)
        .ok_or_else(|| "Generation artifact tidak valid.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;
    use std::thread;

    fn root() -> PathBuf {
        std::env::temp_dir().join(format!("artifact-store-{}", Uuid::new_v4()))
    }

    fn store() -> Arc<ProjectArtifactStore> {
        Arc::new(ProjectArtifactStore::new(root()).expect("create store"))
    }

    fn stage(
        store: &ProjectArtifactStore,
        transaction: &ImportArtifactTransaction,
        id: &str,
        bytes: &[u8],
    ) {
        store
            .stage_reader(
                transaction,
                id,
                &format!("artifacts/{id}.bin"),
                "result",
                &mut Cursor::new(bytes),
            )
            .expect("stage artifact");
    }

    #[test]
    fn staging_is_invisible_until_atomic_promotion_for_its_owner() {
        let store = store();
        let transaction = store.begin_import().expect("begin staging");
        stage(&store, &transaction, "a", b"data");
        assert!(store
            .lease_for_project("project-a")
            .expect("lease")
            .is_none());
        store.promote(&transaction, "project-a").expect("promote");
        assert_eq!(
            store
                .lease_for_project("project-a")
                .expect("lease")
                .expect("active")
                .artifacts()
                .len(),
            1
        );
    }

    #[test]
    fn leases_are_isolated_by_project_owner() {
        let store = store();
        let first = store.begin_import().expect("begin first");
        stage(&store, &first, "a", b"project-a");
        store.promote(&first, "project-a").expect("promote first");
        let second = store.begin_import().expect("begin second");
        stage(&store, &second, "b", b"project-b");
        store.promote(&second, "project-b").expect("promote second");
        let mut bytes = String::new();
        store
            .lease_for_project("project-a")
            .expect("lease")
            .expect("project a")
            .open("a")
            .expect("open a")
            .read_to_string(&mut bytes)
            .expect("read a");
        assert_eq!(bytes, "project-a");
        assert!(store
            .lease_for_project("project-a")
            .expect("lease")
            .expect("project a")
            .open("b")
            .is_err());
    }

    #[test]
    fn committed_owner_index_recovers_after_restart() {
        let root = root();
        let store = Arc::new(ProjectArtifactStore::new(root.clone()).expect("create store"));
        let transaction = store.begin_import().expect("begin import");
        stage(&store, &transaction, "a", b"persisted");
        store.promote(&transaction, "project-a").expect("promote");
        drop(store);
        let recovered = Arc::new(ProjectArtifactStore::new(root).expect("recover store"));
        let mut bytes = String::new();
        recovered
            .lease_for_project("project-a")
            .expect("lease")
            .expect("recovered lease")
            .open("a")
            .expect("open")
            .read_to_string(&mut bytes)
            .expect("read");
        assert_eq!(bytes, "persisted");
    }

    #[test]
    fn rollback_keeps_transaction_retryable_when_cleanup_fails() {
        let store = store();
        let transaction = store.begin_import().expect("begin staging");
        stage(&store, &transaction, "a", b"data");
        let original_root = {
            let state = store.lock().expect("state");
            let transaction = state
                .transactions
                .get(&transaction.id)
                .expect("transaction");
            let mut transaction = transaction.lock().expect("transaction lock");
            let original_root = transaction.root.clone();
            transaction.root = PathBuf::from("\0");
            original_root
        };
        assert!(store.rollback(&transaction).is_err());
        assert!(store.transaction(&transaction.id).is_ok());
        store
            .transaction(&transaction.id)
            .expect("transaction")
            .lock()
            .expect("transaction lock")
            .root = original_root;
        store.rollback(&transaction).expect("retry rollback");
        assert!(store.transaction(&transaction.id).is_err());
    }

    #[test]
    fn failed_promotion_retains_transaction_for_rollback_or_retry() {
        let root = root();
        let store = Arc::new(ProjectArtifactStore::new(root.clone()).expect("create store"));
        let transaction = store.begin_import().expect("begin staging");
        stage(&store, &transaction, "a", b"data");
        fs::create_dir_all(root.join("committed").join("1")).expect("reserve generation");
        assert!(store.promote(&transaction, "project-a").is_err());
        assert!(store.transaction(&transaction.id).is_ok());
        fs::remove_dir(root.join("committed").join("1")).expect("release generation");
        store
            .promote(&transaction, "project-a")
            .expect("retry promotion");
        assert!(store.transaction(&transaction.id).is_err());
    }

    #[test]
    fn staging_rejects_traversal_artifact_identifiers() {
        let store = store();
        let transaction = store.begin_import().expect("begin staging");
        for id in ["../escaped", "..\\escaped"] {
            assert!(store
                .stage_reader(
                    &transaction,
                    id,
                    "artifacts/a.bin",
                    "result",
                    &mut Cursor::new(b"data")
                )
                .is_err());
        }
        store.rollback(&transaction).expect("rollback");
    }

    #[test]
    fn concurrent_staging_cannot_exceed_total_quota() {
        let store = Arc::new(
            ProjectArtifactStore::with_limits(
                root(),
                ArtifactLimits {
                    per_artifact: 8,
                    total: 8,
                },
            )
            .expect("create store"),
        );
        let transaction = store.begin_import().expect("begin staging");
        let first_store = Arc::clone(&store);
        let second_store = Arc::clone(&store);
        let first_transaction = transaction.clone();
        let second_transaction = transaction.clone();
        let (first, second) = thread::scope(|scope| {
            let first = scope.spawn(move || {
                first_store.stage_reader(
                    &first_transaction,
                    "first",
                    "artifacts/first.bin",
                    "result",
                    &mut Cursor::new(b"12345"),
                )
            });
            let second = scope.spawn(move || {
                second_store.stage_reader(
                    &second_transaction,
                    "second",
                    "artifacts/second.bin",
                    "result",
                    &mut Cursor::new(b"67890"),
                )
            });
            (
                first.join().expect("first thread"),
                second.join().expect("second thread"),
            )
        });
        assert!(first.is_ok() ^ second.is_ok());
        store.rollback(&transaction).expect("rollback");
    }

    #[test]
    fn lease_pins_previous_generation_without_copying_bytes() {
        let store = store();
        let first = store.begin_import().expect("begin first");
        stage(&store, &first, "a", b"old");
        store.promote(&first, "project-a").expect("promote first");
        let lease = store
            .lease_for_project("project-a")
            .expect("lease")
            .expect("active");
        let second = store.begin_import().expect("begin second");
        stage(&store, &second, "b", b"new");
        store.promote(&second, "project-a").expect("promote second");
        let mut bytes = String::new();
        lease
            .open("a")
            .expect("open pinned")
            .read_to_string(&mut bytes)
            .expect("read pinned");
        assert_eq!(bytes, "old");
    }
}
