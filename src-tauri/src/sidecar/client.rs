use reqwest::Client;
use serde_json::Value;
use std::time::Duration;

pub struct PythonSidecarClient {
    base_url: String,
    client: Client,
}

impl PythonSidecarClient {
    pub fn new(base_url: &str) -> Self {
        let client = Client::builder()
            .timeout(Duration::from_secs(35))
            .build()
            .expect("Failed to build HTTP client");
        PythonSidecarClient {
            base_url: base_url.to_string(),
            client,
        }
    }

    pub async fn ping(&self) -> anyhow::Result<()> {
        let url = format!("{}/health", self.base_url);
        let resp = self.client.get(&url).send().await?;
        if resp.status().is_success() {
            Ok(())
        } else {
            Err(anyhow::anyhow!("Sidecar unhealthy: {}", resp.status()))
        }
    }

    pub async fn profile_dataset(&self, csv_path: &str) -> anyhow::Result<Value> {
        let url = format!("{}/profile/dataset", self.base_url);
        let resp = self.client
            .post(&url)
            .json(&serde_json::json!({ "csv_path": csv_path }))
            .send()
            .await?;
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(anyhow::anyhow!("Profiling failed ({}): {}", status, body));
        }
        let body: Value = resp.json().await?;
        Ok(body)
    }

    pub async fn execute_step(
        &self,
        script: &str,
        csv_path: &str,
        step_type: &str,
    ) -> anyhow::Result<Value> {
        let url = format!("{}/execute/step", self.base_url);
        let resp = self.client
            .post(&url)
            .json(&serde_json::json!({
                "script": script,
                "csv_path": csv_path,
                "step_type": step_type,
            }))
            .send()
            .await?;
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(anyhow::anyhow!("Execution failed ({}): {}", status, body));
        }
        let body: Value = resp.json().await?;
        Ok(body)
    }
}
