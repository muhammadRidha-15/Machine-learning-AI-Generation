use reqwest::Client;
use serde_json::Value;
use std::time::Duration;

use crate::models::ColumnAdvisorResult;

/// Correlation IDs for a single execution attempt.
#[derive(Clone)]
pub(crate) struct SidecarContext {
    pub(crate) request_id: uuid::Uuid,
    pub(crate) execution_id: uuid::Uuid,
}

/// Hasil `POST /validate`: penolakan AST dapat di-retry, kegagalan transport tidak.
#[derive(Debug)]
pub(crate) enum ScriptValidation {
    Valid { body: Value, allowed_imports: Vec<String> },
    Rejected { message: String, allowed_imports: Vec<String> },
    Transport(String),
}

fn parse_allowed_imports(body: &Value) -> Vec<String> {
    body.get("allowed_imports")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default()
}

fn with_context(builder: reqwest::RequestBuilder, context: Option<&SidecarContext>) -> reqwest::RequestBuilder {
    match context {
        Some(context) => builder
            .header("X-Request-Id", context.request_id.to_string())
            .header("X-Execution-Id", context.execution_id.to_string()),
        None => builder,
    }
}

const DEFAULT_TRAINING_TIMEOUT_SECONDS: u64 = 300;
const TRAINING_TIMEOUT_MARGIN_SECONDS: u64 = 120;
const INTERRUPT_CLIENT_TIMEOUT_SECONDS: u64 = 120;

fn is_training_step_type(step_type: &str) -> bool {
    matches!(
        step_type,
        "training" | "model_training" | "model_comparison" | "hyperparameter_tuning"
    )
}

fn parse_training_timeout(value: Option<&str>) -> u64 {
    value
        .and_then(|raw| raw.trim().parse::<u64>().ok())
        .filter(|seconds| *seconds > 0)
        .unwrap_or(DEFAULT_TRAINING_TIMEOUT_SECONDS)
}

fn configured_training_timeout_seconds() -> u64 {
    parse_training_timeout(std::env::var("JUPYTER_TRAINING_TIMEOUT_SECONDS").ok().as_deref())
}

pub(crate) fn training_client_timeout_seconds() -> u64 {
    configured_training_timeout_seconds() + TRAINING_TIMEOUT_MARGIN_SECONDS
}

pub struct PythonSidecarClient {
    base_url: String,
    client: Client,
    ping_client: Client,
    training_client: Client,
    interrupt_client: Client,
    training_timeout: Duration,
}

impl PythonSidecarClient {
    pub(crate) fn new(base_url: &str) -> Self {
        let client = Client::builder()
            .timeout(Duration::from_secs(120))
            .build()
            .expect("Failed to build HTTP client");

        let ping_client = Client::builder()
            .timeout(Duration::from_millis(500))
            .build()
            .expect("Failed to build Ping HTTP client");

        let training_timeout = Duration::from_secs(training_client_timeout_seconds());
        let training_client = Client::builder()
            .timeout(training_timeout)
            .build()
            .unwrap_or_else(|_| Client::new());
        let interrupt_client = Client::builder()
            .timeout(Duration::from_secs(INTERRUPT_CLIENT_TIMEOUT_SECONDS))
            .build()
            .unwrap_or_else(|_| Client::new());

        PythonSidecarClient {
            base_url: base_url.to_string(),
            client,
            ping_client,
            training_client,
            interrupt_client,
            training_timeout,
        }
    }

    #[cfg(test)]
    pub(crate) fn training_timeout(&self) -> Duration {
        self.training_timeout
    }

    pub(crate) async fn ping(&self) -> anyhow::Result<()> {
        let url = format!("{}/health", self.base_url);
        let resp = self.ping_client.get(&url).send().await?;
        if resp.status().is_success() {
            Ok(())
        } else {
            Err(anyhow::anyhow!("Sidecar unhealthy: {}", resp.status()))
        }
    }

