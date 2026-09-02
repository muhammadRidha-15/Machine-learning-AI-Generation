// filepath: src/ai/self_learning.rs
//! Self-Learning & Auto-Post-Mortem Engine (Phase 5).
//!
//! Modul ini mengelola:
//! 1. Diagnosis Otomatis Kegagalan Python Sidecar (Auto-Post-Mortem).
//! 2. Pencatatan Failure Memory & Pembuatan Draf Usulan Prompt Patch (Human-in-the-Loop).
//! 3. Penyimpanan Custom Step User ke Procedural Memory saat terjadi peningkatan performa.
//!
//! Seluruh panggilan AI pada modul ini mencatat penggunaan token secara presisi
//! menggunakan `track_usage_and_emit`.

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::ai::parser::extract_json;
use crate::ai::prompt_engine::render_prompt;
use crate::ai::router::TaskType;
use crate::db::Database;
use crate::models::{
    CreatePromptPatchInput, SaveCustomStepInput, SaveFailureInput,
};
use crate::state::AppState;

/// Hasil diagnosis AI atas kegagalan kode Python.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FailureDiagnosis {
    pub error_type: String,
    pub error_message: String,
    pub resolution: String,
    pub proposed_prompt_rule: Option<String>,
}

/// Menjalankan diagnosis otomatis saat eksekusi kode Python di sidecar mengalami eror.
///
/// **Alur:**
/// 1. Render system prompt `diagnose-failure.system.md`.
/// 2. Panggil AI Router untuk menganalisis traceback.
/// 3. Catat token usage via `state.session.track_usage_and_emit`.
/// 4. Simpan hasil ke `failure_memory`.
/// 5. Jika eror serupa telah berulang >= 2 kali, buat draf usulan `prompt_patches`.
pub async fn diagnose_execution_failure(
    app: &AppHandle,
    state: &AppState,
    step_type: &str,
    failed_script: &str,
    error_traceback: &str,
    session_id: Option<&str>,
) -> Result<FailureDiagnosis, String> {
    let system_prompt = match render_prompt("diagnose-failure.system.md", &[]) {
        Ok(prompt) => prompt,
        Err(_) => {
            // Fallback system prompt jika file prompt tidak terjangkau
            "Anda adalah Pakar Diagnosis Kode Python ML. Analisis traceback berikut dan berikan JSON {error_type, error_message, resolution, proposed_prompt_rule}.".to_string()
        }
    };

    let user_prompt = format!(
        "Langkah Pipeline: {}\n\n--- KODE PYTHON YANG GAGAL ---\n```python\n{}\n```\n\n--- TRACEBACK EROR ---\n{}",
        step_type, failed_script, error_traceback
    );

    // Panggil AI Router
    let router_res = {
        let router = state.ai_router.lock().map_err(|e| e.to_string())?.clone();
        router
            .route(TaskType::DataAnalysis, &user_prompt, &system_prompt)
            .await
            .map_err(|e| e.to_string())?
    };

    // Catat token usage secara terpusat & pancarkan event ke UI
    state.session.track_usage_and_emit(
        app,
        router_res.prompt_tokens,
        router_res.completion_tokens,
    );

    // Parsing JSON hasil diagnosis
    let diagnosis: FailureDiagnosis = extract_json(&router_res.content)?;

    // Simpan atau update di failure_memory
    let db = state.db.lock().map_err(|e| e.to_string())?;

    let failure_input = SaveFailureInput {
        session_id: session_id.map(|s| s.to_string()),
        step_type: step_type.to_string(),
        trigger_condition: None,
        failed_script: failed_script.to_string(),
        error_type: diagnosis.error_type.clone(),
        error_message: diagnosis.error_message.clone(),
        resolution: Some(diagnosis.resolution.clone()),
        dataset_profile: None,
    };

    db.save_or_increment_failure(&failure_input)
        .map_err(|e| format!("Gagal menyimpan failure memory: {}", e))?;

    // Periksa apakah kegagalan serupa sudah terjadi >= 2 kali
    let occurrence = db
        .get_failure_occurrence_count(step_type, &diagnosis.error_type)
        .unwrap_or(1);

    if occurrence >= 2 {
        if let Some(ref rule) = diagnosis.proposed_prompt_rule {
            if !rule.trim().is_empty() {
                let target_file = format!("ai-reference/prompts/run-step-{}.system.md", step_type);
                let reasoning = format!(
                    "Eror '{}' pada step '{}' telah terjadi {}x. Diusulkan penambahan aturan pencegahan.",
                    diagnosis.error_type, step_type, occurrence
                );

                let patch_input = CreatePromptPatchInput {
                    target_file,
                    patch_type: "rule_addition".to_string(),
                    reasoning,
                    original_snippet: None,
                    proposed_snippet: rule.clone(),
                };

                let _ = db.create_prompt_patch_if_not_pending(&patch_input);
            }
        }
    }

    Ok(diagnosis)
}

