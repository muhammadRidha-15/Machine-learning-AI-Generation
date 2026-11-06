// filepath: src-tauri/src/diagnostics/quota.rs
//! Cross-process coordination and conservative log-directory accounting.
use std::fs::{self, File, OpenOptions, TryLockError};
use std::io;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::{Duration, Instant, SystemTime};

pub(crate) const MAX_FOLDER_BYTES: u64 = 100 * 1024 * 1024;
pub(crate) const MAX_MANAGED_FILES: usize = 200;
const RETENTION: Duration = Duration::from_secs(14 * 24 * 60 * 60);
const LOCK_POLL: Duration = Duration::from_millis(5);

/// Keep the underlying file alive for the entire critical section. Lock files
/// are never unlinked: deleting one could split coordination across inodes.
pub(crate) struct FileLock(File);

impl FileLock {
    pub(crate) fn acquire(path: &Path, create: bool, timeout: Duration) -> io::Result<Self> {
        let file = OpenOptions::new()
            .read(true)
            .write(true)
            .create(create)
            .open(path)?;
        let deadline = Instant::now()
            .checked_add(timeout)
            .unwrap_or_else(Instant::now);
        loop {
            match file.try_lock() {
                Ok(()) => return Ok(Self(file)),
                Err(TryLockError::WouldBlock) if Instant::now() < deadline => {
                    thread::sleep(
                        LOCK_POLL.min(deadline.saturating_duration_since(Instant::now())),
                    );
                }
                Err(TryLockError::WouldBlock) => {
                    return Err(io::Error::new(
                        io::ErrorKind::TimedOut,
                        "diagnostic lock timeout",
                    ))
                }
                Err(TryLockError::Error(error)) => return Err(error),
            }
        }
    }
}

impl Drop for FileLock {
    fn drop(&mut self) {
        let _ = self.0.unlock();
    }
}

#[derive(Debug)]
struct Archive {
    path: PathBuf,
    owner: PathBuf,
    modified: SystemTime,
    bytes: u64,
}

#[derive(Debug, Default)]
struct Inventory {
    bytes: u64,
    managed: usize,
    archives: Vec<Archive>,
}

fn archive_owner(path: &Path, name: &str) -> Option<PathBuf> {
    let stem = name.strip_suffix(".log")?;
    let (writer, timestamp) = stem.rsplit_once('.')?;
    if timestamp.is_empty() || !timestamp.bytes().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let id = writer
        .strip_prefix("mlflow_rust_")
        .or_else(|| writer.strip_prefix("mlflow_python_"))?;
    let uuid = uuid::Uuid::parse_str(id).ok()?;
    if uuid.hyphenated().to_string() != id || uuid.get_version_num() != 4 {
        return None;
    }
    Some(path.with_file_name(format!("{writer}.owner")))
}

fn inventory(dir: &Path) -> io::Result<Inventory> {
    let mut result = Inventory::default();
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let kind = entry.file_type()?;
        // Unknown directories and links cannot safely be measured without
        // following them; fail closed rather than undercount the folder.
        if !kind.is_file() {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "non-file in diagnostic folder",
            ));
        }
        let metadata = entry.metadata()?;
        result.bytes = result
            .bytes
            .checked_add(metadata.len())
            .ok_or_else(|| io::Error::other("diagnostic folder size overflow"))?;
        let name = entry.file_name();
        let Some(name) = name.to_str() else { continue };
        if name.starts_with("mlflow_") || name == "diagnostics.global.lock" {
            result.managed = result.managed.saturating_add(1);
        }
        if let Some(owner) = archive_owner(&entry.path(), name) {
            result.archives.push(Archive {
                path: entry.path(),
                owner,
                modified: metadata.modified()?,
                bytes: metadata.len(),
            });
        }
    }
    result.archives.sort_by_key(|archive| archive.modified);
    Ok(result)
}