    pub(crate) async fn ensure_alive(&self) -> anyhow::Result<()> {
        // 1. Pengecekan cepat: Jika sidecar sudah siap dan sehat, langsung return Ok dalam <2ms
        if self.ping().await.is_ok() {
            return Ok(());
        }

        // Coba retry kilat 3x 200ms untuk mengantisipasi sidecar baru menyala
        for _ in 0..3 {
            tokio::time::sleep(Duration::from_millis(200)).await;
            if self.ping().await.is_ok() {
                return Ok(());
            }
        }

        // 2. Jika sidecar belum aktif sama sekali, auto-spawn python-engine
        let python_dir = std::env::current_dir()
            .unwrap_or_default()
            .join("python-engine");

        let py_cmd = if cfg!(windows) { "python" } else { "python3" };

        let spawned = std::process::Command::new(py_cmd)
            .arg("main.py")
            .current_dir(&python_dir)
            .spawn();

        if spawned.is_ok() {
            // Tunggu hingga server merespon ping
            for _ in 0..20 {
                tokio::time::sleep(Duration::from_millis(300)).await;
                if self.ping().await.is_ok() {
                    return Ok(());
                }
            }
        }

        Err(anyhow::anyhow!(
            "Sidecar Python (port 47821) tidak merespons.\nPastikan Python terinstall dan dependensi di folder python-engine sudah siap."
        ))
    }

    pub(crate) async fn dataset_review_header<T: serde::de::DeserializeOwned>(
        &self, csv_path: &str,
    ) -> anyhow::Result<T> {
        self.ensure_alive().await?;
        Ok(self.client.post(format!("{}/profile/dataset-header", self.base_url))
            .json(&serde_json::json!({ "csv_path": csv_path }))
            .send().await?.error_for_status()?.json().await?)
    }

    pub(crate) async fn project_dataset(
        &self, csv_path: &str, fingerprint: &str, selected: &[usize], output: &std::path::Path,
    ) -> anyhow::Result<()> {
        self.ensure_alive().await?;
        let response = self.client.post(format!("{}/profile/dataset-projection", self.base_url))
            .json(&serde_json::json!({
                "csv_path": csv_path, "fingerprint": fingerprint, "selected": selected,
            }))
            .send().await?.error_for_status()?;
        tokio::fs::write(output, response.bytes().await?).await?;
        Ok(())
    }

    pub(crate) async fn profile_dataset(&self, csv_path: &str) -> anyhow::Result<Value> {
        self.ensure_alive().await?;

        let url = format!("{}/profile/dataset", self.base_url);
        let mut last_err = None;

        for attempt in 1..=3 {
            match self
                .client
                .post(&url)
                .json(&serde_json::json!({ "csv_path": csv_path }))
                .send()
                .await
            {
                Ok(resp) => {
                    if !resp.status().is_success() {
                        let status = resp.status();
                        let body = resp.text().await.unwrap_or_default();
                        return Err(anyhow::anyhow!("Profiling failed ({}): {}", status, body));
                    }
                    let body: Value = resp.json().await?;
                    return Ok(body);
                }
                Err(err) => {
                    last_err = Some(err);
                    if attempt < 3 {
                        tokio::time::sleep(Duration::from_millis(500)).await;
                    }
                }
            }
        }

        Err(anyhow::anyhow!(
            "Gagal menghubungkan ke sidecar profiling: {}",
            last_err.map(|e| e.to_string()).unwrap_or_default()
        ))
    }

    pub(crate) async fn call_column_advisor(
        &self,
        csv_path: &str,
        target_col: Option<&str>,
    ) -> Result<Vec<ColumnAdvisorResult>, String> {
        self.ensure_alive()
            .await
            .map_err(|e| format!("Sidecar not alive: {}", e))?;

        let url = format!("{}/profile/column-advisor", self.base_url);
        let mut last_err = None;

        for attempt in 1..=3 {
            let payload = serde_json::json!({
                "csv_path": csv_path,
                "target_column": target_col,
            });

            match self.client.post(&url).json(&payload).send().await {
                Ok(resp) => {
                    if !resp.status().is_success() {
                        let status = resp.status();
                        let body = resp.text().await.unwrap_or_default();
                        return Err(format!("Column advisor failed ({}): {}", status, body));
                    }

                    let body: Value = resp
                        .json()
                        .await
                        .map_err(|e| format!("JSON parse error: {}", e))?;

                    let columns_array = body["columns"]
                        .as_array()
                        .ok_or_else(|| "Response missing 'columns' array".to_string())?;

                    let results: Vec<ColumnAdvisorResult> = serde_json::from_value(
                        serde_json::Value::Array(columns_array.clone()),
                    )
                    .map_err(|e| format!("Failed to deserialize results: {}", e))?;

                    return Ok(results);
                }
                Err(err) => {
                    last_err = Some(err);
                    if attempt < 3 {
                        tokio::time::sleep(Duration::from_millis(500)).await;
                    }
                }
            }
        }

        Err(format!(
            "Failed to call column advisor after 3 attempts: {}",
            last_err.map(|e| e.to_string()).unwrap_or_default()
        ))
    }

