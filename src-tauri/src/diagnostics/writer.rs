// filepath: src-tauri/src/diagnostics/writer.rs
//! Bounded nonblocking ingress for the diagnostic sink.
//!
//! Background disk output uses a bounded queue and cross-process quota lock.
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::mpsc::{self, Receiver, SyncSender, TryRecvError, TrySendError};
use std::sync::Arc;
use std::thread;
use std::time::Duration;
use uuid::Uuid;

use super::models::{DiagnosticRecord, LogLevel};
use super::quota::{self, FileLock};
use super::rotation::RotatingFile;

const MAX_RECORDS: usize = 1024;
const MAX_BYTES: usize = 4 * 1024 * 1024;

#[derive(Default)]
struct Shared {
    bytes: AtomicUsize,
    drops: [AtomicU64; 4],
    stopping: AtomicBool,
    producers: AtomicUsize,
}

pub(crate) struct QueuedRecord {
    pub(crate) bytes: Vec<u8>,
    pub(crate) level: LogLevel,
}

#[derive(Clone)]
pub(crate) struct QueueSender {
    sender: SyncSender<QueuedRecord>,
    shared: Arc<Shared>,
}

pub(crate) struct QueueReceiver {
    receiver: Receiver<QueuedRecord>,
    shared: Arc<Shared>,
}

pub(crate) fn bounded_queue() -> (QueueSender, QueueReceiver) {
    let (sender, receiver) = mpsc::sync_channel(MAX_RECORDS);
    let shared = Arc::new(Shared::default());
    (
        QueueSender {
            sender,
            shared: shared.clone(),
        },
        QueueReceiver { receiver, shared },
    )
}

impl QueueSender {
    pub(crate) fn try_send(&self, record: &DiagnosticRecord) -> bool {
        self.shared.producers.fetch_add(1, Ordering::SeqCst);
        let _admission = Admission(&self.shared.producers);
        if self.shared.stopping.load(Ordering::SeqCst) {
            self.drop_record(record.level);
            return false;
        }
        let bytes = match record.to_json_line() {
            Ok(bytes) => bytes,
            Err(_) => {
                self.drop_record(record.level);
                return false;
            }
        };
        let len = bytes.len();
        if self
            .shared
            .bytes
            .try_update(Ordering::AcqRel, Ordering::Relaxed, |used| {
                used.checked_add(len).filter(|next| *next <= MAX_BYTES)
            })
            .is_err()
        {
            self.drop_record(record.level);
            return false;
        }
        match self.sender.try_send(QueuedRecord {
            bytes,
            level: record.level,
        }) {
            Ok(()) => true,
            Err(TrySendError::Full(_)) | Err(TrySendError::Disconnected(_)) => {
                self.shared.bytes.fetch_sub(len, Ordering::AcqRel);
                self.drop_record(record.level);
                false
            }
        }
    }

    fn drop_record(&self, level: LogLevel) {
        self.shared.drop_record(level);
    }

    #[cfg(test)]
    pub(crate) fn drop_counts(&self) -> [u64; 4] {
        self.shared.drop_counts()
    }
}

struct Admission<'a>(&'a AtomicUsize);

impl Drop for Admission<'_> {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::SeqCst);
    }
}

impl Shared {
    fn drop_record(&self, level: LogLevel) {
        let index = match level {
            LogLevel::Debug => 0,
            LogLevel::Info => 1,
            LogLevel::Warn => 2,
            LogLevel::Error => 3,
        };
        let _ = self.drops[index].try_update(Ordering::Relaxed, Ordering::Relaxed, |count| {
            Some(count.saturating_add(1))
        });
    }

    #[cfg(test)]
    fn drop_counts(&self) -> [u64; 4] {
        std::array::from_fn(|index| self.drops[index].load(Ordering::Relaxed))
    }
}

impl QueueReceiver {
    pub(crate) fn try_recv(&self) -> Result<QueuedRecord, TryRecvError> {
        let record = self.receiver.try_recv()?;
        self.shared
            .bytes
            .fetch_sub(record.bytes.len(), Ordering::AcqRel);
        Ok(record)
    }

