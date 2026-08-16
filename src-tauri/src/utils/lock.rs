//! Lock Helper Trait
//! Simplify mutex lock operations with better error handling

use std::sync::{Mutex, MutexGuard};

/// Extension trait for Mutex to provide safer lock operations with better error handling.
/// 
/// This trait simplifies the common pattern of `.lock().map_err(|e| e.to_string())?`
/// and provides consistent error messages across the codebase.
pub trait LockExt<T> {
    /// Lock the mutex and convert poison errors to String.
    /// 
    /// # Returns
    /// 
    /// * `Ok(MutexGuard)` - Successfully acquired lock
    /// * `Err(String)` - Lock was poisoned (another thread panicked while holding the lock)
    /// 
    /// # Examples
    /// 
    /// ```ignore
    /// use crate::utils::lock::LockExt;
    /// 
    /// let data = state.dataset_profile.lock_safe()?;
    /// ```
    fn lock_safe(&self) -> Result<MutexGuard<'_, T>, String>;
}

impl<T> LockExt<T> for Mutex<T> {
    fn lock_safe(&self) -> Result<MutexGuard<'_, T>, String> {
        self.lock()
            .map_err(|e| format!("Mutex lock error: {}", e))
    }
}
