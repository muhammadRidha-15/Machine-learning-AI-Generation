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
    pub async fn route(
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

        match provider {
            "claude" => {
                if let Some(c) = &self.claude {
                    let (content, prompt_tokens, completion_tokens) = c.complete(prompt, system).await?;
                    let total_tokens = prompt_tokens + completion_tokens;
                    return Ok(RouterResponse {
                        provider: "claude".into(),
                        content,
                        prompt_tokens,
                        completion_tokens,
                        total_tokens,
                    });
                }
            }
            "openai" => {
                if let Some(o) = &self.openai {
                    let (content, prompt_tokens, completion_tokens) = o.complete(prompt, system).await?;
                    let total_tokens = prompt_tokens + completion_tokens;
                    return Ok(RouterResponse {
                        provider: "openai".into(),
                        content,
                        prompt_tokens,
                        completion_tokens,
                        total_tokens,
                    });
                }
            }
            "gemini" => {
                if let Some(gm) = &self.gemini {
                    let (content, prompt_tokens, completion_tokens) = gm.complete(prompt, system).await?;
                    let total_tokens = prompt_tokens + completion_tokens;
                    return Ok(RouterResponse {
                        provider: "gemini".into(),
                        content,
                        prompt_tokens,
                        completion_tokens,
                        total_tokens,
                    });
                }
            }
            _ => {
                if let Some(nr) = &self.nine_router {
                    let (content, prompt_tokens, completion_tokens) = nr.complete(prompt, system).await?;
                    let total_tokens = prompt_tokens + completion_tokens;
                    return Ok(RouterResponse {
                        provider: "9router".into(),
                        content,
                        prompt_tokens,
                        completion_tokens,
                        total_tokens,
                    });
                }
            }
        }

        // Fallback checks if active provider client is not initialized
        if let Some(nr) = &self.nine_router {
            let (content, prompt_tokens, completion_tokens) = nr.complete(prompt, system).await?;
            let total_tokens = prompt_tokens + completion_tokens;
            return Ok(RouterResponse {
                provider: "9router".into(),
                content,
                prompt_tokens,
                completion_tokens,
                total_tokens,
            });
        }

        if let Some(gm) = &self.gemini {
            let (content, prompt_tokens, completion_tokens) = gm.complete(prompt, system).await?;
            let total_tokens = prompt_tokens + completion_tokens;
            return Ok(RouterResponse {
                provider: "gemini".into(),
                content,
                prompt_tokens,
                completion_tokens,
                total_tokens,
            });
        }

        if let Some(c) = &self.claude {
            let (content, prompt_tokens, completion_tokens) = c.complete(prompt, system).await?;
            let total_tokens = prompt_tokens + completion_tokens;
            return Ok(RouterResponse {
                provider: "claude".into(),
                content,
                prompt_tokens,
                completion_tokens,
                total_tokens,
            });
        }

        if let Some(o) = &self.openai {
            let (content, prompt_tokens, completion_tokens) = o.complete(prompt, system).await?;
            let total_tokens = prompt_tokens + completion_tokens;
            return Ok(RouterResponse {
                provider: "openai".into(),
                content,
                prompt_tokens,
                completion_tokens,
                total_tokens,
            });
        }

        Err(anyhow::anyhow!(
            "Tidak ada AI provider yang dikonfigurasi. Atur API key di Settings."
        ))
    }

    pub async fn test_provider_connection(&self, provider: &str) -> anyhow::Result<()> {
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

    pub async fn test_connection(&self) -> anyhow::Result<()> {
        let provider = if self.active_provider.is_empty() {
            "9router"
        } else {
            self.active_provider.as_str()
        };
        self.test_provider_connection(provider).await
    }

    #[allow(dead_code)]
    pub async fn test_gemini(&self) -> anyhow::Result<()> {
        self.test_connection().await
    }
}