    /// Count a record lost after dequeue, for example because disk I/O failed.
    pub(crate) fn discard(&self, record: &QueuedRecord) {
        self.shared.drop_record(record.level);
    }
}

const LOCK_TIMEOUT: Duration = Duration::from_millis(50);
const IDLE_POLL: Duration = Duration::from_millis(10);
const BATCH_RECORDS: usize = 16;

/// A sink is opt-in until application instrumentation supplies diagnostic events.
pub(crate) struct DiagnosticWriter {
    pub(crate) sender: QueueSender,
    finished: Receiver<()>,
}

impl DiagnosticWriter {
    pub(crate) fn start(instance: Uuid) -> io::Result<Self> {
        Self::start_in(log_directory()?, instance)
    }

    fn start_in(dir: PathBuf, instance: Uuid) -> io::Result<Self> {
        if instance.get_version_num() != 4 {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "instance must be a v4 UUID",
            ));
        }
        let (sender, receiver) = bounded_queue();
        let (done_tx, finished) = mpsc::sync_channel(1);
        thread::Builder::new()
            .name("diagnostic-writer".into())
            .spawn(move || {
                run_worker(&dir, instance, receiver);
                let _ = done_tx.try_send(());
            })?;
        Ok(Self { sender, finished })
    }

    /// Wait at most `timeout` for queued records; the worker may finish later.
    pub(crate) fn shutdown(&self, timeout: Duration) -> bool {
        self.sender.shared.stopping.store(true, Ordering::SeqCst);
        self.finished.recv_timeout(timeout).is_ok()
    }
}

pub(crate) fn log_directory() -> io::Result<PathBuf> {
    let home = if cfg!(windows) {
        std::env::var_os("USERPROFILE")
    } else {
        std::env::var_os("HOME")
    }
    .filter(|value| !value.is_empty())
    .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "home directory unavailable"))?;
    Ok(PathBuf::from(home).join(".mlflow").join("logs"))
}

