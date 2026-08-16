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

    /// Create new Python kernel session
    pub async fn create_session(&self, csv_path: &str) -> anyhow::Result<(String, Value)> {
        let url = format!("{}/session/create", self.base_url);
        let resp = self.client
            .post(&url)
            .json(&serde_json::json!({ "csv_path": csv_path }))
            .send()
            .await?;
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(anyhow::anyhow!("Create session failed ({}): {}", status, body));
        }
        let body: Value = resp.json().await?;
        let session_id = body["session_id"]
            .as_str()
            .ok_or_else(|| anyhow::anyhow!("No session_id in response"))?
            .to_string();
        let profile = body["profile"].clone();
        Ok((session_id, profile))
    }

    /// Execute code in persistent kernel session
    pub async fn execute_in_session(&self, session_id: &str, code: &str) -> anyhow::Result<Value> {
        let url = format!("{}/session/{}/execute", self.base_url, session_id);
        let resp = self.client
            .post(&url)
            .json(&serde_json::json!({ "code": code }))
            .send()
            .await?;
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(anyhow::anyhow!("Session execute failed ({}): {}", status, body));
        }
        let body: Value = resp.json().await?;
        Ok(body)
    }

    /// Export DataFrame to CSV on-demand
    pub async fn export_session_csv(&self, session_id: &str) -> anyhow::Result<String> {
        let url = format!("{}/session/{}/export", self.base_url, session_id);
        let resp = self.client
            .post(&url)
            .send()
            .await?;
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(anyhow::anyhow!("Session export failed ({}): {}", status, body));
        }
        let body: Value = resp.json().await?;
        let csv_path = body["csv_path"]
            .as_str()
            .ok_or_else(|| anyhow::anyhow!("No csv_path in response"))?
            .to_string();
        Ok(csv_path)
    }

    /// End session and cleanup memory
    pub async fn end_session(&self, session_id: &str) -> anyhow::Result<()> {
        let url = format!("{}/session/{}", self.base_url, session_id);
        let resp = self.client
            .delete(&url)
            .send()
            .await?;
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(anyhow::anyhow!("End session failed ({}): {}", status, body));
        }
        Ok(())
    }
}
