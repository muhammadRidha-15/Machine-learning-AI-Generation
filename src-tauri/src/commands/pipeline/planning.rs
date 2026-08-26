// filepath: src/commands/pipeline/planning.rs

use tauri::State;
use crate::state::AppState;
use crate::models::{PlannedStep, RawPlannedStep};
use crate::ai::parser::extract_json;
use crate::ai::prompt_engine::{render_prompt, render_step_prompt};
use crate::ai::router::TaskType;

use uuid::Uuid;

// ─── Plot Step Catalog ─────────────────────────────────────────────────────
//
// Single source of truth untuk semua step visualisasi.
// Tambah entry baru di sini jika ada plot type baru — tidak perlu ubah logic lain.

struct PlotStepDef {
    step_type: &'static str,
    step_name: &'static str,
    reason: &'static str,
    technique: &'static str,
    technique_reason: &'static str,
}

const PLOT_STEPS_CLASSIFICATION: &[PlotStepDef] = &[
    PlotStepDef {
        step_type: "plot_confusion_matrix",
        step_name: "Visualisasi Matriks Konfusi (Confusion Matrix)",
        reason: "Memvisualisasikan matriks konfusi untuk mengevaluasi klasifikasi tepat vs salah per kategori target.",
        technique: "confusion matrix heatmap",
        technique_reason: "Heatmap matriks konfusi menunjukkan distribusi prediksi benar dan salah secara intuitif.",
    },
    PlotStepDef {
        step_type: "plot_roc_curve",
        step_name: "Visualisasi Kurva ROC (Receiver Operating Characteristic)",
        reason: "Memvisualisasikan trade-off antara True Positive Rate dan False Positive Rate.",
        technique: "ROC AUC curve plot",
        technique_reason: "ROC curve mengukur kemampuan model membedakan kelas positif dan negatif secara visual.",
    },
    PlotStepDef {
        step_type: "plot_feature_importance",
        step_name: "Visualisasi Feature Importance",
        reason: "Menampilkan grafik kontribusi relatif setiap fitur terhadap keputusan model klasifikasi.",
        technique: "feature importance bar chart",
        technique_reason: "Bar chart feature importance membantu interpretasi model dan seleksi fitur lebih lanjut.",
    },
];

const PLOT_STEPS_REGRESSION: &[PlotStepDef] = &[
    PlotStepDef {
        step_type: "plot_residuals",
        step_name: "Visualisasi Analisis Residual (Residuals Plot)",
        reason: "Memvisualisasikan sebaran residual error untuk mendeteksi heteroskedastisitas atau pola eror model regresi.",
        technique: "residuals scatter plot",
        technique_reason: "Residual plot mengungkap apakah error model tersebar acak (ideal) atau mengikuti pola tertentu.",
    },
    PlotStepDef {
        step_type: "plot_prediction_vs_actual",
        step_name: "Visualisasi Prediksi vs Nilai Aktual",
        reason: "Memvisualisasikan korelasi antara nilai aktual dan hasil prediksi model regresi.",
        technique: "prediction vs actual plot",
        technique_reason: "Scatter plot prediksi vs aktual menunjukkan seberapa dekat prediksi model dengan nilai nyata.",
    },
    PlotStepDef {
        step_type: "plot_feature_importance",
        step_name: "Visualisasi Feature Importance",
        reason: "Menampilkan grafik kontribusi relatif setiap fitur terhadap model regresi.",
        technique: "feature importance bar chart",
        technique_reason: "Bar chart feature importance membantu interpretasi model dan validasi relevansi fitur regresi.",
    },
];

fn plot_steps_for(problem_type: &str) -> &'static [PlotStepDef] {
    match problem_type.to_lowercase().as_str() {
        "regression" => PLOT_STEPS_REGRESSION,
        _ => PLOT_STEPS_CLASSIFICATION,
    }
}

fn make_plot_step(def: &PlotStepDef, order: i32) -> PlannedStep {
    PlannedStep {
        id: Uuid::new_v4().to_string(),
        step_type: def.step_type.to_string(),
        step_name: def.step_name.to_string(),
        step_order: order,
        reason: def.reason.to_string(),
        recommended_technique: Some(def.technique.to_string()),
        technique_reason: Some(def.technique_reason.to_string()),
        generated_script: None,
        parameters: None,
    }
}

// ─── Step Metadata Fallbacks ───────────────────────────────────────────────

fn ensure_recommended_technique(step_type: &str, ai_value: Option<String>) -> Option<String> {
    if let Some(value) = ai_value.filter(|v| !v.trim().is_empty()) {
        return Some(value);
    }

    match step_type {
        "load_data" => Some("pd.read_csv".to_string()),
        "merge_data" => Some("pd.merge / pd.concat".to_string()),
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
        _ => PLOT_STEPS_CLASSIFICATION.iter()
            .chain(PLOT_STEPS_REGRESSION.iter())
            .find(|d| d.step_type == step_type)
            .map(|d| d.technique.to_string()),
    }
}

