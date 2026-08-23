// filepath: src/commands/pipeline/planning.rs

use tauri::State;
use crate::state::AppState;
use crate::models::{PlannedStep, RawPlannedStep};
use crate::ai::parser::extract_json;
use crate::ai::prompt_engine::{render_prompt, render_step_prompt};
use crate::ai::router::TaskType;

use uuid::Uuid;

fn ensure_recommended_technique(step_type: &str, ai_value: Option<String>) -> Option<String> {
    if let Some(value) = ai_value.filter(|v| !v.trim().is_empty()) {
        return Some(value);
    }

    match step_type {
        "missing_values" => Some("median imputation".to_string()),
        "missing_numeric" => Some("median imputation".to_string()),
        "missing_categorical" => Some("mode imputation".to_string()),
        "drop_irrelevant" => Some("drop ID columns".to_string()),
        "encoding" | "categorical_encoding" => Some("one-hot encoding".to_string()),
        "scaling" | "scaling_normalization" => Some("RobustScaler".to_string()),
        "outlier_removal" | "outlier" => Some("IQR method".to_string()),
        "feature_engineering" => Some("datetime features".to_string()),
        "feature_selection" => Some("SelectKBest".to_string()),
        "dimensionality_reduction" => Some("PCA".to_string()),
        "class_balancing" => Some("class_weight balanced".to_string()),
        "data_splitting_leakage" | "train_test_split" => Some("train/test split".to_string()),
        "training" => Some("scikit-learn fit".to_string()),
        "evaluation" => Some("evaluation metrics & plots".to_string()),
        "datetime_text" => Some("datetime parts".to_string()),
        "plot_confusion_matrix" => Some("confusion matrix heatmap".to_string()),
        "plot_roc_curve" => Some("ROC AUC curve plot".to_string()),
        "plot_pr_curve" => Some("precision recall curve plot".to_string()),
        "plot_residuals" => Some("residuals scatter plot".to_string()),
        "plot_prediction_vs_actual" => Some("prediction vs actual plot".to_string()),
        "plot_feature_importance" => Some("feature importance bar chart".to_string()),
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
        "training" => Some("Melatih model machine learning pada dataset fitur yang telah dipreproses.".to_string()),
        "evaluation" => Some("Menghitung metrik kuantitatif dan membuat visualisasi plot evaluasi performa model.".to_string()),
        "plot_confusion_matrix" => Some("Visualisasi Confusion Matrix untuk menganalisis klasifikasi benar vs salah per kelas.".to_string()),
        "plot_roc_curve" => Some("Visualisasi Kurva ROC untuk mengevaluasi trade-off True Positive vs False Positive rate.".to_string()),
        "plot_pr_curve" => Some("Visualisasi Kurva Precision-Recall untuk mengevaluasi performa pada dataset tidak seimbang.".to_string()),
        "plot_residuals" => Some("Visualisasi Analisis Residuals untuk mengevaluasi sebaran error model regresi.".to_string()),
        "plot_prediction_vs_actual" => Some("Visualisasi Prediksi vs Aktual untuk mengevaluasi korelasi nilai prediksi dengan kenyataan.".to_string()),
        "plot_feature_importance" => Some("Visualisasi Feature Importance untuk mengidentifikasi fitur paling berpengaruh dalam model.".to_string()),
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
    let profile = state.session.require_dataset_profile()?;
    let profile_json = serde_json::to_string_pretty(&profile).unwrap_or_default();

    if let Some(target_col) = target_columns.first() {
        let _ = state.session.set_target_column(target_col.clone());
    }
    let target_columns_text = if target_columns.is_empty() {
        "none (whole data analysis)".to_string()
    } else {
        target_columns.join(", ")
    };

    let system_prompt = render_step_prompt("pipeline/plan-pipeline.system.md", "overview", &[])?;
    let user_prompt = render_prompt(
        "pipeline/plan-pipeline.user.md",
        &[
            ("profile_json", profile_json),
            ("objective", objective),
            ("target_columns", target_columns_text),
        ],
    )?;

    let router = state.ai_router.lock().map_err(|e| e.to_string())?.clone();

    let ai_response = router.route(TaskType::CodeGeneration, &user_prompt, &system_prompt)
        .await
        .map_err(|e| format!("AI error: {}", e))?;

    state.session.track_usage_and_emit(&app, ai_response.prompt_tokens, ai_response.completion_tokens);

    let raw_steps: Vec<RawPlannedStep> = extract_json(&ai_response.content)?;

    let mut planned_steps: Vec<PlannedStep> = raw_steps.into_iter().enumerate().map(|(idx, step)| {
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
            parameters: None,
        }
    }).collect();

    let has_split = planned_steps.iter().any(|s| s.step_type == "train_test_split" || s.step_type == "data_splitting_leakage");
    let has_training = planned_steps.iter().any(|s| s.step_type == "training");
    let has_eval = planned_steps.iter().any(|s| s.step_type == "evaluation");

    if !has_split {
        planned_steps.push(PlannedStep {
            id: Uuid::new_v4().to_string(),
            step_type: "train_test_split".to_string(),
            step_name: "Pemisahan Fitur X & Target Y (Train/Test Split)".to_string(),
            step_order: (planned_steps.len() + 1) as i32,
            reason: "Pemisahan dataset menjadi 80% train dan 20% test untuk evaluasi objektif tanpa data leakage.".to_string(),
            recommended_technique: Some("train/test split (80/20)".to_string()),
            technique_reason: Some("Train/test split rasio 80:20 standar untuk evaluasi generasi generalisasi model.".to_string()),
            generated_script: None,
            parameters: None,
        });
    }

    if !has_training {
        let alg_name = if algorithm.trim().is_empty() || algorithm == "Tidak Spesifik" {
            "random_forest".to_string()
        } else {
            algorithm.clone()
        };
        planned_steps.push(PlannedStep {
            id: Uuid::new_v4().to_string(),
            step_type: "training".to_string(),
            step_name: "Pelatihan Model Machine Learning".to_string(),
            step_order: (planned_steps.len() + 1) as i32,
            reason: format!("Melatih algoritma {} pada data pelatihan yang sudah ter-preprocess.", alg_name),
            recommended_technique: Some(alg_name),
            technique_reason: Some("Algoritma terpilih diproses pada subset data latih (X_train, y_train).".to_string()),
            generated_script: None,
            parameters: None,
        });
    }

    if !has_eval {
        planned_steps.push(PlannedStep {
            id: Uuid::new_v4().to_string(),
            step_type: "evaluation".to_string(),
            step_name: "Evaluasi Metrik & Visualisasi Performa Model".to_string(),
            step_order: (planned_steps.len() + 1) as i32,
            reason: "Menghitung metrik kuantitatif dan membuat plot visualisasi (Confusion Matrix / Residuals, Feature Importance).".to_string(),
            recommended_technique: Some("metrics & diagnostic plots".to_string()),
            technique_reason: Some("Evaluasi holistik dengan grafik visual dan metrik presisi.".to_string()),
            generated_script: None,
            parameters: None,
        });
    }

    let is_regression = profile.problem_type.as_deref().map(|p| p.to_lowercase()) == Some("regression".to_string());

    let plot_steps_to_add = if is_regression {
        vec![
            ("plot_residuals", "Visualisasi Analisis Residual (Residuals Plot)", "Memvisualisasikan sebaran residual error untuk mendeteksi heteroskedastisitas atau pola eror model regresi."),
            ("plot_prediction_vs_actual", "Visualisasi Prediksi vs Nilai Aktual", "Memvisualisasikan korelasi antara nilai aktual dan hasil prediksi model regresi."),
            ("plot_feature_importance", "Visualisasi Feature Importance", "Menampilkan grafik kontribusi relatif setiap fitur terhadap model regresi."),
        ]
    } else {
        vec![
            ("plot_confusion_matrix", "Visualisasi Matriks Konfusi (Confusion Matrix)", "Memvisualisasikan matriks konfusi untuk mengevaluasi klasifikasi tepat vs salah per kategori target."),
            ("plot_roc_curve", "Visualisasi Kurva ROC (Receiver Operating Characteristic)", "Memvisualisasikan trade-off antara True Positive Rate dan False Positive Rate."),
            ("plot_feature_importance", "Visualisasi Feature Importance", "Menampilkan grafik kontribusi relatif setiap fitur terhadap model klasifikasi."),
        ]
    };

    for (stype, sname, sreason) in plot_steps_to_add {
        if !planned_steps.iter().any(|s| s.step_type == stype) {
            let rec_tech = ensure_recommended_technique(stype, None);
            let rec_reason = ensure_technique_reason(stype, None);
            planned_steps.push(PlannedStep {
                id: Uuid::new_v4().to_string(),
                step_type: stype.to_string(),
                step_name: sname.to_string(),
                step_order: (planned_steps.len() + 1) as i32,
                reason: sreason.to_string(),
                recommended_technique: rec_tech,
                technique_reason: rec_reason,
                generated_script: None,
                parameters: None,
            });
        }
    }

    if let Some(session) = state.session.get_current_session()? {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        db.create_pipeline_steps(&session.id, &planned_steps)
            .map_err(|e| format!("Gagal simpan pipeline steps ke DB: {}", e))?;
        
        let mode = if user_overrode_warning { "manual_override" } else { "auto" };
        db.update_session_algorithm(&session.id, &algorithm, mode)
            .map_err(|e| format!("Gagal update session: {}", e))?;
    }

    Ok(planned_steps)
}
