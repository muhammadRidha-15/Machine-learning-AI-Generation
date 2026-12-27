// filepath: src/ai/providers/router.rs

use crate::models::token::ProviderUsage;

use super::is_supported_provider;
use super::openai::OpenAIClient;
use super::router9_client::NineRouterClient;

pub enum TaskType {
    CodeGeneration,
    DataAnalysis,
    ChatQA,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct ProviderMessage {
    pub role: String,
    pub content: String,
}

impl ProviderMessage {
    pub(crate) fn new(role: impl Into<String>, content: impl Into<String>) -> Self {
        Self {
            role: role.into(),
            content: content.into(),
        }
    }
}

#[derive(Debug)]
pub(crate) struct FailedProviderCalls(pub u32);

impl std::fmt::Display for FailedProviderCalls {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{} provider calls failed", self.0)
    }
}

pub(super) struct ProviderCompletion {
    pub content: String,
    pub meter_input: u64,
    pub meter_output: u64,
    pub reported_input: Option<u64>,
    pub reported_output: Option<u64>,
}

pub struct RouterResponse {
    pub(crate) usage: ProviderUsage,
    pub provider: String,
    pub content: String,
    /// Session meter, may include estimates. Persist `usage` for provider totals.
    pub prompt_tokens: u64,
    pub completion_tokens: u64,
    #[allow(dead_code)]
    pub total_tokens: u64,
}

#[derive(Clone, Default)]
pub struct Router9 {
    pub active_provider: String,
    pub nine_router: Option<NineRouterClient>,
    pub deepseek: Option<OpenAIClient>,
    pub openai: Option<OpenAIClient>,
}

impl Router9 {
    pub(crate) fn configured_provider(&self) -> &str {
        if is_supported_provider(&self.active_provider) {
            &self.active_provider
        } else {
            "9router"
        }
    }

    fn has_client(&self, provider: &str) -> bool {
        match provider {
            "9router" => self.nine_router.is_some(),
            "deepseek" => self.deepseek.is_some(),
            "openai" => self.openai.is_some(),
            _ => false,
        }
    }

    async fn complete_with(
        &self,
        provider: &str,
        prompt: &str,
        system: &str,
    ) -> anyhow::Result<ProviderCompletion> {
        match provider {
            "9router" => {
                self.nine_router
                    .as_ref()
                    .ok_or_else(|| anyhow::anyhow!("9Router belum dikonfigurasi"))?
                    .complete(prompt, system)
                    .await
            }
            "deepseek" => {
                self.deepseek
                    .as_ref()
                    .ok_or_else(|| anyhow::anyhow!("DeepSeek belum dikonfigurasi"))?
                    .complete(prompt, system)
                    .await
            }
            "openai" => {
                self.openai
                    .as_ref()
                    .ok_or_else(|| anyhow::anyhow!("OpenAI belum dikonfigurasi"))?
                    .complete(prompt, system)
                    .await
            }
            _ => anyhow::bail!("Provider tidak dikenal"),
        }
    }

    async fn complete_messages_with(
        &self,
        provider: &str,
        system: &str,
        messages: &[ProviderMessage],
    ) -> anyhow::Result<ProviderCompletion> {
        match provider {
            "9router" => {
                self.nine_router
                    .as_ref()
                    .ok_or_else(|| anyhow::anyhow!("9Router belum dikonfigurasi"))?
                    .complete_messages(system, messages)
                    .await
            }
            "deepseek" => {
                self.deepseek
                    .as_ref()
                    .ok_or_else(|| anyhow::anyhow!("DeepSeek belum dikonfigurasi"))?
                    .complete_messages(system, messages)
                    .await
            }
            "openai" => {
                self.openai
                    .as_ref()
                    .ok_or_else(|| anyhow::anyhow!("OpenAI belum dikonfigurasi"))?
                    .complete_messages(system, messages)
                    .await
            }
            _ => anyhow::bail!("Provider tidak dikenal"),
        }
    }

    pub(crate) async fn complete_with_confirmed_provider(
        &self, confirmed_provider: &str, prompt: &str, system: &str,
    ) -> anyhow::Result<String> {
        anyhow::ensure!(self.configured_provider() == confirmed_provider, "Provider aktif berubah");
        let response = self.complete_with(confirmed_provider, prompt, system).await?;
        Ok(response.content)
    }

    pub(crate) async fn route(
        &self,
        task: TaskType,
        prompt: &str,
        system: &str,
    ) -> anyhow::Result<RouterResponse> {
        let messages = [ProviderMessage::new("user", prompt)];
        self.route_messages(task, system, &messages).await
    }