/// Caller must hold the global lock throughout this call and the subsequent write.
pub(crate) fn reserve(dir: &Path, incoming_bytes: u64, incoming_files: usize) -> io::Result<()> {
    let mut current = inventory(dir)?;
    let now = SystemTime::now();
    for archive in &current.archives {
        let expired = now
            .duration_since(archive.modified)
            .is_ok_and(|age| age > RETENTION);
        let exceeds = current
            .bytes
            .checked_add(incoming_bytes)
            .is_none_or(|n| n > MAX_FOLDER_BYTES)
            || current
                .managed
                .checked_add(incoming_files)
                .is_none_or(|n| n > MAX_MANAGED_FILES);
        if !expired && !exceeds {
            continue;
        }
        // Missing or locked ownership files are deliberately treated as active.
        let Ok(_ownership) = FileLock::acquire(&archive.owner, false, Duration::ZERO) else {
            continue;
        };
        fs::remove_file(&archive.path)?;
        current.bytes = current.bytes.saturating_sub(archive.bytes);
        current.managed = current.managed.saturating_sub(1);
    }
    if current
        .bytes
        .checked_add(incoming_bytes)
        .is_none_or(|n| n > MAX_FOLDER_BYTES)
        || current
            .managed
            .checked_add(incoming_files)
            .is_none_or(|n| n > MAX_MANAGED_FILES)
    {
        return Err(io::Error::other("diagnostic quota exhausted"));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    fn directory() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("mlflow-quota-{}", Uuid::new_v4()));
        fs::create_dir(&dir).unwrap();
        dir
    }

    #[test]
    fn lock_times_out_and_can_be_reacquired_after_release() {
        let dir = directory();
        let path = dir.join("global.lock");
        let lock = FileLock::acquire(&path, true, Duration::ZERO).unwrap();
        assert!(
            matches!(FileLock::acquire(&path, false, Duration::from_millis(20)), Err(e) if e.kind() == io::ErrorKind::TimedOut)
        );
        drop(lock);
        let next = FileLock::acquire(&path, false, Duration::ZERO).unwrap();
        drop(next);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn child_lock_helper() {
        let Some(path) = std::env::var_os("MLFLOW_TEST_CHILD_LOCK") else {
            return;
        };
        let path = PathBuf::from(path);
        let _lock = FileLock::acquire(&path, false, Duration::ZERO).unwrap();
        fs::write(path.with_extension("ready"), b"ready").unwrap();
        thread::sleep(Duration::from_secs(30));
    }

    #[test]
    fn process_crash_releases_os_lock() {
        use std::process::{Command, Stdio};
        let dir = directory();
        let path = dir.join("global.lock");
        File::create(&path).unwrap();
        let mut child = Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "diagnostics::quota::tests::child_lock_helper",
                "--nocapture",
            ])
            .env("MLFLOW_TEST_CHILD_LOCK", &path)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        let ready = path.with_extension("ready");
        let started = Instant::now();
        while !ready.exists() && started.elapsed() < Duration::from_secs(5) {
            thread::sleep(Duration::from_millis(10));
        }
        if !ready.exists() {
            let _ = child.kill();
            let _ = child.wait();
            panic!("child failed to acquire test lock");
        }
        assert!(
            matches!(FileLock::acquire(&path, false, Duration::from_millis(20)), Err(e) if e.kind() == io::ErrorKind::TimedOut)
        );
        child.kill().unwrap();
        child.wait().unwrap();
        let lock = FileLock::acquire(&path, false, Duration::from_secs(1)).unwrap();
        drop(lock);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn foreign_bytes_prevent_growth_and_are_not_removed() {
        let dir = directory();
        let foreign = dir.join("foreign.dat");
        let file = File::create(&foreign).unwrap();
        file.set_len(MAX_FOLDER_BYTES).unwrap();
        drop(file);
        assert!(reserve(&dir, 1, 0).is_err());
        assert!(foreign.exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn concurrent_reservations_cannot_exceed_folder_budget() {
        let dir = directory();
        let file = File::create(dir.join("foreign.dat")).unwrap();
        file.set_len(MAX_FOLDER_BYTES - 1).unwrap();
        drop(file);
        let barrier = std::sync::Arc::new(std::sync::Barrier::new(2));
        let mut workers = Vec::new();
        for index in 0..2 {
            let dir = dir.clone();
            let barrier = barrier.clone();
            workers.push(thread::spawn(move || {
                barrier.wait();
                let _lock =
                    FileLock::acquire(&dir.join("global.lock"), true, Duration::from_secs(2))
                        .unwrap();
                if reserve(&dir, 1, 0).is_err() {
                    return false;
                }
                fs::write(dir.join(format!("new-{index}.dat")), b"x").unwrap();
                true
            }));
        }
        let successes = workers
            .into_iter()
            .map(|worker| worker.join().unwrap())
            .filter(|success| *success)
            .count();
        assert_eq!(successes, 1);
        assert_eq!(inventory(&dir).unwrap().bytes, MAX_FOLDER_BYTES);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn cleanup_requires_released_ownership_lock() {
        let dir = directory();
        let writer = format!("mlflow_rust_{}", Uuid::new_v4());
        let owner = dir.join(format!("{writer}.owner"));
        let archive = dir.join(format!("{writer}.1.log"));
        fs::write(&archive, b"archive").unwrap();
        let lock = FileLock::acquire(&owner, true, Duration::ZERO).unwrap();
        assert!(reserve(&dir, MAX_FOLDER_BYTES, 0).is_err());
        assert!(archive.exists());
        drop(lock);
        assert!(reserve(&dir, MAX_FOLDER_BYTES, 0).is_ok());
        assert!(!archive.exists());
        fs::remove_dir_all(dir).unwrap();
    }
}
