use crate::ai::gemini::GeminiClient;
use crate::ai::router9_client::NineRouterClient;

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
    pub nine_router: Option<NineRouterClient>,
    pub gemini: Option<GeminiClient>,
}

impl Router9 {
    pub async fn route(
        &self,
        _task: TaskType,
        prompt: &str,
        system: &str,
    ) -> anyhow::Result<RouterResponse> {
        // 9Router prioritas utama untuk semua task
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

        // Fallback ke Gemini jika 9Router tidak dikonfigurasi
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

        Err(anyhow::anyhow!(
            "Tidak ada AI provider yang dikonfigurasi. Set 9Router API key di Settings."
        ))
    }

    pub async fn test_connection(&self) -> anyhow::Result<()> {
        if let Some(nr) = &self.nine_router {
            return nr.complete("Say OK", "").await.map(|_| ());
        }
        if let Some(gm) = &self.gemini {
            return gm.complete("Say OK", "").await.map(|_| ());
        }
        Err(anyhow::anyhow!("Tidak ada provider dikonfigurasi"))
    }

    // kept for backward compat
    #[allow(dead_code)]
    pub async fn test_gemini(&self) -> anyhow::Result<()> {
        self.test_connection().await
    }
}
