// filepath: src-tauri/src/diagnostics/rotation.rs
//! Rotation for a single writer. The caller holds the global quota lock.
use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

pub(crate) const ROTATION_BYTES: u64 = 5 * 1024 * 1024;
pub(crate) const MAX_ARCHIVES: usize = 4;

pub(crate) struct RotatingFile {
    path: PathBuf,
    handle: Option<File>,
    unusable: bool,
}

impl RotatingFile {
    pub(crate) fn new(path: PathBuf) -> Self {
        Self {
            path,
            handle: None,
            unusable: false,
        }
    }

    pub(crate) fn needs_rotation(&self, incoming: usize) -> io::Result<bool> {
        let size = match fs::metadata(&self.path) {
            Ok(metadata) => metadata.len(),
            Err(error) if error.kind() == io::ErrorKind::NotFound => 0,
            Err(error) => return Err(error),
        };
        Ok(size > 0 && size.saturating_add(incoming as u64) > ROTATION_BYTES)
    }

    /// Close the active handle before rename, including on Windows. A failed
    /// rename leaves the original path intact and no new file is opened.
    pub(crate) fn rotate(&mut self) -> io::Result<()> {
        drop(self.handle.take());
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(|_| io::Error::other("system clock before epoch"))?
            .as_nanos();
        let stem = self
            .path
            .file_stem()
            .and_then(|s| s.to_str())
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "invalid log filename"))?;
        let archive = self.path.with_file_name(format!("{stem}.{nanos}.log"));
        // Refuse collisions: rename on Unix can otherwise replace the target.
        if archive.try_exists()? {
            return Err(io::Error::new(
                io::ErrorKind::AlreadyExists,
                "archive already exists",
            ));
        }
        fs::rename(&self.path, archive)?;
        self.prune_archives()
    }

    pub(crate) fn append(&mut self, bytes: &[u8]) -> io::Result<()> {
        if self.unusable {
            return Err(io::Error::other("log file cannot safely accept records"));
        }
        if self.handle.is_none() {
            self.handle = Some(
                OpenOptions::new()
                    .create(true)
                    .append(true)
                    .open(&self.path)?,
            );
        }
        let Some(file) = self.handle.as_mut() else {
            return Err(io::Error::other("log handle unavailable"));
        };
        let original_len = file.metadata()?.len();
        if let Err(error) = file.write_all(bytes) {
            // A partial write must not leave a malformed JSON line. If rollback
            // fails, refuse all further writes to this writer's active file.
            if file.set_len(original_len).is_err() {
                self.unusable = true;
            }
            return Err(error);
        }
        Ok(())
    }

    fn prune_archives(&self) -> io::Result<()> {
        let parent = self
            .path
            .parent()
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "missing log directory"))?;
        let stem = self
            .path
            .file_stem()
            .and_then(|s| s.to_str())
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "invalid log filename"))?;
        let mut archives = Vec::new();
        for entry in fs::read_dir(parent)? {
            let entry = entry?;
            if !entry.file_type()?.is_file() {
                continue;
            }
            let name = entry.file_name();
            let Some(name) = name.to_str() else { continue };
            let Some(timestamp) = name
                .strip_prefix(stem)
                .and_then(|s| s.strip_prefix('.'))
                .and_then(|s| s.strip_suffix(".log"))
            else {
                continue;
            };
            if !timestamp.is_empty() && timestamp.bytes().all(|b| b.is_ascii_digit()) {
                if let Ok(value) = timestamp.parse::<u128>() {
                    archives.push((value, entry.path()));
                }
            }
        }
        archives.sort_unstable_by_key(|entry| entry.0);
        let remove_count = archives.len().saturating_sub(MAX_ARCHIVES);
        for (_, path) in archives.into_iter().take(remove_count) {
            fs::remove_file(path)?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    fn directory() -> PathBuf {
        let path = std::env::temp_dir().join(format!("mlflow-rotation-{}", Uuid::new_v4()));
        fs::create_dir(&path).unwrap();
        path
    }

    #[test]
    fn rotation_closes_handle_and_limits_archives() {
        let dir = directory();
        let path = dir.join("mlflow_rust_instance.log");
        let mut file = RotatingFile::new(path.clone());
        for _ in 0..5 {
            file.append(b"record\n").unwrap();
            file.rotate().unwrap();
        }
        assert_eq!(fs::read_dir(&dir).unwrap().count(), MAX_ARCHIVES);
        file.append(b"new\n").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"new\n");
        drop(file);
        fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn failed_rename_preserves_the_original_file() {
        use std::os::windows::fs::OpenOptionsExt;
        let dir = directory();
        let path = dir.join("mlflow_rust_instance.log");
        let mut file = RotatingFile::new(path.clone());
        file.append(b"record\n").unwrap();
        drop(file.handle.take());
        let blocker = OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(&path)
            .unwrap();
        assert!(file.rotate().is_err());
        drop(blocker);
        assert_eq!(fs::read(&path).unwrap(), b"record\n");
        file.rotate().unwrap();
        drop(file);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn threshold_accounts_for_incoming_bytes() {
        let dir = directory();
        let path = dir.join("test.log");
        let handle = File::create(&path).unwrap();
        handle.set_len(ROTATION_BYTES - 1).unwrap();
        drop(handle);
        let file = RotatingFile::new(path);
        assert!(!file.needs_rotation(1).unwrap());
        assert!(file.needs_rotation(2).unwrap());
        fs::remove_dir_all(dir).unwrap();
    }
}
