// filepath: src-tauri/src/workspace/session.rs
//
// Deep module: encapsulates all mutable session state behind a small interface.
// Commands call these methods instead of manually locking individual mutexes.

use std::sync::Mutex;
use crate::ai::dataset_access::DATASET_ACCESS_MODE_REQUIRED;
use crate::ai::DatasetAccessMode;
use crate::models::{ColumnAdvisorResult, DatasetProfile, ObjectiveSpec, SessionInfo, TokenUsage};

/// Internal mutable state for the current workspace session.
/// All fields are private — access only through `WorkspaceSession` methods.
#[derive(Clone)]
struct SessionState {
    source_csv: Option<String>,
    current_csv: Option<String>,
    python_session_id: Option<String>,
    dataset_profile: Option<DatasetProfile>,
    current_session: Option<SessionInfo>,
    target_column: Option<String>,
    objective_spec: Option<ObjectiveSpec>,
    last_training_result: Option<serde_json::Value>,
    token_usage: TokenUsage,
    column_advisor: Option<Vec<ColumnAdvisorResult>>,
    dataset_access_mode: Option<DatasetAccessMode>,
    available_libraries: Option<String>,
    /// Sesi + sidik isi evaluasi terakhir yang sudah dicatat (`TICK-939`).
    evaluation_recorded: Option<(String, u64)>,
}

/// Deep domain kernel that owns all mutable session state.
/// Centralizes mutex locking, poison recovery, and state invariants.
#[derive(Clone)]
pub struct WorkspaceSession {
    state: std::sync::Arc<Mutex<SessionState>>,
}

impl WorkspaceSession {
    pub(crate) fn new() -> Self {
        Self {
            state: std::sync::Arc::new(Mutex::new(SessionState {
                source_csv: None,
                current_csv: None,
                python_session_id: None,
                dataset_profile: None,
                current_session: None,
                target_column: None,
                objective_spec: None,
                last_training_result: None,
                token_usage: TokenUsage::default(),
                column_advisor: None,
                dataset_access_mode: None,
                available_libraries: None,
                evaluation_recorded: None,
            })),
        }
    }

    // ── Helpers ───────────────────────────────────────────────

    /// Centralized lock acquisition with poison recovery.
    fn with_state<F, R>(&self, f: F) -> Result<R, String>
    where
        F: FnOnce(&mut SessionState) -> R,
    {
        let mut guard = self.state.lock()
            .map_err(|e| format!("Session state lock error: {}", e))?;
        Ok(f(&mut guard))
    }

    // ── CSV Path ─────────────────────────────────────────────

    #[allow(dead_code)]
    pub(crate) fn set_csv_path(&self, path: String) -> Result<(), String> {
        self.with_state(|s| { s.current_csv = Some(path); })
    }

    pub(crate) fn get_csv_path(&self) -> Result<Option<String>, String> {
        self.with_state(|s| s.current_csv.clone())
    }

    pub(crate) fn require_csv_path(&self) -> Result<String, String> {
        self.get_csv_path()?
            .ok_or_else(|| "Belum ada CSV yang diload".to_string())
    }

    // ── Python Session ID ────────────────────────────────────

    pub(crate) fn replace_rerun_kernel(&self, sid: String) -> Result<(), String> {
        self.with_state(|s| {
            s.python_session_id = Some(sid);
            s.last_training_result = None;
            s.current_csv = s.source_csv.clone();
            // Rerun adalah eksekusi baru: bila skor & token kebetulan identik,
            // hasilnya tetap harus tercatat.
            s.evaluation_recorded = None;
        })
    }

    #[allow(dead_code)]
    pub(crate) fn set_python_session_id(&self, sid: Option<String>) -> Result<(), String> {
        self.with_state(|s| { s.python_session_id = sid; })
    }

    pub(crate) fn get_python_session_id(&self) -> Result<Option<String>, String> {
        self.with_state(|s| s.python_session_id.clone())
    }