    pub(crate) async fn validate_script_outcome(
        &self,
        template: &str,
        code: &str,
        step_type: Option<&str>,
    ) -> ScriptValidation {
        let url = format!("{}/validate", self.base_url);
        let response = self
            .client
            .post(&url)
            .json(&serde_json::json!({"template": template, "code": code, "step_type": step_type}))
            .send()
            .await;
        let resp = match response {
            Ok(resp) => resp,
            Err(error) => return ScriptValidation::Transport(error.to_string()),
        };
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return ScriptValidation::Transport(format!("HTTP {status}: {body}"));
        }
        let body: Value = match resp.json().await {
            Ok(body) => body,
            Err(error) => return ScriptValidation::Transport(error.to_string()),
        };
        let Some(valid) = body.get("valid").and_then(Value::as_bool) else {
            return ScriptValidation::Transport(format!("Respons validasi tidak valid: {body}"));
        };
        let allowed_imports = parse_allowed_imports(&body);
        if valid {
            return ScriptValidation::Valid { body, allowed_imports };
        }
        let detail = body.get("reasons").and_then(Value::as_array).map(|reasons| {
            reasons.iter()
                .filter_map(|reason| reason.get("message").and_then(Value::as_str))
                .collect::<Vec<_>>()
                .join("; ")
        }).unwrap_or_default();
        let message = if detail.is_empty() {
            format!("Sidecar validation rejected: {body}")
        } else {
            detail
        };
        ScriptValidation::Rejected { message, allowed_imports }
    }

    pub(crate) async fn validate_script(
        &self,
        template: &str,
        code: &str,
        step_type: Option<&str>,
    ) -> anyhow::Result<Value> {
        match self.validate_script_outcome(template, code, step_type).await {
            ScriptValidation::Valid { body, .. } => Ok(body),
            ScriptValidation::Rejected { message, .. } | ScriptValidation::Transport(message) => {
                Err(anyhow::anyhow!("{message}"))
            }
        }
    }

    pub(crate) async fn parameter_literals(
        &self, code: &str, step_type: &str, names: &[&str],
    ) -> anyhow::Result<std::collections::BTreeMap<String, Value>> {
        Ok(self.client.post(format!("{}/validate/parameter-literals", self.base_url))
            .json(&serde_json::json!({"code": code, "step_type": step_type, "names": names}))
            .send().await?.error_for_status()?.json().await?)
    }

    pub(crate) async fn execute_step(
        &self,
        script: &str,
        csv_path: &str,
        step_type: &str,
        context: Option<&SidecarContext>,
    ) -> anyhow::Result<Value> {
        let url = format!("{}/execute/step", self.base_url);
        let client = if is_training_step_type(step_type) {
            &self.training_client
        } else {
            &self.client
        };
        let resp = with_context(client.post(&url), context)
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

    pub(crate) async fn interrupt_session(&self, session_id: &str) -> anyhow::Result<Value> {
        let url = format!("{}/session/{}/interrupt", self.base_url, session_id);
        let resp = self.interrupt_client.post(&url).send().await?;
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(anyhow::anyhow!("Interrupt session failed ({}): {}", status, body));
        }
        Ok(resp.json().await?)
    }

    pub(crate) async fn reset_session_kernel(&self, session_id: &str) -> anyhow::Result<Value> {
        let url = format!("{}/session/{}/reset", self.base_url, session_id);
        let resp = self.client.post(&url).send().await?;
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(anyhow::anyhow!("Reset session failed ({}): {}", status, body));
        }
        let body: Value = resp.json().await?;
        Ok(body)
    }

    /// Create new Python kernel session
    pub(crate) async fn create_session(&self, csv_path: &str, target_column: Option<&str>) -> anyhow::Result<(String, Value)> {
        self.ensure_alive().await?;

        let url = format!("{}/session/create", self.base_url);
        let mut last_err = None;

        for attempt in 1..=3 {
            match self
                .client
                .post(&url)
                .json(&serde_json::json!({ "csv_path": csv_path, "target_column": target_column }))
                .send()
                .await
            {
                Ok(resp) => {
                    if !resp.status().is_success() {
                        let status = resp.status();
                        let body = resp.text().await.unwrap_or_default();
                        return Err(anyhow::anyhow!(
                            "Create session failed ({}): {}",
                            status,
                            body
                        ));
                    }
                    let body: Value = resp.json().await?;
                    let session_id = body["session_id"]
                        .as_str()
                        .ok_or_else(|| anyhow::anyhow!("No session_id in response"))?
                        .to_string();
                    let profile = body["profile"].clone();
                    return Ok((session_id, profile));
                }
                Err(err) => {
                    last_err = Some(err);
                    if attempt < 3 {
                        tokio::time::sleep(Duration::from_millis(500)).await;
                    }
                }
            }
        }

        Err(anyhow::anyhow!(
            "Gagal menghubungkan ke sidecar session: {}",
            last_err.map(|e| e.to_string()).unwrap_or_default()
        ))
    }

    /// Execute code in persistent kernel session
    pub(crate) async fn execute_in_session(
        &self,
        session_id: &str,
        code: &str,
        step_type: Option<&str>,
        context: Option<&SidecarContext>,
    ) -> anyhow::Result<Value> {
        self.ensure_alive().await?;

        let url = format!("{}/session/{}/execute", self.base_url, session_id);
        let client = if step_type.is_some_and(is_training_step_type) {
            &self.training_client
        } else {
            &self.client
        };
        let resp = with_context(client.post(&url), context)
            .json(&serde_json::json!({ "code": code, "step_type": step_type }))
            .send()
            .await?;
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(anyhow::anyhow!(
                "Session execute failed ({}): {}",
                status,
                body
            ));
        }
        let body: Value = resp.json().await?;
        Ok(body)
    }

    pub(crate) async fn get_session_replay_manifest(&self, session_id: &str) -> anyhow::Result<Value> {
        self.ensure_alive().await?;
        let url = format!("{}/session/{}/replay-manifest", self.base_url, session_id);
        let response = self.client.get(&url).send().await?;
        if !response.status().is_success() {
            let status = response.status();
            return Err(anyhow::anyhow!("Replay manifest failed ({status}): {}", response.text().await?));
        }
        Ok(response.json().await?)
    }

    pub(crate) async fn replay_session_manifest(&self, session_id: &str, manifest: &Value) -> anyhow::Result<Value> {
        self.ensure_alive().await?;
        let url = format!("{}/session/{}/replay", self.base_url, session_id);
        let response = self.client.post(&url).json(&serde_json::json!({ "manifest": manifest })).send().await?;
        if !response.status().is_success() {
            let status = response.status();
            return Err(anyhow::anyhow!("Replay failed ({status}): {}", response.text().await?));
        }
        Ok(response.json().await?)
    }

    /// Get realtime DataFrame preview from active kernel session
    pub(crate) async fn get_session_preview(
        &self,
        session_id: &str,
        limit: Option<usize>,
        offset: Option<usize>,
    ) -> anyhow::Result<Value> {
        let limit_val = limit.unwrap_or(10);
        let offset_val = offset.unwrap_or(0);
        let url = format!(
            "{}/session/{}/preview?limit={}&offset={}",
            self.base_url, session_id, limit_val, offset_val
        );
        let resp = self.client.get(&url).send().await?;
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(anyhow::anyhow!("Get preview failed ({}): {}", status, body));
        }
        let body: Value = resp.json().await?;
        Ok(body)
    }

    /// Read preview rows directly from a CSV file path
    pub(crate) async fn preview_file(
        &self,
        csv_path: &str,
        limit: Option<usize>,
        offset: Option<usize>,
    ) -> anyhow::Result<Value> {
        let limit_val = limit.unwrap_or(500);
        let offset_val = offset.unwrap_or(0);
        let url = format!("{}/profile/preview", self.base_url);
        let payload = serde_json::json!({
            "csv_path": csv_path,
            "limit": limit_val,
            "offset": offset_val,
        });
        let resp = self.client.post(&url).json(&payload).send().await?;
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(anyhow::anyhow!("Preview file failed ({}): {}", status, body));
        }
        let body: Value = resp.json().await?;
        Ok(body)
    }

    /// Export DataFrame to CSV on-demand
    pub(crate) async fn export_session_csv(&self, session_id: &str) -> anyhow::Result<String> {
        let url = format!("{}/session/{}/export", self.base_url, session_id);
        let resp = self.client.post(&url).send().await?;
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(anyhow::anyhow!(
                "Session export failed ({}): {}",
                status,
                body
            ));
        }
        let body: Value = resp.json().await?;
        let csv_path = body["csv_path"]
            .as_str()
            .ok_or_else(|| anyhow::anyhow!("No csv_path in response"))?
            .to_string();
        Ok(csv_path)
    }

    /// End session and cleanup memory
    pub(crate) async fn end_session(&self, session_id: &str) -> anyhow::Result<()> {
        let url = format!("{}/session/{}", self.base_url, session_id);
        let resp = self.client.delete(&url).send().await?;
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(anyhow::anyhow!("End session failed ({}): {}", status, body));
        }
        Ok(())
    }

    /// Train ML model using sidecar trainer service
    pub(crate) async fn train_model(
        &self,
        csv_path: Option<&str>,
        target_column: &str,
        task_type: &str,
        algorithm: &str,
        hyperparameters: Option<Value>,
        train_ratio: Option<f64>,
        random_state: Option<u64>,
        cv_folds: Option<u64>,
        candidates: Option<Vec<String>>,
        text_columns: Option<&[String]>,
    ) -> Result<Value, String> {
        self.ensure_alive()
            .await
            .map_err(|e| format!("Sidecar unavailable: {}", e))?;

        let url = format!("{}/trainer/train", self.base_url);
        let mut payload = serde_json::json!({
            "csv_path": csv_path,
            "target_column": target_column,
            "task_type": task_type,
            "algorithm": algorithm,
            "candidates": candidates,
            "hyperparameters": hyperparameters.unwrap_or_else(|| serde_json::json!({})),
            "train_ratio": train_ratio.unwrap_or(0.8),
            "random_state": random_state.unwrap_or(42),
            "cv_folds": cv_folds.unwrap_or(5),
        });
        if let Some(cols) = text_columns {
            if !cols.is_empty() {
                payload["text_columns"] = serde_json::json!(cols);
            }
        }

        let resp = self
            .training_client
            .post(&url)
            .json(&payload)
            .send()
            .await
            .map_err(|e| format!("HTTP request failed: {}", e))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(format!("Model training failed ({}): {}", status, body));
        }

        let body: Value = resp
            .json()
            .await
            .map_err(|e| format!("Failed to parse training response: {}", e))?;

        Ok(body)
    }

    /// List installed Python packages and check required dependencies
    pub(crate) async fn list_packages<T: serde::de::DeserializeOwned>(&self) -> Result<T, String> {
        self.ensure_alive()
            .await
            .map_err(|e| format!("Sidecar unavailable: {}", e))?;

        let url = format!("{}/packages/list", self.base_url);
        let resp = self
            .client
            .post(&url)
            .send()
            .await
            .map_err(|e| format!("HTTP request failed: {}", e))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(format!("Package listing failed ({}): {}", status, body));
        }

        let body: T = resp
            .json()
            .await
            .map_err(|e| format!("Failed to parse package listing response: {}", e))?;

        Ok(body)
    }

    /// Install a Python package via pip
    pub(crate) async fn install_package<T: serde::de::DeserializeOwned>(
        &self,
        package_name: &str,
    ) -> Result<T, String> {
        self.ensure_alive()
            .await
            .map_err(|e| format!("Sidecar unavailable: {}", e))?;

        let url = format!("{}/packages/install", self.base_url);
        let resp = self
            .client
            .post(&url)
            .json(&serde_json::json!({ "package_name": package_name }))
            .send()
            .await
            .map_err(|e| format!("HTTP request failed: {}", e))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(format!("Package install failed ({}): {}", status, body));
        }

        let body: T = resp
            .json()
            .await
            .map_err(|e| format!("Failed to parse install response: {}", e))?;

        Ok(body)
    }

    /// Uninstall a Python package via pip
    pub(crate) async fn uninstall_package<T: serde::de::DeserializeOwned>(
        &self,
        package_name: &str,
    ) -> Result<T, String> {
        self.ensure_alive()
            .await
            .map_err(|e| format!("Sidecar unavailable: {}", e))?;

        let url = format!("{}/packages/uninstall", self.base_url);
        let resp = self
            .client
            .post(&url)
            .json(&serde_json::json!({ "package_name": package_name }))
            .send()
            .await
            .map_err(|e| format!("HTTP request failed: {}", e))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(format!("Package uninstall failed ({}): {}", status, body));
        }

        let body: T = resp
            .json()
            .await
            .map_err(|e| format!("Failed to parse uninstall response: {}", e))?;

        Ok(body)
    }
}