fn run_worker(dir: &Path, instance: Uuid, receiver: QueueReceiver) {
    let name = format!("mlflow_rust_{instance}");
    let mut owner: Option<FileLock> = None;
    let mut output = RotatingFile::new(dir.join(format!("{name}.log")));
    loop {
        let first = match receiver.try_recv() {
            Ok(record) => record,
            Err(TryRecvError::Disconnected) => break,
            Err(TryRecvError::Empty)
                if receiver.shared.stopping.load(Ordering::SeqCst)
                    && receiver.shared.producers.load(Ordering::SeqCst) == 0 =>
            {
                break
            }
            Err(TryRecvError::Empty) => {
                thread::sleep(IDLE_POLL);
                continue;
            }
        };
        let mut batch = vec![first];
        while batch.len() < BATCH_RECORDS {
            match receiver.try_recv() {
                Ok(record) => batch.push(record),
                Err(_) => break,
            }
        }
        let result = fs::create_dir_all(dir).and_then(|_| {
            let _global =
                FileLock::acquire(&dir.join("diagnostics.global.lock"), true, LOCK_TIMEOUT)?;
            if owner.is_none() {
                quota::reserve(dir, 0, 1)?;
                owner = Some(FileLock::acquire(
                    &dir.join(format!("{name}.owner")),
                    true,
                    Duration::ZERO,
                )?);
            }
            Ok(_global)
        });
        match result {
            Ok(_global) => {
                for record in &batch {
                    let write = (|| -> io::Result<()> {
                        let rotate = output.needs_rotation(record.bytes.len())?;
                        let active_exists = dir.join(format!("{name}.log")).try_exists()?;
                        let new_files = usize::from(rotate || !active_exists);
                        quota::reserve(dir, record.bytes.len() as u64, new_files)?;
                        if rotate {
                            output.rotate()?;
                        }
                        output.append(&record.bytes)
                    })();
                    if write.is_err() {
                        receiver.discard(record);
                    }
                }
            }
            Err(_) => {
                for record in &batch {
                    receiver.discard(record);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn worker_flushes_valid_records_to_its_own_file() {
        let dir = std::env::temp_dir().join(format!("mlflow-writer-{}", Uuid::new_v4()));
        let instance = Uuid::new_v4();
        let writer = DiagnosticWriter::start_in(dir.clone(), instance).unwrap();
        let record: DiagnosticRecord = serde_json::from_str(
            include_str!("../../../fixtures/diagnostics/valid_records.jsonl")
                .lines()
                .next()
                .unwrap(),
        )
        .unwrap();
        assert!(writer.sender.try_send(&record));
        assert!(writer.shutdown(Duration::from_secs(5)));
        let bytes = fs::read(dir.join(format!("mlflow_rust_{instance}.log"))).unwrap();
        assert_eq!(bytes, record.to_json_line().unwrap());
        assert_eq!(writer.sender.drop_counts(), [0, 0, 0, 0]);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn worker_drops_on_lock_timeout_then_recovers() {
        let dir = std::env::temp_dir().join(format!("mlflow-contention-{}", Uuid::new_v4()));
        fs::create_dir(&dir).unwrap();
        let held =
            FileLock::acquire(&dir.join("diagnostics.global.lock"), true, Duration::ZERO).unwrap();
        let instance = Uuid::new_v4();
        let writer = DiagnosticWriter::start_in(dir.clone(), instance).unwrap();
        let record: DiagnosticRecord = serde_json::from_str(
            include_str!("../../../fixtures/diagnostics/valid_records.jsonl")
                .lines()
                .next()
                .unwrap(),
        )
        .unwrap();
        assert!(writer.sender.try_send(&record));
        let start = std::time::Instant::now();
        while writer.sender.drop_counts()[3] == 0 && start.elapsed() < Duration::from_secs(5) {
            thread::sleep(Duration::from_millis(10));
        }
        assert_eq!(writer.sender.drop_counts()[3], 1);
        drop(held);
        assert!(writer.sender.try_send(&record));
        assert!(writer.shutdown(Duration::from_secs(5)));
        let bytes = fs::read(dir.join(format!("mlflow_rust_{instance}.log"))).unwrap();
        assert_eq!(bytes, record.to_json_line().unwrap());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn full_queue_drops_and_recovers_after_drain() {
        let record: DiagnosticRecord = serde_json::from_str(
            include_str!("../../../fixtures/diagnostics/valid_records.jsonl")
                .lines()
                .next()
                .unwrap(),
        )
        .unwrap();
        let (sender, receiver) = bounded_queue();
        for _ in 0..MAX_RECORDS {
            assert!(sender.try_send(&record));
        }
        assert!(!sender.try_send(&record));
        assert_eq!(sender.drop_counts(), [0, 0, 0, 1]);
        assert!(receiver.try_recv().is_ok());
        assert!(sender.try_send(&record));
    }

    #[test]
    fn discarded_dequeued_record_is_counted_by_its_original_level() {
        let mut record: DiagnosticRecord = serde_json::from_str(
            include_str!("../../../fixtures/diagnostics/valid_records.jsonl")
                .lines()
                .next()
                .unwrap(),
        )
        .unwrap();
        let (sender, receiver) = bounded_queue();
        record.level = LogLevel::Warn;
        assert!(sender.try_send(&record));
        let queued = receiver.try_recv().unwrap();
        receiver.discard(&queued);
        assert_eq!(sender.drop_counts(), [0, 0, 1, 0]);
        assert!(sender.try_send(&record));
    }

    #[test]
    fn drop_counter_saturates() {
        let (sender, _) = bounded_queue();
        sender.shared.drops[3].store(u64::MAX, Ordering::Relaxed);
        sender.drop_record(LogLevel::Error);
        assert_eq!(sender.drop_counts()[3], u64::MAX);
    }
}