/// Menyimpan step kustom user ke `procedural_memory` jika menghasilkan skor yang positif/meningkat.
pub fn save_user_step_on_improvement(
    db: &Database,
    input: &SaveCustomStepInput,
) -> Result<Option<i64>, String> {
    // Hanya simpan jika skor meningkat (score_improvement > 0.0) atau step kustom eksplisit
    if input.score_improvement <= 0.0 && !input.is_user_created {
        return Ok(None);
    }

    let id = db
        .upsert_procedural_memory(input)
        .map_err(|e| format!("Gagal menyimpan procedural memory: {}", e))?;

    Ok(Some(id))
}

/// Helper eager save untuk custom step yang baru saja berhasil dieksekusi di card step.
pub fn record_custom_step_success(
    db: &Database,
    step_type: &str,
    step_name: &str,
    script: &str,
    reason: &str,
    session_id: &str,
) -> Result<i64, String> {
    let input = SaveCustomStepInput {
        step_type: step_type.to_string(),
        step_name: step_name.to_string(),
        python_script: script.to_string(),
        trigger_condition: reason.to_string(),
        dataset_pattern: None,
        score_improvement: 0.01,
        session_id: session_id.to_string(),
        is_user_created: true,
    };
    db.upsert_procedural_memory(&input)
        .map_err(|e| format!("Gagal menyimpan eager procedural memory: {}", e))
}

// ─── Unit Tests ───────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    fn open_test_db() -> Database {
        let db = Database::open(Path::new(":memory:")).unwrap();
        db.conn.execute_batch("PRAGMA foreign_keys = OFF;").unwrap();
        db
    }

    #[test]
    fn test_save_user_step_only_on_improvement() {
        let db = open_test_db();

        let input_negative = SaveCustomStepInput {
            step_type: "encoding".into(),
            step_name: "bad_step".into(),
            python_script: "pass".into(),
            trigger_condition: "".into(),
            dataset_pattern: None,
            score_improvement: -0.05,
            session_id: "s1".into(),
            is_user_created: false,
        };
        let res1 = save_user_step_on_improvement(&db, &input_negative).unwrap();
        assert!(res1.is_none(), "Step dengan skor turun tidak boleh disimpan");

        let input_user_custom = SaveCustomStepInput {
            step_type: "encoding".into(),
            step_name: "user_custom_step".into(),
            python_script: "df.drop_duplicates()".into(),
            trigger_condition: "has_duplicates".into(),
            dataset_pattern: None,
            score_improvement: 0.04,
            session_id: "s1".into(),
            is_user_created: true,
        };
        let res2 = save_user_step_on_improvement(&db, &input_user_custom).unwrap();
        assert!(res2.is_some(), "Custom step user dengan skor naik harus disimpan");
    }

    #[test]
    fn test_failure_occurrence_triggers_prompt_patch() {
        let db = open_test_db();

        let fail_input = SaveFailureInput {
            session_id: Some("s1".into()),
            step_type: "encoding".into(),
            trigger_condition: None,
            failed_script: "pd.get_dummies()".into(),
            error_type: "ValueError".into(),
            error_message: "High cardinality".into(),
            resolution: Some("Use target encoding".into()),
            dataset_profile: None,
        };

        // Simpan 2x kegagalan yang sama
        db.save_or_increment_failure(&fail_input).unwrap();
        db.save_or_increment_failure(&fail_input).unwrap();

        let count = db.get_failure_occurrence_count("encoding", "ValueError").unwrap();
        assert_eq!(count, 2);

        // Buat patch jika threshold >= 2 terpenuhi
        let patch_input = CreatePromptPatchInput {
            target_file: "ai-reference/prompts/run-step-encoding.system.md".into(),
            patch_type: "rule_addition".into(),
            reasoning: "Eror ValueError terjadi 2x".into(),
            original_snippet: None,
            proposed_snippet: "RULE: Gunakan TargetEncoding jika unique_counts > 50".into(),
        };

        let patch_id = db.create_prompt_patch_if_not_pending(&patch_input).unwrap();
        assert!(patch_id.is_some(), "Draf prompt patch harus dibuat saat terjadi kegagalan berulang");

        let pending = db.get_pending_prompt_patches().unwrap();
        assert_eq!(pending.len(), 1);
        assert_eq!(pending[0].proposed_snippet, "RULE: Gunakan TargetEncoding jika unique_counts > 50");
    }
}