    pub(crate) async fn route_messages(
        &self,
        _task: TaskType,
        system: &str,
        messages: &[ProviderMessage],
    ) -> anyhow::Result<RouterResponse> {
        let active = self.configured_provider();

        let mut last_error = None;
        let mut calls = 0;

        let mut attempt_order = vec![active];
        attempt_order.extend(
            super::SUPPORTED_PROVIDERS
                .iter()
                .copied()
                .filter(|provider| *provider != active),
        );

        for provider in attempt_order {
            if !self.has_client(provider) {
                continue;
            }
            calls += 1;
            match self.complete_messages_with(provider, system, messages).await {
                Ok(ProviderCompletion {
                    content,
                    meter_input: prompt_tokens,
                    meter_output: completion_tokens,
                    reported_input: input,
                    reported_output: output,
                }) => {
                    let total_tokens = prompt_tokens.saturating_add(completion_tokens);
                    return Ok(RouterResponse {
                        usage: ProviderUsage {
                            input: input.filter(|_| calls == 1),
                            output: output.filter(|_| calls == 1),
                            calls,
                        },
                        provider: provider.into(),
                        content,
                        prompt_tokens,
                        completion_tokens,
                        total_tokens,
                    });
                }
                Err(e) => {
                    if provider == active {
                        eprintln!(
                            "[Router9] Active provider '{}' failed: [details omitted]. Falling back...",
                            provider
                        );
                    } else {
                        eprintln!(
                            "[Router9] Fallback '{}' failed: [details omitted]",
                            provider
                        );
                    }
                    last_error = Some(e);
                }
            }
        }

        if let Some(err) = last_error {
            Err(
                anyhow::anyhow!("Semua AI provider gagal merespons. Error terakhir: {}", err)
                    .context(FailedProviderCalls(calls)),
            )
        } else {
            Err(anyhow::anyhow!(
                "Tidak ada AI provider yang dikonfigurasi. Atur API key di Settings."
            ))
        }
    }

    pub(crate) async fn test_provider_connection(&self, provider: &str) -> anyhow::Result<()> {
        if !is_supported_provider(provider) {
            anyhow::bail!("Provider tidak dikenal");
        }
        if !self.has_client(provider) {
            let label = match provider {
                "9router" => "9Router",
                "deepseek" => "DeepSeek",
                _ => "OpenAI",
            };
            anyhow::bail!("{} API key belum dikonfigurasi", label);
        }
        self.complete_with(provider, "Say OK", "").await.map(|_| ())
    }

