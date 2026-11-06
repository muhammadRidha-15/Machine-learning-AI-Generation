# Diagnostic writer lock protocol (draft)

This describes the Rust foundation; Python interoperability has not yet been
verified. Do not enable a Python disk writer against this folder until the
cross-process tests cover its lock implementation.

- Directory: the current user's `.mlflow/logs`.
- Global lock: `diagnostics.global.lock`. Writers take an exclusive OS file
  lock, retry for at most 50 ms on the background thread, and keep it while
  accounting, cleaning, rotating and writing at most 16 records.
- Ownership: `mlflow_<rust|python>_<uuid-v4>.owner`; one exclusive OS lock is
  held for the entire lifetime of that writer, including rotation. Ownership is
  first acquired while the global lock is held. A missing or unavailable owner
  is treated as protected. Lock files must not be unlinked or replaced.
- Active files are named `mlflow_<component>_<uuid-v4>.log`; archives append a
  decimal Unix-epoch nanosecond timestamp before `.log`.
- Rust `std::fs::File::try_lock` uses `flock` on Unix and `LockFileEx` on
  Windows. Windows locks the range starting at offset zero with both length
  words set to `0xffffffff`, using exclusive and fail-immediately flags. Python
  must use interoperable locks on the same files, never a sentinel-file test.
- The directory budget includes foreign files; links and subdirectories cause
  reservation to fail closed. Only recognized archives with an existing,
  available ownership lock are eligible for removal. Active files and owner
  files are currently not reclaimed, including those left after a crash.
- Loss counts remain in memory. The v1 record schema has no fields carrying
  those counts, so a `dropped_records` recovery summary is not yet emitted.
