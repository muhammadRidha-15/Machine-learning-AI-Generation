// filepath: src/ai/providers/claude.rs

use super::router::ProviderCompletion;

use reqwest::Client;
use serde_json::json;
use std::time::Duration;

#[derive(Clone)]
pub struct ClaudeClient {
    pub api_key: String,
    pub model: String,
    client: Client,
}

impl ClaudeClient {
    pub(crate) fn new(api_key: String) -> Self {
        let client = Client::builder()
            .timeout(Duration::from_secs(120))
            .build()
            .expect("Failed to build HTTP client");
        ClaudeClient {
            api_key,
            model: "claude-3-7-sonnet-20250219".to_string(),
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
            .get("https://api.anthropic.com/v1/models")
            .header("x-api-key", &self.api_key)
            .header("anthropic-version", "2023-06-01")
            .send()
            .await?;

        if !response.status().is_success() {
            let status = response.status();
            let body = response.text().await.unwrap_or_default();
            return Err(anyhow::anyhow!("Claude error ({}): {}", status, body));
        }

        let body: serde_json::Value = response.json().await?;
        let mut models = vec![];
        if let Some(data) = body["data"].as_array() {
            for item in data {
                if let Some(id) = item["id"].as_str() {
                    models.push(id.to_string());
                }
            }
        }
        models.sort();
        if models.is_empty() {
            models = vec![
                "claude-3-7-sonnet-20250219".to_string(),
                "claude-3-5-sonnet-20241022".to_string(),
                "claude-3-5-haiku-20241022".to_string(),
            ];
        }
        Ok(models)
    }

    pub(super) async fn complete(
        &self,
        prompt: &str,
        system: &str,
    ) -> anyhow::Result<ProviderCompletion> {
        let mut body_json = json!({
            "model": self.model,
            "messages": [
                { "role": "user", "content": prompt }
            ],
            "max_tokens": 4096,
            "temperature": 0.2
        });

        if !system.is_empty() {
            if let Some(obj) = body_json.as_object_mut() {
                obj.insert("system".to_string(), json!(system));
            }
        }

        let response = self
            .client
            .post("https://api.anthropic.com/v1/messages")
            .header("x-api-key", &self.api_key)
            .header("anthropic-version", "2023-06-01")
            .header("content-type", "application/json")
            .json(&body_json)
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
                .context(format!("Claude error ({}): {}", status, raw)),
            );
        }

        let body: serde_json::Value = serde_json::from_str(&raw).map_err(|e| {
            anyhow::anyhow!(
                "Claude JSON parse error: {} | raw: {}",
                e,
                &raw[..raw.len().min(300)]
            )
        })?;

        let content = body["content"][0]["text"]
            .as_str()
            .ok_or(anyhow::anyhow!(
                "No content in Claude response. raw: {}",
                &raw[..raw.len().min(300)]
            ))?
            .to_string();

        let input = body["usage"]["input_tokens"].as_u64();
        let prompt_tokens =
            input.unwrap_or_else(|| ((prompt.len() + system.len()) / 4).max(1) as u64);
        let output = body["usage"]["output_tokens"].as_u64();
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
