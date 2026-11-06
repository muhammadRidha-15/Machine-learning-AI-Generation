// filepath: src-tauri/src/diagnostics/provider_classifier.rs
//! Provider error classification without retaining response bodies or credentials.
use super::models::{CauseCategory, ErrorCode};
use std::fmt;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct ProviderClassification {
    pub(crate) code: ErrorCode,
    pub(crate) cause: CauseCategory,
}

impl fmt::Display for ProviderClassification {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "provider request failed")
    }
}
impl std::error::Error for ProviderClassification {}

pub(crate) fn http(status: u16, body: &str) -> ProviderClassification {
    // Only explicit, structured provider codes count as evidence of exhausted quota.
    let quota = serde_json::from_str::<serde_json::Value>(body)
        .ok()
        .and_then(|json| {
            json.pointer("/error/code")
                .and_then(|v| v.as_str())
                .map(str::to_owned)
        })
        .is_some_and(|code| {
            matches!(
                code.as_str(),
                "insufficient_quota" | "quota_exhausted" | "billing_hard_limit_reached"
            )
        });
    let (code, cause) = match status {
        401 => (ErrorCode::Authentication, CauseCategory::Authentication),
        403 => (ErrorCode::Forbidden, CauseCategory::Authentication),
        429 if quota => (ErrorCode::QuotaExceeded, CauseCategory::Quota),
        429 => (ErrorCode::RateLimited, CauseCategory::Provider),
        500..=599 => (ErrorCode::ProviderServerError, CauseCategory::Provider),
        _ => (ErrorCode::ProviderHttpError, CauseCategory::Provider),
    };
    ProviderClassification { code, cause }
}

pub(crate) fn transport(error: &reqwest::Error) -> ProviderClassification {
    if error.is_timeout() {
        ProviderClassification {
            code: ErrorCode::Timeout,
            cause: CauseCategory::Timeout,
        }
    } else if error.is_connect() {
        ProviderClassification {
            code: ErrorCode::Unknown,
            cause: CauseCategory::Network,
        }
    } else {
        ProviderClassification {
            code: ErrorCode::Unknown,
            cause: CauseCategory::Unknown,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ambiguous_rate_limit_is_not_quota() {
        assert_eq!(http(429, "quota exceeded").code, ErrorCode::RateLimited);
        assert_eq!(
            http(429, r#"{"error":{"code":"insufficient_quota"}}"#).code,
            ErrorCode::QuotaExceeded
        );
    }

    #[test]
    fn classifies_auth_permission_and_server() {
        assert_eq!(http(401, "").code, ErrorCode::Authentication);
        assert_eq!(http(403, "").code, ErrorCode::Forbidden);
        assert_eq!(http(503, "").code, ErrorCode::ProviderServerError);
    }
}
