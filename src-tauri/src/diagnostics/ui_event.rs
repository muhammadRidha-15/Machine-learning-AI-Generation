// filepath: src-tauri/src/diagnostics/ui_event.rs
//! Best-effort delivery of diagnostic metadata to the frontend.
use std::sync::{mpsc, OnceLock};
use tauri::{AppHandle, Emitter};

use super::models::DiagnosticsUiEvent;

pub(crate) fn emit_diagnostics_ui(app: &AppHandle, event: &DiagnosticsUiEvent) {
    static SENDER: OnceLock<Option<mpsc::SyncSender<(AppHandle, DiagnosticsUiEvent)>>> =
        OnceLock::new();
    let sender = SENDER.get_or_init(|| {
        let (sender, receiver) = mpsc::sync_channel::<(AppHandle, DiagnosticsUiEvent)>(256);
        std::thread::Builder::new()
            .name("diagnostic-ui".into())
            .spawn(move || {
                while let Ok((app, event)) = receiver.recv() {
                    let _ = app.emit("diagnostics:ui", event);
                }
            })
            .ok()
            .map(|_| sender)
    });
    if let Some(sender) = sender {
        let _ = sender.try_send((app.clone(), event.clone()));
    }
}
