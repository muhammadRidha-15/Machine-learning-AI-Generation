// filepath: src-tauri/src/diagnostics/writer.rs
//! Bounded nonblocking ingress for the diagnostic sink.
//!
//! Disk output must not be connected until cross-process quota reservation and
//! active-file ownership are implemented. Dropped records are counted per level.
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::mpsc::{self, Receiver, SyncSender, TryRecvError, TrySendError};
use std::sync::Arc;

use super::models::{DiagnosticRecord, LogLevel};

const MAX_RECORDS: usize = 1024;
const MAX_BYTES: usize = 4 * 1024 * 1024;

#[derive(Default)]
struct Shared {
    bytes: AtomicUsize,
    drops: [AtomicU64; 4],
}

#[derive(Clone)]
pub(crate) struct QueueSender {
    sender: SyncSender<Vec<u8>>,
    shared: Arc<Shared>,
}

pub(crate) struct QueueReceiver {
    receiver: Receiver<Vec<u8>>,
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
            .fetch_update(Ordering::AcqRel, Ordering::Relaxed, |used| {
                used.checked_add(len).filter(|next| *next <= MAX_BYTES)
            })
            .is_err()
        {
            self.drop_record(record.level);
            return false;
        }
        match self.sender.try_send(bytes) {
            Ok(()) => true,
            Err(TrySendError::Full(_)) | Err(TrySendError::Disconnected(_)) => {
                self.shared.bytes.fetch_sub(len, Ordering::AcqRel);
                self.drop_record(record.level);
                false
            }
        }
    }

    fn drop_record(&self, level: LogLevel) {
        let index = match level {
            LogLevel::Debug => 0,
            LogLevel::Info => 1,
            LogLevel::Warn => 2,
            LogLevel::Error => 3,
        };
        let _ =
            self.shared.drops[index].fetch_update(Ordering::Relaxed, Ordering::Relaxed, |count| {
                Some(count.saturating_add(1))
            });
    }

    pub(crate) fn drop_counts(&self) -> [u64; 4] {
        std::array::from_fn(|index| self.shared.drops[index].load(Ordering::Relaxed))
    }
}

impl QueueReceiver {
    pub(crate) fn try_recv(&self) -> Result<Vec<u8>, TryRecvError> {
        let bytes = self.receiver.try_recv()?;
        self.shared.bytes.fetch_sub(bytes.len(), Ordering::AcqRel);
        Ok(bytes)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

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
    fn drop_counter_saturates() {
        let (sender, _) = bounded_queue();
        sender.shared.drops[3].store(u64::MAX, Ordering::Relaxed);
        sender.drop_record(LogLevel::Error);
        assert_eq!(sender.drop_counts()[3], u64::MAX);
    }
}
