// filepath: src/ai/providers/openai.rs

use super::router::ProviderCompletion;

use reqwest::Client;
use serde_json::json;
use std::time::Duration;

#[derive(Clone)]
pub struct OpenAIClient {
    pub api_key: String,
    pub model: String,
    client: Client,
}

impl OpenAIClient {
    pub(crate) fn new(api_key: String) -> Self {
        let client = Client::builder()
            .timeout(Duration::from_secs(120))
            .build()
            .expect("Failed to build HTTP client");
        OpenAIClient {
            api_key,
            model: "gpt-4o".to_string(),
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
        let response = self
            .client
            .get("https://api.openai.com/v1/models")
            .bearer_auth(&self.api_key)
            .send()
            .await?;

        if !response.status().is_success() {
            let status = response.status();
            let body = response.text().await.unwrap_or_default();
            return Err(anyhow::anyhow!("OpenAI error ({}): {}", status, body));
        }

        let body: serde_json::Value = response.json().await?;
        let mut models = vec![];
        if let Some(data) = body["data"].as_array() {
            for item in data {
                if let Some(id) = item["id"].as_str() {
                    if id.starts_with("gpt-") || id.starts_with("o1") || id.starts_with("o3") {
                        models.push(id.to_string());
                    }
                }
            }
        }
        models.sort();
        if models.is_empty() {
            models = vec![
                "gpt-4o".to_string(),
                "gpt-4o-mini".to_string(),
                "o3-mini".to_string(),
            ];
        }
        Ok(models)
    }

    pub(super) async fn complete(
        &self,
        prompt: &str,
        system: &str,
    ) -> anyhow::Result<ProviderCompletion> {
        let mut messages = vec![];
        if !system.is_empty() {
            messages.push(json!({ "role": "system", "content": system }));
        }
        messages.push(json!({ "role": "user", "content": prompt }));

        let response = self
            .client
            .post("https://api.openai.com/v1/chat/completions")
            .bearer_auth(&self.api_key)
            .json(&json!({
                "model": self.model,
                "messages": messages,
                "temperature": 0.2,
                "max_tokens": 4096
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
                .context(format!("OpenAI error ({}): {}", status, raw)),
            );
        }

        let body: serde_json::Value = serde_json::from_str(&raw).map_err(|e| {
            anyhow::anyhow!(
                "OpenAI JSON parse error: {} | raw: {}",
                e,
                &raw[..raw.len().min(300)]
            )
        })?;

        let content = body["choices"][0]["message"]["content"]
            .as_str()
            .ok_or(anyhow::anyhow!(
                "No content in OpenAI response. raw: {}",
                &raw[..raw.len().min(300)]
            ))?
            .to_string();

        let input = body["usage"]["prompt_tokens"].as_u64();
        let prompt_tokens =
            input.unwrap_or_else(|| ((prompt.len() + system.len()) / 4).max(1) as u64);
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