#[cfg(test)]
mod correlation_tests {
    use super::*;

    #[test]
    fn training_http_timeout_exceeds_python_training_timeout() {
        let client = PythonSidecarClient::new("http://127.0.0.1:47821");
        assert!(client.training_timeout() > Duration::from_secs(DEFAULT_TRAINING_TIMEOUT_SECONDS));
        assert_eq!(
            client.training_timeout(),
            Duration::from_secs(DEFAULT_TRAINING_TIMEOUT_SECONDS + TRAINING_TIMEOUT_MARGIN_SECONDS)
        );
        assert!(TRAINING_TIMEOUT_MARGIN_SECONDS >= 120);
        assert!(INTERRUPT_CLIENT_TIMEOUT_SECONDS >= 120);
    }

    #[test]
    fn training_timeout_env_parsing_falls_back_and_scales_the_client_timeout() {
        assert_eq!(parse_training_timeout(Some("420")), 420);
        assert_eq!(parse_training_timeout(Some("  75 ")), 75);
        assert_eq!(parse_training_timeout(Some("0")), DEFAULT_TRAINING_TIMEOUT_SECONDS);
        assert_eq!(parse_training_timeout(Some("invalid")), DEFAULT_TRAINING_TIMEOUT_SECONDS);
        assert_eq!(parse_training_timeout(None), DEFAULT_TRAINING_TIMEOUT_SECONDS);
        assert!(parse_training_timeout(Some("420")) + TRAINING_TIMEOUT_MARGIN_SECONDS > 420);
    }

    #[tokio::test]
    async fn connection_refused_is_transport_not_rejection() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        drop(listener);
        let client = PythonSidecarClient::new(&format!("http://{addr}"));
        let outcome = client
            .validate_script_outcome("", "x = 1", Some("training"))
            .await;
        assert!(matches!(outcome, ScriptValidation::Transport(_)), "{outcome:?}");
    }

    #[test]
    fn context_headers_are_optional_and_identify_the_attempt() {
        let client = Client::new();
        let context = SidecarContext { request_id: uuid::Uuid::new_v4(), execution_id: uuid::Uuid::new_v4() };
        let request = with_context(client.get("http://localhost"), Some(&context)).build().unwrap();
        assert_eq!(request.headers()["X-Request-Id"], context.request_id.to_string());
        assert_eq!(request.headers()["X-Execution-Id"], context.execution_id.to_string());
        let request = with_context(client.get("http://localhost"), None).build().unwrap();
        assert!(!request.headers().contains_key("X-Request-Id"));
        assert!(!request.headers().contains_key("X-Execution-Id"));
    }
}
