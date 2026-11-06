// filepath: src/ai/providers/router.rs

use super::claude::ClaudeClient;
use super::gemini::GeminiClient;
use super::openai::OpenAIClient;
use super::router9_client::NineRouterClient;

pub enum TaskType {
    CodeGeneration,
    DataAnalysis,
    ChatQA,
}

pub struct RouterResponse {
    pub provider: String,
    pub content: String,
    pub prompt_tokens: u64,
    pub completion_tokens: u64,
    #[allow(dead_code)]
    pub total_tokens: u64,
}

#[derive(Clone, Default)]
pub struct Router9 {
    pub active_provider: String,
    pub nine_router: Option<NineRouterClient>,
    pub gemini: Option<GeminiClient>,
    pub claude: Option<ClaudeClient>,
    pub openai: Option<OpenAIClient>,
}

impl Router9 {
    pub(crate) async fn route(
        &self,
        _task: TaskType,
        prompt: &str,
        system: &str,
    ) -> anyhow::Result<RouterResponse> {
        let provider = if self.active_provider.is_empty() {
            "9router"
        } else {
            self.active_provider.as_str()
        };

        let mut last_error = None;

        match provider {
            "claude" => {
                if let Some(c) = &self.claude {
                    match c.complete(prompt, system).await {
                        Ok((content, prompt_tokens, completion_tokens)) => {
                            let total_tokens = prompt_tokens + completion_tokens;
                            return Ok(RouterResponse {
                                provider: "claude".into(),
                                content,
                                prompt_tokens,
                                completion_tokens,
                                total_tokens,
                            });
                        }
                        Err(e) => {
                            eprintln!("[Router9] Active provider 'claude' failed: [details omitted]. Falling back...");
                            last_error = Some(e);
                        }
                    }
                }
            }
            "openai" => {
                if let Some(o) = &self.openai {
                    match o.complete(prompt, system).await {
                        Ok((content, prompt_tokens, completion_tokens)) => {
                            let total_tokens = prompt_tokens + completion_tokens;
                            return Ok(RouterResponse {
                                provider: "openai".into(),
                                content,
                                prompt_tokens,
                                completion_tokens,
                                total_tokens,
                            });
                        }
                        Err(e) => {
                            eprintln!("[Router9] Active provider 'openai' failed: [details omitted]. Falling back...");
                            last_error = Some(e);
                        }
                    }
                }
            }
            "gemini" => {
                if let Some(gm) = &self.gemini {
                    match gm.complete(prompt, system).await {
                        Ok((content, prompt_tokens, completion_tokens)) => {
                            let total_tokens = prompt_tokens + completion_tokens;
                            return Ok(RouterResponse {
                                provider: "gemini".into(),
                                content,
                                prompt_tokens,
                                completion_tokens,
                                total_tokens,
                            });
                        }
                        Err(e) => {
                            eprintln!("[Router9] Active provider 'gemini' failed: [details omitted]. Falling back...");
                            last_error = Some(e);
                        }
                    }
                }
            }
            _ => {
                if let Some(nr) = &self.nine_router {
                    match nr.complete(prompt, system).await {
                        Ok((content, prompt_tokens, completion_tokens)) => {
                            let total_tokens = prompt_tokens + completion_tokens;
                            return Ok(RouterResponse {
                                provider: "9router".into(),
                                content,
                                prompt_tokens,
                                completion_tokens,
                                total_tokens,
                            });
                        }
                        Err(e) => {
                            eprintln!("[Router9] Active provider '9router' failed: [details omitted]. Falling back...");
                            last_error = Some(e);
                        }
                    }
                }
            }
        }

        // Fallback checks if active provider client is not initialized or failed
        if provider != "9router" {
            if let Some(nr) = &self.nine_router {
                match nr.complete(prompt, system).await {
                    Ok((content, prompt_tokens, completion_tokens)) => {
                        let total_tokens = prompt_tokens + completion_tokens;
                        return Ok(RouterResponse {
                            provider: "9router".into(),
                            content,
                            prompt_tokens,
                            completion_tokens,
                            total_tokens,
                        });
                    }
                    Err(e) => {
                        eprintln!("[Router9] Fallback '9router' failed: [details omitted]");
                        last_error = Some(e);
                    }
                }
            }
        }

        if provider != "gemini" {
            if let Some(gm) = &self.gemini {
                match gm.complete(prompt, system).await {
                    Ok((content, prompt_tokens, completion_tokens)) => {
                        let total_tokens = prompt_tokens + completion_tokens;
                        return Ok(RouterResponse {
                            provider: "gemini".into(),
                            content,
                            prompt_tokens,
                            completion_tokens,
                            total_tokens,
                        });
                    }
                    Err(e) => {
                        eprintln!("[Router9] Fallback 'gemini' failed: [details omitted]");
                        last_error = Some(e);
                    }
                }
            }
        }

        if provider != "claude" {
            if let Some(c) = &self.claude {
                match c.complete(prompt, system).await {
                    Ok((content, prompt_tokens, completion_tokens)) => {
                        let total_tokens = prompt_tokens + completion_tokens;
                        return Ok(RouterResponse {
                            provider: "claude".into(),
                            content,
                            prompt_tokens,
                            completion_tokens,
                            total_tokens,
                        });
                    }
                    Err(e) => {
                        eprintln!("[Router9] Fallback 'claude' failed: [details omitted]");
                        last_error = Some(e);
                    }
                }
            }
        }

        if provider != "openai" {
            if let Some(o) = &self.openai {
                match o.complete(prompt, system).await {
                    Ok((content, prompt_tokens, completion_tokens)) => {
                        let total_tokens = prompt_tokens + completion_tokens;
                        return Ok(RouterResponse {
                            provider: "openai".into(),
                            content,
                            prompt_tokens,
                            completion_tokens,
                            total_tokens,
                        });
                    }
                    Err(e) => {
                        eprintln!("[Router9] Fallback 'openai' failed: [details omitted]");
                        last_error = Some(e);
                    }
                }
            }
        }

        if let Some(err) = last_error {
            Err(anyhow::anyhow!("Semua AI provider gagal merespons. Error terakhir: {}", err))
        } else {
            Err(anyhow::anyhow!(
                "Tidak ada AI provider yang dikonfigurasi. Atur API key di Settings."
            ))
        }
    }

