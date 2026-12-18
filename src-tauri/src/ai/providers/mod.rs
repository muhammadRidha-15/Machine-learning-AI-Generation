// filepath: src/ai/providers/mod.rs

pub(crate) mod openai;
pub(crate) mod router;
pub(crate) mod router9_client;

pub(crate) const SUPPORTED_PROVIDERS: [&str; 3] = ["9router", "deepseek", "openai"];

pub(crate) fn is_supported_provider(provider: &str) -> bool {
    SUPPORTED_PROVIDERS.contains(&provider)
}