    /// Take the python session id (sets it to None and returns the old value).
    pub(crate) fn take_python_session_id(&self) -> Result<Option<String>, String> {
        self.with_state(|s| s.python_session_id.take())
    }

    // ── Dataset Profile ──────────────────────────────────────

    #[allow(dead_code)]
    pub(crate) fn set_dataset_profile(&self, profile: Option<DatasetProfile>) -> Result<(), String> {
        self.with_state(|s| { s.dataset_profile = profile; })
    }

    pub(crate) fn get_dataset_profile(&self) -> Result<Option<DatasetProfile>, String> {
        self.with_state(|s| s.dataset_profile.clone())
    }

    pub(crate) fn require_dataset_profile(&self) -> Result<DatasetProfile, String> {
        self.get_dataset_profile()?
            .ok_or_else(|| "Belum ada dataset yang diupload".to_string())
    }

    // ── Dataset Access Mode ──────────────────────────────────

    pub(crate) fn get_dataset_access_mode(&self) -> Result<Option<DatasetAccessMode>, String> {
        self.with_state(|s| s.dataset_access_mode)
    }

    pub(crate) fn set_dataset_access_mode(
        &self,
        mode: Option<DatasetAccessMode>,
    ) -> Result<(), String> {
        self.with_state(|s| s.dataset_access_mode = mode)
    }

    /// Every dataset-based AI command must pass through this before its first AI call.
    pub(crate) fn require_dataset_access_mode(&self) -> Result<DatasetAccessMode, String> {
        self.get_dataset_access_mode()?
            .ok_or_else(|| DATASET_ACCESS_MODE_REQUIRED.to_string())
    }

    // ── Current Session ──────────────────────────────────────

    #[allow(dead_code)]
    pub(crate) fn set_current_session(&self, session: Option<SessionInfo>) -> Result<(), String> {
        self.with_state(|s| { s.current_session = session; })
    }

    pub(crate) fn get_current_session(&self) -> Result<Option<SessionInfo>, String> {
        self.with_state(|s| s.current_session.clone())
    }

    // ── Token Usage ──────────────────────────────────────────

    pub(crate) fn get_token_usage(&self) -> Result<TokenUsage, String> {
        self.with_state(|s| s.token_usage.clone())
    }

    pub(crate) fn reset_token_usage(&self) -> Result<TokenUsage, String> {
        self.with_state(|s| {
            s.token_usage.reset();
            s.token_usage.clone()
        })
    }

    pub(crate) fn add_token_usage(&self, prompt: u64, completion: u64) -> Result<TokenUsage, String> {
        self.with_state(|s| {
            s.token_usage.add(prompt, completion);
            s.token_usage.clone()
        })
    }

    pub(crate) fn track_usage_and_emit(
        &self,
        app: &tauri::AppHandle,
        prompt: u64,
        completion: u64,
    ) -> TokenUsage {
        use tauri::Emitter;
        // Best-effort: if lock fails, return default rather than crashing a command
        let usage = self.add_token_usage(prompt, completion)
            .unwrap_or_default();
        let _ = app.emit("token-usage-updated", &usage);
        usage
    }

    // ── Column Advisor ───────────────────────────────────────

    pub(crate) fn set_column_advisor(&self, results: Vec<ColumnAdvisorResult>) -> Result<(), String> {
        self.with_state(|s| {
            s.column_advisor = Some(results);
        })
    }

    pub(crate) fn get_column_advisor(&self) -> Result<Option<Vec<ColumnAdvisorResult>>, String> {
        self.with_state(|s| s.column_advisor.clone())
    }

