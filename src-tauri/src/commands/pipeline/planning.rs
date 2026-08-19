// filepath: src/commands/pipeline/planning.rs

use tauri::State;
use crate::state::AppState;
use crate::models::{PlannedStep, RawPlannedStep};
use crate::ai::preprocessing::read_preprocessing_guide;
use crate::ai::prompts::render_prompt;
use crate::ai::router::TaskType;
use crate::ai::skill::read_skill;
use crate::utils::json::extract_json;
use crate::utils::lock::LockExt;
use uuid::Uuid;

fn ensure_recommended_technique(step_type: &str, ai_value: Option<String>) -> Option<String> {
    if let Some(value) = ai_value.filter(|v| !v.trim().is_empty()) {
        return Some(value);
    }

    match step_type {
        "missing_values" => Some("median imputation".to_string()),
        "missing_numeric" => Some("median imputation".to_string()),
        "missing_categorical" => Some("mode imputation".to_string()),
        "drop_irrelevant" => Some("drop ID/constant/leakage columns".to_string()),
        "encoding" | "categorical_encoding" => Some("one-hot encoding".to_string()),
        "scaling" | "scaling_normalization" => Some("RobustScaler".to_string()),
        "outlier_removal" | "outlier" => Some("IQR method".to_string()),
        "feature_engineering" => Some("datetime/ratio/log-transform features".to_string()),
        "feature_selection" => Some("SelectKBest".to_string()),
        "dimensionality_reduction" => Some("PCA".to_string()),
        "class_balancing" => Some("class_weight balanced".to_string()),
        "data_splitting_leakage" | "train_test_split" => Some("train/test split with train-only fitting".to_string()),
        "datetime_text" => Some("datetime parts and TF-IDF/text length features".to_string()),
        _ => None,
    }
}

fn ensure_technique_reason(step_type: &str, ai_value: Option<String>) -> Option<String> {
    if let Some(value) = ai_value.filter(|v| !v.trim().is_empty()) {
        return Some(value);
    }

    match step_type {
        "missing_values" | "missing_numeric" => Some("Median stabil untuk data numerik dan tidak terlalu terpengaruh outlier.".to_string()),
        "missing_categorical" => Some("Mode cocok untuk mengisi kategori dengan nilai paling umum.".to_string()),
        "drop_irrelevant" => Some("Menghapus kolom ID, konstan, duplikat, atau leakage membuat fitur lebih bersih.".to_string()),
        "encoding" | "categorical_encoding" => Some("One-hot encoding menjaga kategori tanpa membuat urutan palsu.".to_string()),
        "scaling" | "scaling_normalization" => Some("RobustScaler lebih aman jika dataset mengandung outlier.".to_string()),
        "outlier_removal" | "outlier" => Some("IQR method sederhana dan efektif untuk mendeteksi nilai ekstrem.".to_string()),
        "feature_engineering" => Some("Feature engineering membuat sinyal baru dari kolom yang sudah ada tanpa mengubah target.".to_string()),
        "feature_selection" => Some("SelectKBest membantu memilih fitur paling informatif untuk model.".to_string()),
        "dimensionality_reduction" => Some("PCA membantu mengurangi fitur numerik berdimensi tinggi setelah scaling.".to_string()),
        "class_balancing" => Some("Class weight balanced aman sebagai langkah awal untuk target klasifikasi tidak seimbang.".to_string()),
        "data_splitting_leakage" | "train_test_split" => Some("Split dan train-only fitting mencegah data leakage saat evaluasi model.".to_string()),
        "datetime_text" => Some("Tanggal dan teks perlu diekstrak menjadi fitur numerik/kategorikal yang aman.".to_string()),
        _ => None,
    }
}

#[tauri::command]
pub async fn cmd_plan_pipeline(
    app: tauri::AppHandle,
    target_columns: Vec<String>,
    objective: String,
    algorithm: String,
    user_overrode_warning: bool,
    state: State<'_, AppState>,
) -> Result<Vec<PlannedStep>, String> {
    let profile = state.dataset_profile.lock()
        .map_err(|e| e.to_string())?
        .clone()
        .ok_or("Belum ada dataset yang diupload".to_string())?;

    let skill_content = read_skill("engineering");
    let overview_guide = read_preprocessing_guide("overview");
    let profile_json = serde_json::to_string_pretty(&profile).unwrap_or_default();
    let target_columns_text = if target_columns.is_empty() {
        "none (whole data analysis)".to_string()
    } else {
        target_columns.join(", ")
    };

    let system_prompt = render_prompt(
        "pipeline/plan-pipeline.system.md",
        &[(
            "skill_reference",
            format!("{}\n\n---\n\n{}", skill_content, overview_guide),
        )],
    )?;
    let user_prompt = render_prompt(
        "pipeline/plan-pipeline.user.md",
        &[
            ("profile_json", profile_json),
            ("objective", objective),
            ("target_columns", target_columns_text),
        ],
    )?;

    let router = state.ai_router.lock_safe()?.clone();

    let ai_response = router.route(TaskType::CodeGeneration, &user_prompt, &system_prompt)
        .await
        .map_err(|e| format!("AI error: {}", e))?;

    state.track_usage_and_emit(&app, ai_response.prompt_tokens, ai_response.completion_tokens);

    let raw_steps: Vec<RawPlannedStep> = extract_json(&ai_response.content)?;

    let planned_steps: Vec<PlannedStep> = raw_steps.into_iter().enumerate().map(|(idx, step)| {
        let rec_tech = ensure_recommended_technique(&step.step_type, step.recommended_technique);
        let rec_reason = ensure_technique_reason(&step.step_type, step.technique_reason);
        PlannedStep {
            id: Uuid::new_v4().to_string(),
            step_type: step.step_type,
            step_name: step.step_name,
            step_order: (idx + 1) as i32,
            reason: step.reason,
            recommended_technique: rec_tech,
            technique_reason: rec_reason,
            generated_script: None,
        }
    }).collect();

    if let Some(session) = state.current_session.lock_safe()?.clone() {
        let db = state.db.lock_safe()?;
        db.create_pipeline_steps(&session.id, &planned_steps)
            .map_err(|e| format!("Gagal simpan pipeline steps ke DB: {}", e))?;
        
        let mode = if user_overrode_warning { "manual_override" } else { "auto" };
        db.update_session_algorithm(&session.id, &algorithm, mode)
            .map_err(|e| format!("Gagal update session: {}", e))?;
    }

    Ok(planned_steps)
}
