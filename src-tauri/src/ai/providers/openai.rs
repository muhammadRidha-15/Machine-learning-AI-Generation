// filepath: src/ai/providers/openai.rs

use super::router::{ProviderCompletion, ProviderMessage};

use reqwest::Client;
use serde_json::json;
use std::time::Duration;

pub(crate) const OPENAI_DEFAULT_BASE_URL: &str = "https://api.openai.com/v1";
pub(crate) const DEEPSEEK_BASE_URL: &str = "https://api.deepseek.com/v1";
pub(crate) const DEEPSEEK_DEFAULT_MODEL: &str = "deepseek-chat";

/// Trim surrounding whitespace and trailing slashes; empty input falls back to `default`.
pub(crate) fn normalize_base_url(url: Option<&str>, default: &str) -> String {
    match url.map(str::trim).filter(|value| !value.is_empty()) {
        Some(value) => value.trim_end_matches('/').to_string(),
        None => default.to_string(),
    }
}

#[derive(Clone)]
pub struct OpenAIClient {
    pub api_key: String,
    pub base_url: String,
    pub model: String,
    client: Client,
}

impl OpenAIClient {
    pub(crate) fn new(api_key: String) -> Self {
        Self::with_defaults(api_key, OPENAI_DEFAULT_BASE_URL, "gpt-4o")
    }

    pub(crate) fn deepseek(api_key: String) -> Self {
        Self::with_defaults(api_key, DEEPSEEK_BASE_URL, DEEPSEEK_DEFAULT_MODEL)
    }

    fn with_defaults(api_key: String, base_url: &str, model: &str) -> Self {
        let client = Client::builder()
            .timeout(Duration::from_secs(120))
            .build()
            .expect("Failed to build HTTP client");
        OpenAIClient {
            api_key,
            base_url: base_url.to_string(),
            model: model.to_string(),
            client,
        }
    }

    pub(crate) fn with_model(mut self, model: String) -> Self {
        if !model.trim().is_empty() {
            self.model = model;
        }
        self
    }

    pub(crate) fn set_base_url(&mut self, url: Option<&str>, default: &str) {
        self.base_url = normalize_base_url(url, default);
    }

    pub(crate) fn endpoint(&self, path: &str) -> String {
        format!(
            "{}/{}",
            self.base_url.trim_end_matches('/'),
            path.trim_start_matches('/')
        )
    }

    pub(crate) async fn fetch_models(&self) -> anyhow::Result<Vec<String>> {
        let response = self
            .client
            .get(self.endpoint("models"))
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
                    models.push(id.to_string());
                }
            }
        }
        models.sort();
        Ok(models)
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

        let response = self
            .client
            .post(self.endpoint("chat/completions"))
            .bearer_auth(&self.api_key)
            .json(&json!({
                "model": self.model,
                "messages": payload_messages,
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn custom_base_url_builds_endpoints_and_trims_trailing_slash() {
        let mut client = OpenAIClient::new("key".into());
        client.set_base_url(Some("https://custom.example/v1/"), OPENAI_DEFAULT_BASE_URL);
        assert_eq!(client.base_url, "https://custom.example/v1");
        assert_eq!(
            client.endpoint("chat/completions"),
            "https://custom.example/v1/chat/completions"
        );
        assert_eq!(client.endpoint("models"), "https://custom.example/v1/models");
    }

    #[test]
    fn empty_base_url_falls_back_to_defaults() {
        let mut openai = OpenAIClient::new("key".into());
        openai.set_base_url(Some("  "), OPENAI_DEFAULT_BASE_URL);
        assert_eq!(openai.base_url, OPENAI_DEFAULT_BASE_URL);
        assert_eq!(openai.model, "gpt-4o");

        let deepseek = OpenAIClient::deepseek("key".into());
        assert_eq!(deepseek.base_url, "https://api.deepseek.com/v1");
        assert_eq!(deepseek.model, "deepseek-chat");
    }

    #[test]
    fn set_base_url_uses_default_when_persisted_value_missing() {
        let mut client = OpenAIClient::deepseek("key".into());
        client.set_base_url(Some("https://proxy.example/v1/"), DEEPSEEK_BASE_URL);
        assert_eq!(client.base_url, "https://proxy.example/v1");
        client.set_base_url(None, DEEPSEEK_BASE_URL);
        assert_eq!(client.base_url, DEEPSEEK_BASE_URL);
    }
}
