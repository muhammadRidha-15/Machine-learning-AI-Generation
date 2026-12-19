// filepath: src/models/token.rs

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct TokenUsage {
    pub prompt_tokens: u64,
    pub completion_tokens: u64,
    pub total_tokens: u64,
    pub estimated_cost_usd: f64,
}

impl TokenUsage {
    pub(crate) fn add(&mut self, prompt: u64, completion: u64) {
        self.prompt_tokens += prompt;
        self.completion_tokens += completion;
        self.total_tokens += prompt + completion;
        // Estimation: $3 / 1M prompt ($0.000003), $15 / 1M completion ($0.000015)
        self.estimated_cost_usd += (prompt as f64 * 0.000003) + (completion as f64 * 0.000015);
    }

    pub(crate) fn reset(&mut self) {
        self.prompt_tokens = 0;
        self.completion_tokens = 0;
        self.total_tokens = 0;
        self.estimated_cost_usd = 0.0;
    }
}

/// Provider-reported totals only; `None` means usage was not reported.
#[derive(Debug, Clone, Copy, Default)]
pub(crate) struct ProviderUsage {
    pub input: Option<u64>,
    pub output: Option<u64>,
    pub calls: u32,
}

impl ProviderUsage {
    /// Akumulasi panggilan nyata; token menjadi `None` bila ada panggilan yang tidak melaporkan token.
    pub(crate) fn accumulate(&mut self, other: ProviderUsage) {
        if self.calls == 0 {
            *self = other;
            return;
        }
        if other.calls == 0 {
            return;
        }
        self.calls = self.calls.saturating_add(other.calls);
        self.input = self.input.zip(other.input).map(|(a, b)| a.saturating_add(b));
        self.output = self.output.zip(other.output).map(|(a, b)| a.saturating_add(b));
    }
}