    /// Returns existing column advisor results, or fetches them lazily from sidecar.
    /// If sidecar analysis fails, falls back to minimal recommendations from DatasetProfile.
    pub(crate) async fn ensure_column_advisor(
        &self,
        sidecar: &crate::sidecar::client::PythonSidecarClient,
        target_col: Option<&str>,
        profile: &DatasetProfile,
    ) -> Result<Vec<ColumnAdvisorResult>, String> {
        if let Ok(Some(existing)) = self.get_column_advisor() {
            if !existing.is_empty() {
                return Ok(existing);
            }
        }

        if let Ok(csv_path) = self.require_csv_path() {
            if let Ok(advisor_results) = sidecar.call_column_advisor(&csv_path, target_col).await {
                if !advisor_results.is_empty() {
                    let _ = self.set_column_advisor(advisor_results.clone());
                    return Ok(advisor_results);
                }
            }
        }

        let fallback = self.build_fallback_column_advisor(profile, target_col);
        let _ = self.set_column_advisor(fallback.clone());
        Ok(fallback)
    }

    /// Generates safe default column advisor recommendations from DatasetProfile metadata.
    pub(crate) fn build_fallback_column_advisor(
        &self,
        profile: &DatasetProfile,
        target_col: Option<&str>,
    ) -> Vec<ColumnAdvisorResult> {
        let mut results = Vec::new();
        let total_rows = profile.shape.first().copied().unwrap_or(0);

        for col in &profile.columns {
            if let Some(target) = target_col {
                if col == target {
                    continue;
                }
            }

            let is_numeric = profile.numeric_cols.contains(col);
            let is_text = profile.text_cols.contains(col);
            let null_count = profile
                .missing_values
                .get(col)
                .and_then(|v| v.as_i64())
                .unwrap_or(0);
            let missing_ratio = profile
                .missing_ratio
                .get(col)
                .and_then(|v| v.as_f64())
                .unwrap_or_else(|| {
                    if total_rows > 0 {
                        null_count as f64 / total_rows as f64
                    } else {
                        0.0
                    }
                });

            if is_numeric {
                let (recommended_imputer, imputer_reason) = if missing_ratio == 0.0 {
                    (None, Some("No missing values".to_string()))
                } else if missing_ratio <= 0.40 {
                    (
                        Some("median".to_string()),
                        Some("Fallback default median imputation".to_string()),
                    )
                } else {
                    (
                        Some("drop_column_or_indicator".to_string()),
                        Some("High missing ratio".to_string()),
                    )
                };

                results.push(ColumnAdvisorResult {
                    column: col.clone(),
                    dtype: "numeric".to_string(),
                    null_count,
                    missing_ratio,
                    mean: Some(0.0),
                    median: Some(0.0),
                    std: Some(0.0),
                    min: Some(0.0),
                    max: Some(0.0),
                    range: Some(0.0),
                    skewness: Some(0.0),
                    outlier_ratio: Some(0.0),
                    distribution: Some("normal".to_string()),
                    recommended_scaler: Some("StandardScaler".to_string()),
                    scaler_reason: Some("Fallback default standard scaling".to_string()),
                    needs_outlier_removal: Some(false),
                    outlier_reason: Some("Fallback low outlier ratio".to_string()),
                    cardinality: None,
                    top_values: None,
                    has_high_cardinality: None,
                    recommended_encoder: None,
                    encoder_reason: None,
                    avg_chars: None,
                    avg_words: None,
                    unique_ratio: None,
                    empty_ratio: None,
                    recommended_imputer,
                    imputer_reason,
                });
            } else if is_text {
                let (recommended_imputer, imputer_reason) = if missing_ratio == 0.0 {
                    (None, Some("No missing values".to_string()))
                } else {
                    (
                        Some("constant_empty".to_string()),
                        Some("Missing values in free-text column".to_string()),
                    )
                };

                results.push(ColumnAdvisorResult {
                    column: col.clone(),
                    dtype: "text".to_string(),
                    null_count,
                    missing_ratio,
                    mean: None,
                    median: None,
                    std: None,
                    min: None,
                    max: None,
                    range: None,
                    skewness: None,
                    outlier_ratio: None,
                    distribution: None,
                    recommended_scaler: None,
                    scaler_reason: None,
                    needs_outlier_removal: None,
                    outlier_reason: None,
                    cardinality: None,
                    top_values: None,
                    has_high_cardinality: None,
                    recommended_encoder: None,
                    encoder_reason: None,
                    avg_chars: None,
                    avg_words: None,
                    unique_ratio: None,
                    empty_ratio: None,
                    recommended_imputer,
                    imputer_reason,
                });
            } else {
                let cardinality = profile
                    .unique_counts
                    .get(col)
                    .and_then(|v| v.as_i64())
                    .unwrap_or(0);
                let (recommended_imputer, imputer_reason) = if missing_ratio == 0.0 {
                    (None, Some("No missing values".to_string()))
                } else if missing_ratio <= 0.40 {
                    (
                        Some("most_frequent".to_string()),
                        Some("Fallback default mode imputation".to_string()),
                    )
                } else {
                    (
                        Some("constant_Missing".to_string()),
                        Some("High missing ratio".to_string()),
                    )
                };

                let (recommended_encoder, encoder_reason) = if cardinality <= 10 {
                    (
                        Some("OneHotEncoder".to_string()),
                        Some("Low cardinality, one-hot safe".to_string()),
                    )
                } else if target_col.is_some() {
                    (
                        Some("TargetEncoder".to_string()),
                        Some("High cardinality, target-based encoding".to_string()),
                    )
                } else {
                    (
                        Some("FrequencyEncoder".to_string()),
                        Some("High cardinality, frequency encoding".to_string()),
                    )
                };

                results.push(ColumnAdvisorResult {
                    column: col.clone(),
                    dtype: "categorical".to_string(),
                    null_count,
                    missing_ratio,
                    mean: None,
                    median: None,
                    std: None,
                    min: None,
                    max: None,
                    range: None,
                    skewness: None,
                    outlier_ratio: None,
                    distribution: None,
                    recommended_scaler: None,
                    scaler_reason: None,
                    needs_outlier_removal: None,
                    outlier_reason: None,
                    cardinality: Some(cardinality),
                    top_values: None,
                    has_high_cardinality: Some(cardinality > 10),
                    recommended_encoder,
                    encoder_reason,
                    avg_chars: None,
                    avg_words: None,
                    unique_ratio: None,
                    empty_ratio: None,
                    recommended_imputer,
                    imputer_reason,
                });
            }
        }

        results
    }

