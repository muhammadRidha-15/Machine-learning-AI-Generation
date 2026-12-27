// filepath: src/ai/providers/router9_client.rs

use super::router::{ProviderCompletion, ProviderMessage};

use reqwest::Client;
use serde_json::json;
use std::time::Duration;

/// Client untuk 9Router — OpenAI-compatible, self-hosted di localhost:20128
#[derive(Clone)]
pub struct NineRouterClient {
    pub api_key: String,
    pub base_url: String,
    pub model: String,
    client: Client,
}

impl NineRouterClient {
    pub(crate) fn new(api_key: String) -> Self {
        let client = Client::builder()
            .timeout(Duration::from_secs(120))
            .build()
            .expect("Failed to build HTTP client");
        NineRouterClient {
            api_key,
            base_url: "http://localhost:20128/v1".to_string(),
            model: "ag/claude-sonnet-4-6".to_string(),
            client,
        }
    }

    pub(crate) fn with_model(mut self, model: String) -> Self {
        if !model.trim().is_empty() {
            self.model = model;
        }
        self
    }

    pub(crate) async fn fetch_models(&self) -> anyhow::Result<Vec<String>> {
        let url = format!("{}/models", self.base_url);
        let response = self
            .client
            .get(&url)
            .bearer_auth(&self.api_key)
            .send()
            .await?;

        let status = response.status();
        let raw = response.text().await.unwrap_or_default();

        if !status.is_success() {
            return Err(anyhow::anyhow!(
                "Fetch 9Router models failed ({}): {}",
                status,
                raw
            ));
        }

        let body: serde_json::Value = serde_json::from_str(&raw).map_err(|e| {
            anyhow::anyhow!(
                "Models JSON parse error: {} | raw: {}",
                e,
                &raw[..raw.len().min(300)]
            )
        })?;

        let mut model_ids = vec![];
        if let Some(data) = body["data"].as_array() {
            for item in data {
                if let Some(id) = item["id"].as_str() {
                    model_ids.push(id.to_string());
                }
            }
        }

        Ok(model_ids)
    }

    pub(super) async fn complete(
        &self,
        prompt: &str,
        system: &str,
    ) -> anyhow::Result<ProviderCompletion> {
        let messages = [ProviderMessage::new("user", prompt)];
        self.complete_messages(system, &messages).await
    }

    pub(super) async fn complete_messages(
        &self,
        system: &str,
        messages: &[ProviderMessage],
    ) -> anyhow::Result<ProviderCompletion> {
        let mut payload_messages = Vec::with_capacity(messages.len() + 1);

        if !system.is_empty() {
            payload_messages.push(json!({ "role": "system", "content": system }));
        }
        for message in messages {
            payload_messages.push(json!({ "role": message.role, "content": message.content }));
        }

        let url = format!("{}/chat/completions", self.base_url);

        let response = self
            .client
            .post(&url)
            .bearer_auth(&self.api_key)
            .json(&json!({
                "model": self.model,
                "messages": payload_messages,
                "temperature": 0.2,
                "stream": false
            }))
            .send()
            .await
            .map_err(|error| {
                let classification = crate::diagnostics::provider_classifier::transport(&error);
                anyhow::Error::new(classification).context(error.to_string())
            })?;

        let status = response.status();
        let raw = response.text().await.unwrap_or_default();

        if !status.is_success() {
            return Err(
                anyhow::Error::new(crate::diagnostics::provider_classifier::http(
                    status.as_u16(),
                    &raw,
                ))
                .context(format!("9Router error ({}): {}", status, raw)),
            );
        }

        let body: serde_json::Value = serde_json::from_str(&raw).map_err(|e| {
            anyhow::anyhow!(
                "9Router JSON parse error: {} | raw: {}",
                e,
                &raw[..raw.len().min(300)]
            )
        })?;

        let content = body["choices"][0]["message"]["content"]
            .as_str()
            .ok_or(anyhow::anyhow!(
                "No content in 9Router response. raw: {}",
                &raw[..raw.len().min(300)]
            ))?
            .to_string();

        let input = body["usage"]["prompt_tokens"].as_u64();
        let input_chars =
            system.len() + messages.iter().map(|message| message.content.len()).sum::<usize>();
        let prompt_tokens = input.unwrap_or_else(|| (input_chars / 4).max(1) as u64);
        let output = body["usage"]["completion_tokens"].as_u64();
        let completion_tokens = output.unwrap_or_else(|| (content.len() / 4).max(1) as u64);

        Ok(ProviderCompletion {
            content,
            meter_input: prompt_tokens,
            meter_output: completion_tokens,
            reported_input: input,
            reported_output: output,
        })
    }
}

const MODEL_RANKING: &[&str] = &[
    "ag/claude-sonnet-4-6",
    "ag/claude-opus-4-6-thinking",
    "ag/gemini-pro-agent",
    "ag/gemini-3.6-flash-high",
    "ag/gemini-3.6-flash-medium",
    "ag/gemini-3.6-flash-low",
];

pub(crate) fn pick_best_model(available: &[String]) -> String {
    for ranked in MODEL_RANKING {
        if available.iter().any(|m| m == ranked) {
            return ranked.to_string();
        }
    }
    available
        .first()
        .cloned()
        .unwrap_or_else(|| "ag/claude-sonnet-4-6".to_string())
}
