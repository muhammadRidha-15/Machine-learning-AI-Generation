// filepath: src-tauri/src/diagnostics/sanitizer.rs
//!
//! Safe, allowlisted metadata for diagnostic records. Raw provider errors and
//! source paths must never be forwarded to the log sink.

/// A stable classification independent of provider-specific error messages.
#[allow(dead_code)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ProviderErrorCode {
    Authentication,
    Forbidden,
    RateLimited,
    ServerError,
    OtherHttp,
    Unknown,
}

#[allow(dead_code)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct ProviderError {
    pub code: ProviderErrorCode,
    pub http_status: Option<u16>,
}

/// Classify using only a valid numeric HTTP status, never provider text.
#[allow(dead_code)]
pub(crate) fn normalize_provider_error(status: Option<u16>) -> ProviderError {
    let http_status = status.filter(|value| (100..=599).contains(value));
    let code = match http_status {
        Some(401) => ProviderErrorCode::Authentication,
        Some(403) => ProviderErrorCode::Forbidden,
        Some(429) => ProviderErrorCode::RateLimited,
        Some(500..=599) => ProviderErrorCode::ServerError,
        Some(_) => ProviderErrorCode::OtherHttp,
        None => ProviderErrorCode::Unknown,
    };
    ProviderError { code, http_status }
}

/// Only symbols explicitly listed here are eligible for source locations.
/// Unknown input is discarded, including paths and raw stack traces.
#[allow(dead_code)]
pub(crate) fn source_location(symbol: &str) -> Option<&'static str> {
    match symbol {
        "commands::pipeline::execution::cmd_run_step" => {
            Some("commands::pipeline::execution::cmd_run_step")
        }
        "ai::providers::router::ProviderRouter::route" => {
            Some("ai::providers::router::ProviderRouter::route")
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_http_status_without_provider_messages() {
        assert_eq!(
            normalize_provider_error(Some(401)).code,
            ProviderErrorCode::Authentication
        );
        assert_eq!(
            normalize_provider_error(Some(403)).code,
            ProviderErrorCode::Forbidden
        );
        assert_eq!(
            normalize_provider_error(Some(429)).code,
            ProviderErrorCode::RateLimited
        );
        assert_eq!(
            normalize_provider_error(Some(503)).code,
            ProviderErrorCode::ServerError
        );
        assert_eq!(
            normalize_provider_error(Some(400)).code,
            ProviderErrorCode::OtherHttp
        );
        assert_eq!(
            normalize_provider_error(Some(999)),
            ProviderError {
                code: ProviderErrorCode::Unknown,
                http_status: None
            }
        );
        assert_eq!(
            normalize_provider_error(None).code,
            ProviderErrorCode::Unknown
        );
    }

    #[test]
    fn rejects_untrusted_source_locations() {
        assert!(source_location("commands::pipeline::execution::cmd_run_step").is_some());
        for input in [
            "C:\\Users\\alice\\secret.py:42",
            "/home/alice/project/main.py:42",
            "commands::pipeline::execution::cmd_run_step\nBearer secret",
            "unknown::symbol",
        ] {
            assert_eq!(source_location(input), None);
        }
    }
}