    // ── Available Libraries (prompt hint cache) ──────────────

    pub(crate) fn get_available_libraries(&self) -> Result<Option<String>, String> {
        self.with_state(|s| s.available_libraries.clone())
    }

    pub(crate) fn set_available_libraries(&self, text: String) -> Result<(), String> {
        self.with_state(|s| s.available_libraries = Some(text))
    }

    pub(crate) fn clear_available_libraries(&self) -> Result<(), String> {
        self.with_state(|s| s.available_libraries = None)
    }

    // ── Composite: Store upload state ────────────────────────

    #[cfg(test)]
    pub(crate) fn store_upload(
        &self,
        csv_path: String,
        python_sid: Option<String>,
        profile: DatasetProfile,
        session: SessionInfo,
    ) -> Result<(), String> {
        self.restore_import(csv_path, python_sid, Some(profile), session, None)
    }

    /// Makes a restored project inspectable even if a fresh Python kernel
    /// cannot be bootstrapped. A later recovery may fill in its profile.
    pub(crate) fn restore_import(
        &self,
        csv_path: String,
        python_sid: Option<String>,
        profile: Option<DatasetProfile>,
        session: SessionInfo,
        dataset_access_mode: Option<DatasetAccessMode>,
    ) -> Result<(), String> {
        self.with_state(|s| {
            s.source_csv = Some(csv_path.clone());
            s.current_csv = Some(csv_path);
            s.python_session_id = python_sid;
            s.dataset_profile = profile;
            s.current_session = Some(session);
            s.column_advisor = None;
            s.objective_spec = None;
            s.target_column = None;
            s.last_training_result = None;
            s.dataset_access_mode = dataset_access_mode;
            s.available_libraries = None;
            s.evaluation_recorded = None;
        })
    }

    // ── Composite: Update after step execution ───────────────

