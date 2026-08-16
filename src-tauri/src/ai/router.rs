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
            let r = nr.complete(prompt, system).await?;
            return Ok(RouterResponse { provider: "9router".into(), content: r });
        }

        // Fallback ke Gemini jika 9Router tidak dikonfigurasi
        if let Some(gm) = &self.gemini {
            let r = gm.complete(prompt, system).await?;
            return Ok(RouterResponse { provider: "gemini".into(), content: r });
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
