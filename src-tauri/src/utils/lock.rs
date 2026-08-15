/**
 * Lock Helper Trait
 * Simplify mutex lock operations with better error handling
 */

use std::sync::{Mutex, MutexGuard};

/// Extension trait for Mutex to provide safer lock operations
pub trait LockExt<T> {
    /// Lock the mutex and convert poison errors to String
    fn lock_safe(&self) -> Result<MutexGuard<T>, String>;
}

impl<T> LockExt<T> for Mutex<T> {
    fn lock_safe(&self) -> Result<MutexGuard<T>, String> {
        self.lock()
            .map_err(|e| format!("Mutex lock error: {}", e))
    }
}