    /// Atomically updates profile and csv path after a successful step execution.
    pub(crate) fn update_after_step(
        &self,
        new_profile: Option<DatasetProfile>,
        new_csv_path: Option<String>,
    ) -> Result<(), String> {
        self.with_state(|s| {
            if let Some(profile) = new_profile {
                s.dataset_profile = Some(profile);
            }
            if let Some(csv) = new_csv_path {
                s.current_csv = Some(csv);
            }
        })
    }

    // ── Composite: Get or create session ─────────────────────

    /// Returns the active session, or creates a new one from current CSV state.
    /// If created, also persists to DB via the provided closure.
    pub(crate) fn get_or_create_session<F>(
        &self,
        create_fn: F,
    ) -> Result<SessionInfo, String>
    where
        F: FnOnce(&str) -> Result<SessionInfo, String>, // receives csv_path
    {
        let mut guard = self.state.lock()
            .map_err(|e| format!("Session state lock error: {}", e))?;

        if let Some(ref session) = guard.current_session {
            return Ok(session.clone());
        }

        let csv_path = guard.current_csv.clone()
            .ok_or_else(|| "Upload CSV terlebih dahulu sebelum menambah step".to_string())?;

        let session = create_fn(&csv_path)?;
        guard.current_session = Some(session.clone());
        Ok(session)
    }

    // ── Training Result ───────────────────────────────────────

    pub(crate) fn set_last_training_result(&self, result: serde_json::Value) -> Result<(), String> {
        self.with_state(|s| {
            s.last_training_result = Some(result);
        })
    }

    pub(crate) fn get_last_training_result(&self) -> Result<Option<serde_json::Value>, String> {
        self.with_state(|s| s.last_training_result.clone())
    }

    // ── Evaluation record guard ──────────────────────────────

    /// `true` bila record evaluasi dengan sidik isi identik sudah tertulis untuk
    /// sesi ini. Hanya baca; penandaan terjadi setelah write DB sukses.
    pub(crate) fn is_evaluation_recorded(
        &self,
        session_id: &str,
        fingerprint: u64,
    ) -> Result<bool, String> {
        self.with_state(|state| match &state.evaluation_recorded {
            Some((recorded_session, recorded)) => {
                recorded_session == session_id && *recorded == fingerprint
            }
            None => false,
        })
    }

    /// Menandai evaluasi sesi sebagai tercatat. Dipanggil hanya setelah
    /// `experience_evaluations` dan `episodic_memory` berhasil ditulis, sehingga
    /// kegagalan write tetap dapat dicoba ulang.
    pub(crate) fn mark_evaluation_recorded(
        &self,
        session_id: &str,
        fingerprint: u64,
    ) -> Result<(), String> {
        self.with_state(|state| {
            state.evaluation_recorded = Some((session_id.to_string(), fingerprint));
        })
    }

    // ── Target Column ────────────────────────────────────────

    pub(crate) fn set_target_column(&self, col: String) -> Result<(), String> {
        self.with_state(|s| {
            s.target_column = Some(col);
        })
    }

    pub(crate) fn set_problem_type(&self, problem_type: String) -> Result<(), String> {
        self.with_state(|s| {
            if let Some(ref mut prof) = s.dataset_profile {
                prof.problem_type = Some(problem_type);
            }
        })
    }

    pub(crate) fn get_target_column(&self) -> Result<Option<String>, String> {
        self.with_state(|s| s.target_column.clone())
    }

    /// Generates the standard load_data Python script for the primary CSV.
    pub(crate) fn build_load_data_script(&self) -> Result<String, String> {
        let csv_path = self.require_csv_path()?.replace('\\', "/");
        Ok(format!(
            "import pandas as pd\n\ndf = pd.read_csv(r\"{}\")\nprint(f\"Dataset berhasil di-load: {{df.shape[0]}} baris, {{df.shape[1]}} kolom\")",
            csv_path
        ))
    }

    // ── Objective Spec ───────────────────────────────────────

