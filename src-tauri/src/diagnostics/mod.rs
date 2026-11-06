// filepath: src-tauri/src/diagnostics/mod.rs

pub(crate) mod models;
pub(crate) mod quota;
pub(crate) mod rotation;
pub(crate) mod sanitizer;
pub(crate) mod ui_event;
pub(crate) mod writer;

pub(crate) mod provider_classifier;

pub(crate) mod runtime;
pub(crate) use runtime::{bootstrap, record_failure, record_frontend_event};
