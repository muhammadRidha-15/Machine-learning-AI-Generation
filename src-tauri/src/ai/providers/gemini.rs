// filepath: src/ai/providers/gemini.rs

use super::router::ProviderCompletion;

use reqwest::Client;
use serde_json::json;
use std::time::Duration;

#[derive(Clone)]
pub struct GeminiClient {
    pub api_key: String,
    pub model: String,
    client: Client,
}

impl GeminiClient {
    pub(crate) fn new(api_key: String) -> Self {
        let client = Client::builder()
            .timeout(Duration::from_secs(60))
            .build()
            .expect("Failed to build HTTP client");
        GeminiClient {
            api_key,
            model: "gemini-1.5-flash".to_string(),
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
        let url = format!(
            "https://generativelanguage.googleapis.com/v1beta/models?key={}",
            self.api_key
        );
        let response = self.client.get(&url).send().await?;

        if !response.status().is_success() {
            let status = response.status();
            let body = response.text().await.unwrap_or_default();
            return Err(anyhow::anyhow!("Gemini error ({}): {}", status, body));
        }

        let body: serde_json::Value = response.json().await?;
        let mut models = vec![];
        if let Some(list) = body["models"].as_array() {
            for item in list {
                if let Some(name) = item["name"].as_str() {
                    let clean_name = name.strip_prefix("models/").unwrap_or(name);
                    if clean_name.starts_with("gemini-") {
                        models.push(clean_name.to_string());
                    }
                }
            }
        }
        models.sort();
        if models.is_empty() {
            models = vec![
                "gemini-2.5-flash".to_string(),
                "gemini-2.5-pro".to_string(),
                "gemini-1.5-pro".to_string(),
                "gemini-1.5-flash".to_string(),
            ];
        }
        Ok(models)
    }

    pub(super) async fn complete(
        &self,
        prompt: &str,
        system: &str,
    ) -> anyhow::Result<ProviderCompletion> {
        let full_prompt = if system.is_empty() {
            prompt.to_string()
        } else {
            format!("{}\n\n---\n\n{}", system, prompt)
        };

        let model_name = if self.model.trim().is_empty() {
            "gemini-1.5-flash"
        } else {
            self.model.trim()
        };
        let url = format!(
            "https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent?key={}",
            model_name, self.api_key
        );

        let response = self
            .client
            .post(&url)
            .json(&json!({
                "contents": [{"parts": [{"text": full_prompt}]}],
                "generationConfig": {
                    "temperature": 0.2,
                    "maxOutputTokens": 2048
                }
            }))
            .send()
            .await
            .map_err(|error| {
                let classification = crate::diagnostics::provider_classifier::transport(&error);
                anyhow::Error::new(classification).context(error.to_string())
            })?;

        if !response.status().is_success() {
            let status = response.status();
            let body = response.text().await.unwrap_or_default();
            return Err(
                anyhow::Error::new(crate::diagnostics::provider_classifier::http(
                    status.as_u16(),
                    &body,
                ))
                .context(format!("Gemini error ({}): {}", status, body)),
            );
        }

        let body: serde_json::Value = response.json().await?;
        let content = body["candidates"][0]["content"]["parts"][0]["text"]
            .as_str()
            .ok_or(anyhow::anyhow!("No content in Gemini response"))?
            .to_string();

        let input = body["usageMetadata"]["promptTokenCount"].as_u64();
        let prompt_tokens = input.unwrap_or_else(|| (full_prompt.len() / 4).max(1) as u64);
        let output = body["usageMetadata"]["candidatesTokenCount"].as_u64();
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