    pub(crate) fn set_objective_spec(&self, spec: ObjectiveSpec) -> Result<(), String> {
        self.with_state(|s| {
            s.objective_spec = Some(spec);
        })
    }

    pub(crate) fn get_objective_spec(&self) -> Result<Option<ObjectiveSpec>, String> {
        self.with_state(|s| s.objective_spec.clone())
    }

    pub(crate) fn require_source_csv(&self) -> Result<String, String> {
        self.with_state(|s| s.source_csv.clone())?
            .ok_or_else(|| "Dataset sumber tidak tersedia. Buka kembali proyek.".to_string())
    }

    pub(crate) fn detached(&self) -> Result<Self, String> {
        let snapshot = self.with_state(|s| s.clone())?;
        Ok(Self { state: std::sync::Arc::new(Mutex::new(snapshot)) })
    }

    /// Commit persistence while both session snapshots are locked. No fallible
    /// operation remains after persistence succeeds.
    pub(crate) fn commit_prepared<F>(&self, prepared: &Self, persist: F) -> Result<(), String>
    where F: FnOnce() -> Result<(), String> {
        let mut next = prepared.state.lock().map_err(|e| e.to_string())?.clone();
        next.last_training_result = None;
        let mut active = self.state.lock().map_err(|e| e.to_string())?;
        persist()?;
        *active = next;
        Ok(())
    }

    // ── Reset ────────────────────────────────────────────────