    pub(crate) async fn test_connection(&self) -> anyhow::Result<()> {
        self.test_provider_connection(self.configured_provider()).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unknown_active_provider_falls_back_to_9router_label() {
        let router = Router9 {
            active_provider: "legacy".into(),
            ..Default::default()
        };
        assert_eq!(router.configured_provider(), "9router");
    }

    #[tokio::test]
    async fn confirmed_provider_rejects_unsupported_and_unconfigured() {
        let router = Router9 {
            active_provider: "9router".into(),
            ..Default::default()
        };
        assert!(router
            .complete_with_confirmed_provider("deepseek", "hi", "")
            .await
            .is_err());
        assert!(router
            .complete_with_confirmed_provider("9router", "hi", "")
            .await
            .is_err());
    }

    #[tokio::test]
    async fn test_provider_connection_rejects_unknown_provider() {
        let router = Router9::default();
        let error = router.test_provider_connection("legacy").await.unwrap_err();
        assert_eq!(error.to_string(), "Provider tidak dikenal");
    }

    #[tokio::test]
    async fn route_falls_back_from_deepseek_to_9router_and_counts_calls() {
        use std::io::{BufRead, BufReader, Read, Write};
        use std::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").expect("bind fake 9router");
        let mut nine_router = NineRouterClient::new("test-key".into());
        nine_router.base_url = format!("http://{}", listener.local_addr().unwrap());
        let server = std::thread::spawn(move || {
            let (mut socket, _) = listener.accept().expect("accept");
            let mut reader = BufReader::new(&mut socket);
            let mut size = None;
            loop {
                let mut line = String::new();
                if reader.read_line(&mut line).unwrap_or(0) == 0 || line == "\r\n" {
                    break;
                }
                if let Some((key, value)) = line.split_once(':') {
                    if key.eq_ignore_ascii_case("content-length") {
                        size = value.trim().parse::<usize>().ok();
                    }
                }
            }
            let mut body = vec![0; size.unwrap_or(0)];
            let _ = reader.read_exact(&mut body);
            let response = r#"{"choices":[{"message":{"content":"ok"}}],"usage":{"prompt_tokens":5,"completion_tokens":2}}"#;
            let _ = write!(
                socket,
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                response.len(),
                response
            );
        });

        let mut deepseek = OpenAIClient::deepseek("bad-key".into());
        deepseek.base_url = "http://127.0.0.1:1".to_string();
        let router = Router9 {
            active_provider: "deepseek".into(),
            nine_router: Some(nine_router),
            deepseek: Some(deepseek),
            openai: None,
        };
        let response = router
            .route(TaskType::ChatQA, "hi", "")
            .await
            .expect("fallback response");
        assert_eq!(response.provider, "9router");
        assert_eq!(response.content, "ok");
        assert_eq!(response.usage.calls, 2);
        assert_eq!(response.usage.input, None);
        assert_eq!(response.prompt_tokens, 5);
        assert_eq!(response.completion_tokens, 2);
        server.join().expect("server thread");
    }

    #[tokio::test]
    async fn route_messages_sends_native_message_array_and_preserves_fallback_usage() {
        use std::io::{BufRead, BufReader, Read, Write};
        use std::net::TcpListener;
        use std::sync::{Arc, Mutex};

        let listener = TcpListener::bind("127.0.0.1:0").expect("bind fake 9router");
        let mut nine_router = NineRouterClient::new("test-key".into());
        nine_router.base_url = format!("http://{}", listener.local_addr().unwrap());
        let captured = Arc::new(Mutex::new(String::new()));
        let captured_for_thread = Arc::clone(&captured);
        let server = std::thread::spawn(move || {
            let (mut socket, _) = listener.accept().expect("accept");
            let mut reader = BufReader::new(&mut socket);
            let mut size = None;
            loop {
                let mut line = String::new();
                if reader.read_line(&mut line).unwrap_or(0) == 0 || line == "\r\n" {
                    break;
                }
                if let Some((key, value)) = line.split_once(':') {
                    if key.eq_ignore_ascii_case("content-length") {
                        size = value.trim().parse::<usize>().ok();
                    }
                }
            }
            let mut body = vec![0; size.unwrap_or(0)];
            let _ = reader.read_exact(&mut body);
            if let Ok(text) = String::from_utf8(body) {
                *captured_for_thread.lock().expect("capture lock") = text;
            }
            let response = r#"{"choices":[{"message":{"content":"ok"}}],"usage":{"prompt_tokens":9,"completion_tokens":3}}"#;
            let _ = write!(
                socket,
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                response.len(),
                response
            );
        });

        let mut deepseek = OpenAIClient::deepseek("bad-key".into());
        deepseek.base_url = "http://127.0.0.1:1".to_string();
        let router = Router9 {
            active_provider: "deepseek".into(),
            nine_router: Some(nine_router),
            deepseek: Some(deepseek),
            openai: None,
        };
        let messages = vec![
            ProviderMessage::new("user", "Halo"),
            ProviderMessage::new("assistant", "Hai"),
            ProviderMessage::new("user", "Terbaru"),
        ];
        let response = router
            .route_messages(TaskType::ChatQA, "Sistem", &messages)
            .await
            .expect("fallback response");
        assert_eq!(response.provider, "9router");
        assert_eq!(response.content, "ok");
        assert_eq!(response.usage.calls, 2);
        assert_eq!(response.usage.input, None);
        assert_eq!(response.prompt_tokens, 9);
        assert_eq!(response.completion_tokens, 3);
        server.join().expect("server thread");

        let raw = captured.lock().expect("capture lock").clone();
        let payload: serde_json::Value = serde_json::from_str(&raw).expect("request JSON");
        let sent = payload["messages"].as_array().expect("messages array");
        assert_eq!(sent.len(), 4);
        assert_eq!(sent[0]["role"], "system");
        assert_eq!(sent[0]["content"], "Sistem");
        assert_eq!(sent[1]["role"], "user");
        assert_eq!(sent[1]["content"], "Halo");
        assert_eq!(sent[2]["role"], "assistant");
        assert_eq!(sent[2]["content"], "Hai");
        assert_eq!(sent[3]["role"], "user");
        assert_eq!(sent[3]["content"], "Terbaru");
    }

    #[tokio::test]
    async fn route_without_clients_reports_not_configured() {
        let router = Router9::default();
        let error = router
            .route(TaskType::ChatQA, "hi", "")
            .await
            .err()
            .expect("route should fail");
        assert!(error.to_string().contains("Tidak ada AI provider"));
    }
}
