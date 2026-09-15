// filepath: src/ai/providers/claude.rs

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
    pub fn new(api_key: String) -> Self {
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

    pub fn with_model(mut self, model: String) -> Self {
        if !model.trim().is_empty() {
            self.model = model;
        }
        self
    }

    pub async fn complete(&self, prompt: &str, system: &str) -> anyhow::Result<(String, u64, u64)> {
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

        let response = self.client
            .post("https://api.anthropic.com/v1/messages")
            .header("x-api-key", &self.api_key)
            .header("anthropic-version", "2023-06-01")
            .header("content-type", "application/json")
            .json(&body_json)
            .send()
            .await?;

        let status = response.status();
        let raw = response.text().await.unwrap_or_default();

        if !status.is_success() {
            return Err(anyhow::anyhow!("Claude error ({}): {}", status, raw));
        }

        let body: serde_json::Value = serde_json::from_str(&raw)
            .map_err(|e| anyhow::anyhow!("Claude JSON parse error: {} | raw: {}", e, &raw[..raw.len().min(300)]))?;

        let content = body["content"][0]["text"]
            .as_str()
            .ok_or(anyhow::anyhow!("No content in Claude response. raw: {}", &raw[..raw.len().min(300)]))?
            .to_string();

        let prompt_tokens = body["usage"]["input_tokens"]
            .as_u64()
            .unwrap_or_else(|| ((prompt.len() + system.len()) / 4).max(1) as u64);
        let completion_tokens = body["usage"]["output_tokens"]
            .as_u64()
            .unwrap_or_else(|| (content.len() / 4).max(1) as u64);

        Ok((content, prompt_tokens, completion_tokens))
    }
}