    /// Clears all session state (useful when ending a session).
    #[allow(dead_code)]
    pub(crate) fn reset(&self) -> Result<(), String> {
        self.with_state(|s| {
            s.source_csv = None;
            s.current_csv = None;
            s.python_session_id = None;
            s.dataset_profile = None;
            s.current_session = None;
            s.target_column = None;
            s.objective_spec = None;
            s.last_training_result = None;
            s.token_usage.reset();
            s.column_advisor = None;
            s.dataset_access_mode = None;
            s.available_libraries = None;
            s.evaluation_recorded = None;
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Helper: build a minimal DatasetProfile for testing.
    fn fake_profile() -> DatasetProfile {
        DatasetProfile {
            shape: vec![100, 5],
            columns: vec!["a".into(), "b".into()],
            dtypes: serde_json::json!({"a": "int64", "b": "float64"}),
            missing_values: serde_json::json!({"a": 0, "b": 2}),
            missing_ratio: serde_json::json!({"a": 0.0, "b": 0.02}),
            numeric_cols: vec!["a".into(), "b".into()],
            categorical_cols: vec![],
            text_cols: vec![],
            unique_counts: serde_json::json!({"a": 100, "b": 98}),
            sample: serde_json::json!([{"a": "1", "b": "2.0"}]),
            problem_type: Some("classification".into()),
            target_candidates: vec!["b".into()],
        }
    }

    fn fake_session() -> SessionInfo {
        SessionInfo {
            id: "sess-001".into(),
            dataset_name: "test.csv".into(),
        }
    }

    // ── Token Usage ──────────────────────────────────────

    #[test]
    fn get_token_usage_starts_at_zero() {
        let ws = WorkspaceSession::new();
        let usage = ws.get_token_usage().unwrap();
        assert_eq!(usage.prompt_tokens, 0);
        assert_eq!(usage.completion_tokens, 0);
        assert_eq!(usage.total_tokens, 0);
    }

    #[test]
    fn add_token_usage_accumulates() {
        let ws = WorkspaceSession::new();
        ws.add_token_usage(100, 50).unwrap();
        ws.add_token_usage(200, 100).unwrap();
        let usage = ws.get_token_usage().unwrap();
        assert_eq!(usage.prompt_tokens, 300);
        assert_eq!(usage.completion_tokens, 150);
        assert_eq!(usage.total_tokens, 450);
    }

    #[test]
    fn reset_token_usage_clears() {
        let ws = WorkspaceSession::new();
        ws.add_token_usage(100, 50).unwrap();
        let usage = ws.reset_token_usage().unwrap();
        assert_eq!(usage.prompt_tokens, 0);
        assert_eq!(usage.total_tokens, 0);
    }

    // ── CSV Path ─────────────────────────────────────────

    #[test]
    fn require_csv_path_errors_when_empty() {
        let ws = WorkspaceSession::new();
        assert!(ws.require_csv_path().is_err());
    }

    #[test]
    fn require_csv_path_returns_after_store_upload() {
        let ws = WorkspaceSession::new();
        ws.store_upload("data.csv".into(), None, fake_profile(), fake_session()).unwrap();
        assert_eq!(ws.require_csv_path().unwrap(), "data.csv");
    }

    // ── Dataset Profile ──────────────────────────────────

    #[test]
    fn require_dataset_profile_errors_when_empty() {
        let ws = WorkspaceSession::new();
        assert!(ws.require_dataset_profile().is_err());
    }

    #[test]
    fn require_dataset_profile_returns_after_store_upload() {
        let ws = WorkspaceSession::new();
        ws.store_upload("d.csv".into(), None, fake_profile(), fake_session()).unwrap();
        let prof = ws.require_dataset_profile().unwrap();
        assert_eq!(prof.shape, vec![100, 5]);
    }

    // ── Python Session ID ────────────────────────────────

    #[test]
    fn python_session_id_starts_none() {
        let ws = WorkspaceSession::new();
        assert!(ws.get_python_session_id().unwrap().is_none());
    }

    #[test]
    fn take_python_session_id_returns_and_clears() {
        let ws = WorkspaceSession::new();
        ws.store_upload("d.csv".into(), Some("sid-1".into()), fake_profile(), fake_session()).unwrap();
        let taken = ws.take_python_session_id().unwrap();
        assert_eq!(taken, Some("sid-1".into()));
        assert!(ws.get_python_session_id().unwrap().is_none());
    }

    // ── store_upload (atomic composite) ──────────────────

    #[test]
    fn store_upload_sets_all_fields_atomically() {
        let ws = WorkspaceSession::new();
        ws.store_upload(
            "iris.csv".into(),
            Some("py-123".into()),
            fake_profile(),
            fake_session(),
        ).unwrap();

        assert_eq!(ws.require_csv_path().unwrap(), "iris.csv");
        assert_eq!(ws.get_python_session_id().unwrap(), Some("py-123".into()));
        assert!(ws.require_dataset_profile().is_ok());
        assert!(ws.get_current_session().unwrap().is_some());
    }

    // ── update_after_step ────────────────────────────────

    #[test]
    fn update_after_step_updates_profile_and_csv() {
        let ws = WorkspaceSession::new();
        ws.store_upload("old.csv".into(), None, fake_profile(), fake_session()).unwrap();

        let mut new_prof = fake_profile();
        new_prof.shape = vec![90, 4];

        ws.update_after_step(Some(new_prof), Some("new_output.csv".into())).unwrap();

        assert_eq!(ws.require_csv_path().unwrap(), "new_output.csv");
        assert_eq!(ws.require_dataset_profile().unwrap().shape, vec![90, 4]);
    }

    #[test]
    fn update_after_step_with_none_keeps_existing() {
        let ws = WorkspaceSession::new();
        ws.store_upload("keep.csv".into(), None, fake_profile(), fake_session()).unwrap();

        ws.update_after_step(None, None).unwrap();

        assert_eq!(ws.require_csv_path().unwrap(), "keep.csv");
        assert_eq!(ws.require_dataset_profile().unwrap().shape, vec![100, 5]);
    }

    // ── get_or_create_session ────────────────────────────

    #[test]
    fn get_or_create_session_returns_existing() {
        let ws = WorkspaceSession::new();
        ws.store_upload("d.csv".into(), None, fake_profile(), fake_session()).unwrap();

        let session = ws.get_or_create_session(|_| {
            panic!("create_fn should not be called when session already exists");
        }).unwrap();

        assert_eq!(session.id, "sess-001");
    }

    #[test]
    fn get_or_create_session_creates_when_none() {
        let ws = WorkspaceSession::new();
        // Set CSV but no session
        ws.set_csv_path("data.csv".into()).unwrap();

        let session = ws.get_or_create_session(|csv_path| {
            assert_eq!(csv_path, "data.csv");
            Ok(SessionInfo {
                id: "new-sess".into(),
                dataset_name: "data.csv".into(),
            })
        }).unwrap();

        assert_eq!(session.id, "new-sess");
        // Subsequent calls should return the same session
        let again = ws.get_current_session().unwrap();
        assert_eq!(again.unwrap().id, "new-sess");
    }

    #[test]
    fn get_or_create_session_errors_without_csv() {
        let ws = WorkspaceSession::new();
        let result = ws.get_or_create_session(|_| Ok(fake_session()));
        assert!(result.is_err());
    }

    // ── reset ────────────────────────────────────────────

    #[test]
    fn reset_clears_everything() {
        let ws = WorkspaceSession::new();
        ws.store_upload("d.csv".into(), Some("sid".into()), fake_profile(), fake_session()).unwrap();
        ws.add_token_usage(100, 50).unwrap();


        ws.reset().unwrap();

        assert!(ws.get_csv_path().unwrap().is_none());
        assert!(ws.get_python_session_id().unwrap().is_none());
        assert!(ws.get_dataset_profile().unwrap().is_none());
        assert!(ws.get_current_session().unwrap().is_none());
        assert_eq!(ws.get_token_usage().unwrap().total_tokens, 0);
    }

    #[test]
    fn build_load_data_script_reads_only_primary_csv() {
        let ws = WorkspaceSession::new();
        ws.set_csv_path("C:\\data\\main.csv".into()).unwrap();

        let script = ws.build_load_data_script().unwrap();
        let reads: Vec<_> = script.lines().filter(|line| line.contains("pd.read_csv")).collect();
        assert_eq!(reads, ["df = pd.read_csv(r\"C:/data/main.csv\")"]);
    }

    #[test]
    fn test_build_fallback_column_advisor() {
        let ws = WorkspaceSession::new();
        let profile = fake_profile();
        let fallback = ws.build_fallback_column_advisor(&profile, Some("b"));

        // Column "b" is target column, should be excluded
        assert_eq!(fallback.len(), 1);
        let col_a = &fallback[0];
        assert_eq!(col_a.column, "a");
        assert_eq!(col_a.dtype, "numeric");
        assert_eq!(col_a.null_count, 0);
        assert_eq!(col_a.recommended_scaler.as_deref(), Some("StandardScaler"));
    }

    #[test]
    fn dataset_access_mode_starts_unset_and_requires_explicit_choice() {
        let ws = WorkspaceSession::new();
        assert_eq!(ws.get_dataset_access_mode().unwrap(), None);
        assert!(ws.require_dataset_access_mode().is_err());
    }

    #[test]
    fn store_upload_and_reset_clear_dataset_access_mode() {
        let ws = WorkspaceSession::new();
        ws.set_dataset_access_mode(Some(DatasetAccessMode::SampleData)).unwrap();
        ws.store_upload("d.csv".into(), None, fake_profile(), fake_session()).unwrap();
        assert_eq!(ws.get_dataset_access_mode().unwrap(), None);

        ws.set_dataset_access_mode(Some(DatasetAccessMode::StructureOnly)).unwrap();
        ws.reset().unwrap();
        assert_eq!(ws.get_dataset_access_mode().unwrap(), None);
    }

    #[test]
    fn restore_import_preserves_saved_dataset_access_mode() {
        let ws = WorkspaceSession::new();
        ws.restore_import(
            "d.csv".into(),
            None,
            Some(fake_profile()),
            fake_session(),
            Some(DatasetAccessMode::SampleData),
        ).unwrap();
        assert_eq!(
            ws.require_dataset_access_mode().unwrap(),
            DatasetAccessMode::SampleData
        );
    }
}