fn ensure_technique_reason(step_type: &str, ai_value: Option<String>) -> Option<String> {
    if let Some(value) = ai_value.filter(|v| !v.trim().is_empty()) {
        return Some(value);
    }

    match step_type {
        "load_data" => Some("Membaca file CSV awal ke DataFrame primary `df`.".to_string()),
        "merge_data" => Some("Menggabungkan dataset utama (df) dan dataset sekunder.".to_string()),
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
        _ => PLOT_STEPS_CLASSIFICATION.iter()
            .chain(PLOT_STEPS_REGRESSION.iter())
            .find(|d| d.step_type == step_type)
            .map(|d| d.technique_reason.to_string()),
    }
}

#[tauri::command]
pub async fn cmd_plan_pipeline(
    app: tauri::AppHandle,
    target_columns: Vec<String>,
    objective: String,
    algorithm: String,
    user_overrode_warning: bool,
    secondary_files: Option<Vec<String>>,
    state: State<'_, AppState>,
) -> Result<Vec<PlannedStep>, String> {
    if let Some(ref sec) = secondary_files {
        let _ = state.session.set_secondary_csvs(sec.clone());
    }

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

    let problem_type = profile.problem_type.as_deref().unwrap_or("classification");
    let catalog = plot_steps_for(problem_type);

    for def in catalog {
        if !planned_steps.iter().any(|s| s.step_type == def.step_type) {
            let order = (planned_steps.len() + 1) as i32;
            planned_steps.push(make_plot_step(def, order));
        }
    }

    let sec_files = state.session.get_secondary_csvs().unwrap_or_default();
    let csv_path = state.session.get_csv_path()?.unwrap_or_default();
    let clean_primary = csv_path.replace('\\', "/");

    let mut load_script = format!(
        "import pandas as pd\n\ndf = pd.read_csv(r\"{}\")\nprint(f\"Dataset berhasil di-load: {{df.shape[0]}} baris, {{df.shape[1]}} kolom\")",
        clean_primary
    );
    for (idx, sec_path) in sec_files.iter().enumerate() {
        let var_name = format!("df{}", idx + 2);
        let clean_sec = sec_path.replace('\\', "/");
        load_script.push_str(&format!(
            "\n{} = pd.read_csv(r\"{}\")\nprint(f\"Dataset sekunder ({}) berhasil di-load: {{{}.shape[0]}} baris, {{{}.shape[1]}} kolom\")",
            var_name, clean_sec, var_name, var_name, var_name
        ));
    }

    if !planned_steps.iter().any(|s| s.step_type == "load_data") {
        planned_steps.insert(0, PlannedStep {
            id: Uuid::new_v4().to_string(),
            step_type: "load_data".to_string(),
            step_name: "Import & Load Data".to_string(),
            step_order: 0,
            reason: "Memuat dataset utama ke dalam memory namespace Python.".to_string(),
            recommended_technique: Some("pd.read_csv".to_string()),
            technique_reason: Some("Membaca file CSV awal ke DataFrame primary `df`.".to_string()),
            generated_script: Some(load_script),
            parameters: None,
        });
    } else if let Some(load_step) = planned_steps.iter_mut().find(|s| s.step_type == "load_data") {
        load_step.generated_script = Some(load_script);
    }

    if !sec_files.is_empty() && !planned_steps.iter().any(|s| s.step_type == "merge_data") {
        let merge_lines = sec_files
            .iter()
            .enumerate()
            .map(|(idx, _)| format!("df = pd.merge(df, df{}, how='inner')", idx + 2))
            .collect::<Vec<_>>()
            .join("\n");
        let merge_script = format!(
            "import pandas as pd\n\n# Dynamic merge dataset utama (df) dan sekunder\n# Menghindari duplikasi kolom dan suffix explosion\n{}\nprint(f\"Dataset gabungan baru: {{df.shape[0]}} baris, {{df.shape[1]}} kolom\")",
            merge_lines
        );

        let load_idx = planned_steps.iter().position(|s| s.step_type == "load_data").unwrap_or(0);
        planned_steps.insert(load_idx + 1, PlannedStep {
            id: Uuid::new_v4().to_string(),
            step_type: "merge_data".to_string(),
            step_name: "Penggabungan Dataset (Merge)".to_string(),
            step_order: (load_idx + 1) as i32,
            reason: "Menggabungkan dataset utama (df) dan dataset sekunder menjadi satu data utuh agar seluruh informasi terintegrasi.".to_string(),
            recommended_technique: Some("pd.merge".to_string()),
            technique_reason: Some("Menggabungkan DataFrame berdasarkan kolom yang bersesuaian.".to_string()),
            generated_script: Some(merge_script),
            parameters: None,
        });
    }

    for (idx, step) in planned_steps.iter_mut().enumerate() {
        step.step_order = idx as i32;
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
