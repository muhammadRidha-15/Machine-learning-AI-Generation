// filepath: src/ai/providers/openai.rs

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
    pub fn new(api_key: String) -> Self {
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

    pub fn with_model(mut self, model: String) -> Self {
        if !model.trim().is_empty() {
            self.model = model;
        }
        self
    }

    pub async fn complete(&self, prompt: &str, system: &str) -> anyhow::Result<(String, u64, u64)> {
        let mut messages = vec![];
        if !system.is_empty() {
            messages.push(json!({ "role": "system", "content": system }));
        }
        messages.push(json!({ "role": "user", "content": prompt }));

        let response = self.client
            .post("https://api.openai.com/v1/chat/completions")
            .bearer_auth(&self.api_key)
            .json(&json!({
                "model": self.model,
                "messages": messages,
                "temperature": 0.2,
                "max_tokens": 4096
            }))
            .send()
            .await?;

        let status = response.status();
        let raw = response.text().await.unwrap_or_default();

        if !status.is_success() {
            return Err(anyhow::anyhow!("OpenAI error ({}): {}", status, raw));
        }

        let body: serde_json::Value = serde_json::from_str(&raw)
            .map_err(|e| anyhow::anyhow!("OpenAI JSON parse error: {} | raw: {}", e, &raw[..raw.len().min(300)]))?;

        let content = body["choices"][0]["message"]["content"]
            .as_str()
            .ok_or(anyhow::anyhow!("No content in OpenAI response. raw: {}", &raw[..raw.len().min(300)]))?
            .to_string();

        let prompt_tokens = body["usage"]["prompt_tokens"]
            .as_u64()
            .unwrap_or_else(|| ((prompt.len() + system.len()) / 4).max(1) as u64);
        let completion_tokens = body["usage"]["completion_tokens"]
            .as_u64()
            .unwrap_or_else(|| (content.len() / 4).max(1) as u64);

        Ok((content, prompt_tokens, completion_tokens))
    }
}
