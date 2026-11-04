// filepath: src-tauri/src/workspace/close_guard.rs

use std::collections::HashMap;

use serde::Serialize;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum CloseGuardKind {
    WindowClose,
    Quit,
    TrayQuit,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CloseGuardRequest {
    pub request_id: String,
    pub window_label: String,
    pub kind: CloseGuardKind,
}

/// Tracks one in-flight close decision per window and one controlled application shutdown.
pub(crate) struct CloseGuardRegistry {
    active: HashMap<String, CloseGuardRequest>,
    shutdown_permitted: bool,
}

impl CloseGuardRegistry {
    pub(crate) fn new() -> Self {
        Self {
            active: HashMap::new(),
            shutdown_permitted: false,
        }
    }

    pub(crate) fn begin(&mut self, window_label: &str, kind: CloseGuardKind) -> CloseGuardRequest {
        if let Some(existing) = self.active.get(window_label) {
            return existing.clone();
        }
        let request = CloseGuardRequest {
            request_id: uuid::Uuid::new_v4().to_string(),
            window_label: window_label.to_string(),
            kind,
        };
        self.active
            .insert(window_label.to_string(), request.clone());
        request
    }

    pub(crate) fn verify(
        &self,
        request_id: &str,
        window_label: &str,
    ) -> Result<CloseGuardKind, String> {
        let request = self
            .active
            .get(window_label)
            .ok_or_else(|| "No active close request for this window.".to_string())?;
        if request.request_id != request_id {
            return Err("Close request does not match the active window request.".to_string());
        }
        Ok(request.kind)
    }

    pub(crate) fn finish(
        &mut self,
        request_id: &str,
        window_label: &str,
    ) -> Result<CloseGuardKind, String> {
        let kind = self.verify(request_id, window_label)?;
        self.active.remove(window_label);
        Ok(kind)
    }

    pub(crate) fn cancel(&mut self, request_id: &str, window_label: &str) -> Result<(), String> {
        self.finish(request_id, window_label).map(|_| ())
    }

    pub(crate) fn permit_shutdown(&mut self) {
        self.shutdown_permitted = true;
    }

    pub(crate) fn consume_shutdown_permission(&mut self) -> bool {
        let permitted = self.shutdown_permitted;
        self.shutdown_permitted = false;
        permitted
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn begin_returns_the_same_request_while_a_window_is_pending() {
        let mut registry = CloseGuardRegistry::new();
        let first = registry.begin("main", CloseGuardKind::WindowClose);
        let duplicate = registry.begin("main", CloseGuardKind::WindowClose);

        assert_eq!(duplicate, first);
    }

    #[test]
    fn finish_rejects_a_request_from_another_window() {
        let mut registry = CloseGuardRegistry::new();
        let request = registry.begin("main", CloseGuardKind::Quit);

        assert!(registry.finish(&request.request_id, "secondary").is_err());
    }

    #[test]
    fn shutdown_permission_is_consumed_once() {
        let mut registry = CloseGuardRegistry::new();
        registry.permit_shutdown();

        assert!(registry.consume_shutdown_permission());
        assert!(!registry.consume_shutdown_permission());
    }
}