    pub(crate) async fn test_provider_connection(&self, provider: &str) -> anyhow::Result<()> {
        match provider {
            "9router" => {
                if let Some(nr) = &self.nine_router {
                    return nr.complete("Say OK", "").await.map(|_| ());
                }
                Err(anyhow::anyhow!("9Router API key belum dikonfigurasi"))
            }
            "gemini" => {
                if let Some(gm) = &self.gemini {
                    return gm.complete("Say OK", "").await.map(|_| ());
                }
                Err(anyhow::anyhow!("Gemini API key belum dikonfigurasi"))
            }
            "claude" => {
                if let Some(c) = &self.claude {
                    return c.complete("Say OK", "").await.map(|_| ());
                }
                Err(anyhow::anyhow!("Claude API key belum dikonfigurasi"))
            }
            "openai" => {
                if let Some(o) = &self.openai {
                    return o.complete("Say OK", "").await.map(|_| ());
                }
                Err(anyhow::anyhow!("OpenAI API key belum dikonfigurasi"))
            }
            _ => {
                if let Some(nr) = &self.nine_router {
                    return nr.complete("Say OK", "").await.map(|_| ());
                }
                Err(anyhow::anyhow!("Provider tidak dikenal"))
            }
        }
    }

    pub(crate) async fn test_connection(&self) -> anyhow::Result<()> {
        let provider = if self.active_provider.is_empty() {
            "9router"
        } else {
            self.active_provider.as_str()
        };
        self.test_provider_connection(provider).await
    }

    #[allow(dead_code)]
    pub(crate) async fn test_gemini(&self) -> anyhow::Result<()> {
        self.test_connection().await
    }
}
