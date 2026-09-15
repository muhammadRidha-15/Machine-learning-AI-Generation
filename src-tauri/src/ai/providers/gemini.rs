// filepath: src/ai/providers/gemini.rs

use reqwest::Client;
use serde_json::json;
use std::time::Duration;

const GEMINI_API_URL: &str =
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent";

#[derive(Clone)]
pub struct GeminiClient {
    pub api_key: String,
    client: Client,
}

impl GeminiClient {
    pub fn new(api_key: String) -> Self {
        let client = Client::builder()
            .timeout(Duration::from_secs(60))
            .build()
            .expect("Failed to build HTTP client");
        GeminiClient { api_key, client }
    }

    pub async fn complete(&self, prompt: &str, system: &str) -> anyhow::Result<(String, u64, u64)> {
        let full_prompt = if system.is_empty() {
            prompt.to_string()
        } else {
            format!("{}\n\n---\n\n{}", system, prompt)
        };

        let response = self.client
            .post(format!("{}?key={}", GEMINI_API_URL, self.api_key))
            .json(&json!({
                "contents": [{"parts": [{"text": full_prompt}]}],
                "generationConfig": {
                    "temperature": 0.2,
                    "maxOutputTokens": 2048
                }
            }))
            .send()
            .await?;

        if !response.status().is_success() {
            let status = response.status();
            let body = response.text().await.unwrap_or_default();
            return Err(anyhow::anyhow!("Gemini error ({}): {}", status, body));
        }

        let body: serde_json::Value = response.json().await?;
        let content = body["candidates"][0]["content"]["parts"][0]["text"]
            .as_str()
            .ok_or(anyhow::anyhow!("No content in Gemini response"))?
            .to_string();

        let prompt_tokens = body["usageMetadata"]["promptTokenCount"]
            .as_u64()
            .unwrap_or_else(|| (full_prompt.len() / 4).max(1) as u64);
        let completion_tokens = body["usageMetadata"]["candidatesTokenCount"]
            .as_u64()
            .unwrap_or_else(|| (content.len() / 4).max(1) as u64);

        Ok((content, prompt_tokens, completion_tokens))
    }
}
