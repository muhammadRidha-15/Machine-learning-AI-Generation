// filepath: src/commands/pipeline/planning.rs

use tauri::{Emitter, State};
use crate::state::AppState;
use crate::ai::dataset_access::{column_advisor_json_for_prompt, DatasetAccessMode};
use crate::models::{PlannedStep, RawPlannedStep, DatasetProfile, ColumnAdvisorResult, StepParameter};
use crate::models::memory::ProceduralSnippet;
use crate::ai::parser::extract_json;
use crate::ai::prompt_engine::render_prompt;
use crate::ai::router::TaskType;
use crate::workspace::pipeline_semantics::resolve_optimal_step_position_with_context;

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

/// Memeriksa apakah library step relevan dengan profil dataset secara rule-based (zero AI call).
fn is_library_step_relevant(lib_step: &ProceduralSnippet, profile: &DatasetProfile) -> bool {
    let cond = lib_step.trigger_condition.to_lowercase();
    if cond.is_empty() || cond == "always" {
        return true;
    }

    if cond.contains("missing_values") || cond.contains("has_missing") {
        let has_missing = profile.missing_values.as_object().map_or(false, |m| !m.is_empty());
        if has_missing {
            return true;
        }
    }

    if cond.contains("high_cardinality") {
        if let Some(unique_map) = profile.unique_counts.as_object() {
            let has_high_card = unique_map.values().any(|v| v.as_i64().unwrap_or(0) > 50);
            if has_high_card {
                return true;
            }
        }
    }

    // Default: izinkan jika trigger condition bersifat umum
    true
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

const PLOT_STEPS_CLUSTERING: &[PlotStepDef] = &[
    PlotStepDef {
        step_type: "plot_cluster_scatter",
        step_name: "Visualisasi Sebaran Klaster (Cluster Scatter Plot)",
        reason: "Memvisualisasikan distribusi dan pemisahan klaster hasil pengelompokan data.",
        technique: "cluster 2D projection scatter plot",
        technique_reason: "Scatter plot proyeksi 2D (PCA/t-SNE) memperlihatkan batas dan kerapatan antar klaster.",
    },
    PlotStepDef {
        step_type: "plot_silhouette",
        step_name: "Visualisasi Analisis Silhouette",
        reason: "Mengukur seberapa mirip suatu objek dengan klasternya sendiri dibandingkan dengan klaster lain.",
        technique: "silhouette score analysis plot",
        technique_reason: "Silhouette plot membantu mengevaluasi kualitas pemisahan klaster dan mendeteksi klaster tumpang tindih.",
    },
];

fn plot_steps_for(problem_type: &str) -> &'static [PlotStepDef] {
    match problem_type.to_lowercase().as_str() {
        "regression" => PLOT_STEPS_REGRESSION,
        "clustering" | "unsupervised" => PLOT_STEPS_CLUSTERING,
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
        user_decision: None,
        recommended_technique: Some(def.technique.to_string()),
        technique_reason: Some(def.technique_reason.to_string()),
        generated_script: None,
        parameters: None,
        memory_used: None,
        columns_affected: None,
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
            .chain(PLOT_STEPS_CLUSTERING.iter())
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
            .chain(PLOT_STEPS_CLUSTERING.iter())
            .find(|d| d.step_type == step_type)
            .map(|d| d.technique_reason.to_string()),
    }
}

fn resolve_planning_target(
    profile: &DatasetProfile,
    session: &crate::workspace::session::WorkspaceSession,
    target_columns: Vec<String>,
) -> Result<(Vec<String>, bool), String> {
    let mut resolved_targets = target_columns;
    let prob_type = profile.problem_type.as_deref().unwrap_or("classification").to_lowercase();
    let is_clustering = prob_type == "clustering" || prob_type == "unsupervised";

    if resolved_targets.is_empty() && !is_clustering {
        if let Ok(Some(existing_target)) = session.get_target_column() {
            if !existing_target.is_empty() {
                resolved_targets.push(existing_target);
            }
        }
        if resolved_targets.is_empty() {
            if let Some(first_candidate) = profile.target_candidates.first() {
                resolved_targets.push(first_candidate.clone());
            }
        }
    }

    if is_clustering {
        resolved_targets.clear();
        let _ = session.set_target_column(String::new());
    } else if let Some(target_col) = resolved_targets.first() {
        let _ = session.set_target_column(target_col.clone());
    }

    Ok((resolved_targets, is_clustering))
}

struct PlanningStrategy<'a> {
    algorithm: &'a str,
    mode: &'a str,
    candidates: &'a str,
}

fn build_step_a_prompts(
    profile: &DatasetProfile,
    resolved_targets: &[String],
    user_objective: &str,
    strategy: &PlanningStrategy<'_>,
    dataset_access_mode: DatasetAccessMode,
) -> Result<(String, String), String> {
    let profile = dataset_access_mode.profile_for_prompt(profile);
    let target_columns_text = if resolved_targets.is_empty() {
        "none (whole data analysis)".to_string()
    } else {
        resolved_targets.join(", ")
    };

    let effective_objective = if user_objective.trim().is_empty() {
        if resolved_targets.is_empty() {
            "Analisis dataset dan bangun model Machine Learning yang optimal.".to_string()
        } else {
            format!("Prediksi target kolom: {}", resolved_targets.join(", "))
        }
    } else {
        user_objective.to_string()
    };

    let profile_summary = serde_json::json!({
        "num_rows": profile.shape.get(0).copied().unwrap_or(0),
        "num_columns": profile.shape.get(1).copied().unwrap_or(0),
        "numeric_columns_count": profile.numeric_cols.len(),
        "categorical_columns_count": profile.categorical_cols.len(),
        "problem_type": profile.problem_type.as_deref().unwrap_or("classification"),
        "has_missing_values": profile.missing_values.as_object().map_or(false, |m| !m.is_empty()),
    });

    let system_prompt = render_prompt("pipeline/plan-pipeline-steps.system.md", &[])?;
    let user_prompt = render_prompt(
        "pipeline/plan-pipeline-steps.user.md",
        &[
            ("dataset_profile_summary", serde_json::to_string_pretty(&profile_summary).unwrap_or_default()),
            ("objective", effective_objective),
            ("target_columns", target_columns_text),
            ("training_mode", strategy.mode.to_string()),
            ("algorithm", strategy.algorithm.to_string()),
            ("multi_model_candidates", strategy.candidates.to_string()),
        ],
    )?;

    Ok((system_prompt, user_prompt))
}

fn build_step_b_prompts(
    step_list: &[RawPlannedStep],
    column_advisor: &[ColumnAdvisorResult],
    profile: &DatasetProfile,
    resolved_targets: &[String],
    user_objective: &str,
    strategy: &PlanningStrategy<'_>,
    dataset_access_mode: DatasetAccessMode,
) -> Result<(String, String), String> {
    let profile = dataset_access_mode.profile_for_prompt(profile);
    let guide_path = std::path::Path::new("ai-reference/preprocessing/method-selection-guide.md");
    let skill_reference = std::fs::read_to_string(guide_path)
        .unwrap_or_else(|_| "Master guide not found.".to_string());

    let target_columns_text = if resolved_targets.is_empty() {
        "none (whole data analysis)".to_string()
    } else {
        resolved_targets.join(", ")
    };

    let effective_objective = if user_objective.trim().is_empty() {
        if resolved_targets.is_empty() {
            "Analisis dataset dan bangun model Machine Learning yang optimal.".to_string()
        } else {
            format!("Prediksi target kolom: {}", resolved_targets.join(", "))
        }
    } else {
        user_objective.to_string()
    };

    let profile_summary = serde_json::json!({
        "num_rows": profile.shape.get(0).copied().unwrap_or(0),
        "num_columns": profile.shape.get(1).copied().unwrap_or(0),
        "problem_type": profile.problem_type.as_deref().unwrap_or("classification"),
    });

    let system_prompt = render_prompt(
        "pipeline/plan-pipeline-methods.system.md",
        &[("skill_reference", skill_reference)],
    )?;
    let user_prompt = render_prompt(
        "pipeline/plan-pipeline-methods.user.md",
        &[
            ("step_list", serde_json::to_string_pretty(&step_list).unwrap_or_default()),
            ("column_advisor_results", column_advisor_json_for_prompt(dataset_access_mode, column_advisor)),
            ("dataset_profile_summary", serde_json::to_string_pretty(&profile_summary).unwrap_or_default()),
            ("objective", effective_objective),
            ("algorithm", strategy.algorithm.to_string()),
            ("training_mode", strategy.mode.to_string()),
            ("target_columns", target_columns_text),
            ("multi_model_candidates", strategy.candidates.to_string()),
        ],
    )?;

    Ok((system_prompt, user_prompt))
}

fn is_supported_pipeline_step(step_type: &str) -> bool {
    !step_type.trim().eq_ignore_ascii_case("download_model")
}

fn enforce_training_strategy(steps: &mut Vec<PlannedStep>, is_clustering: bool, mode: &str, algorithm: &str) {
    steps.retain(|step| if is_clustering || mode != "multi" {
        step.step_type != "model_comparison"
    } else { step.step_type != "training" && step.step_type != "model_training" });
    for (idx, step) in steps.iter_mut().enumerate() {
        step.step_order = idx as i32;
        if matches!(step.step_type.as_str(), "training" | "model_training") {
            step.step_name = format!("Pelatihan Model {algorithm}");
            step.recommended_technique = Some(algorithm.to_string());
            step.reason = format!("Melatih algoritma {algorithm}; menunggu Jalankan.");
            step.parameters = None;
        }
    }
}

fn ensure_required_pipeline_steps(
    planned_steps: &mut Vec<PlannedStep>,
    profile: &DatasetProfile,
    is_clustering: bool,
    algorithm: &str,
    load_script: String,
    training_mode: &str,
    resolved_candidates: &[String],
) {
    let has_split_data = planned_steps.iter().any(|s| s.step_type == "split_data");
    let has_train_test_data = planned_steps.iter().any(|s| s.step_type == "train_test_data" || s.step_type == "train_test_split" || s.step_type == "data_splitting_leakage");
    let has_training = planned_steps.iter().any(|s| s.step_type == "training");
    let has_comparison = planned_steps.iter().any(|s| s.step_type == "model_comparison");
    let has_eval = planned_steps.iter().any(|s| s.step_type == "evaluation");

    if !has_split_data && !is_clustering {
        let optimal_pos = resolve_optimal_step_position_with_context(planned_steps, "split_data", None, None);
        planned_steps.insert(optimal_pos, PlannedStep {
            id: Uuid::new_v4().to_string(),
            step_type: "split_data".to_string(),
            step_name: "Pemisahan Label Index Data Latih & Uji (Split Data)".to_string(),
            step_order: (optimal_pos + 1) as i32,
            reason: "Tandai baris data latih (80%) dan data uji (20%) di df['split_set'] untuk cegah data leakage saat scaling.".to_string(),
            user_decision: None,
            recommended_technique: Some("train/test split index (80/20)".to_string()),
            technique_reason: Some("Menandai masker train/test di DataFrame sebelum skaling.".to_string()),
            generated_script: None,
            parameters: None,
            memory_used: None,
            columns_affected: None,
        });
    }

    if !has_train_test_data && !is_clustering {
        let optimal_pos = resolve_optimal_step_position_with_context(planned_steps, "train_test_data", None, None);
        planned_steps.insert(optimal_pos, PlannedStep {
            id: Uuid::new_v4().to_string(),
            step_type: "train_test_data".to_string(),
            step_name: "Ekstraksi Subset Fitur X & Target Y (Train Test Data)".to_string(),
            step_order: (optimal_pos + 1) as i32,
            reason: "Memisahkan DataFrame terskala menjadi variabel X_train, X_test, y_train, y_test untuk pelatihan model.".to_string(),
            user_decision: None,
            recommended_technique: Some("subset extraction".to_string()),
            technique_reason: Some("Mengekstrak matriks fitur X dan vektor target Y berbasis split_set.".to_string()),
            generated_script: None,
            parameters: None,
            memory_used: None,
            columns_affected: None,
        });
    }

    if training_mode == "multi" {
        if !has_comparison && !is_clustering {
            let optimal_pos = resolve_optimal_step_position_with_context(planned_steps, "model_comparison", None, None);
            planned_steps.insert(optimal_pos, PlannedStep {
                id: Uuid::new_v4().to_string(),
                step_type: "model_comparison".to_string(),
                step_name: "Perbandingan Model (Multi-Model)".to_string(),
                step_order: (optimal_pos + 1) as i32,
                reason: String::new(),
                user_decision: None,
                recommended_technique: Some("5-Fold Cross Validation".to_string()),
                technique_reason: Some("Evaluasi empiris kandidat model pada data train".to_string()),
                generated_script: None,
                parameters: None,
                memory_used: None,
                columns_affected: None,
            });
        }

        // User-selected candidates are authoritative even when AI returns old parameters.
        for step in planned_steps.iter_mut() {
            if step.step_type == "model_comparison" {
                step.reason = format!("Evaluasi 5-fold cross-validation empiris pada {} untuk memilih model terbaik.", resolved_candidates.join(", "));
                let parameters = step.parameters.get_or_insert_with(Vec::new);
                parameters.retain(|parameter| parameter.key != "candidates");
                parameters.push(StepParameter {
                    key: "candidates".to_string(),
                    label: "Kandidat Algoritma".to_string(),
                    description: "Daftar algoritma yang dievaluasi dalam 5-Fold Cross Validation".to_string(),
                    param_type: "list".to_string(),
                    value: serde_json::json!(resolved_candidates),
                    default: serde_json::json!(resolved_candidates),
                    options: Some(resolved_candidates.to_vec()),
                    min: None,
                    max: None,
                    step: None,
                    unit: None,
                    source: Default::default(),
                    ignored: false,
                });
            }
        }
    } else if !has_training {
        let alg_name = if algorithm.trim().is_empty() || algorithm == "Tidak Spesifik" {
            if is_clustering {
                "K-Means Clustering".to_string()
            } else {
                "random_forest".to_string()
            }
        } else {
            algorithm.to_string()
        };
        let step_title = if is_clustering {
            "Pemodelan Klastering Unsupervised".to_string()
        } else {
            "Pelatihan Model Machine Learning".to_string()
        };
        let step_reason = if is_clustering {
            format!("Menerapkan algoritma {} untuk segmentasi klaster data.", alg_name)
        } else {
            format!("Melatih algoritma {} pada data pelatihan yang sudah ter-preprocess.", alg_name)
        };
        let step_tech_reason = if is_clustering {
            "Algoritma klastering diproses pada seluruh fitur dataset yang telah dipreproses.".to_string()
        } else {
            "Algoritma terpilih diproses pada subset data latih (X_train, y_train).".to_string()
        };
        planned_steps.push(PlannedStep {
            id: Uuid::new_v4().to_string(),
            step_type: "training".to_string(),
            step_name: step_title,
            step_order: (planned_steps.len() + 1) as i32,
            reason: step_reason,
            user_decision: None,
            recommended_technique: Some(alg_name),
            technique_reason: Some(step_tech_reason),
            generated_script: None,
            parameters: None,
            memory_used: None,
            columns_affected: None,
        });
    }

    if !has_eval {
        let eval_name = if is_clustering {
            "Evaluasi Klaster (Silhouette & Davies-Bouldin)".to_string()
        } else {
            "Evaluasi Metrik & Visualisasi Performa Model".to_string()
        };
        let eval_reason = if is_clustering {
            "Menghitung metrik kohesi dan separasi klaster (Silhouette score, Calinski-Harabasz).".to_string()
        } else {
            "Menghitung metrik kuantitatif dan membuat plot visualisasi (Confusion Matrix / Residuals, Feature Importance).".to_string()
        };
        let eval_tech = if is_clustering {
            "clustering metrics & silhouette analysis".to_string()
        } else {
            "metrics & diagnostic plots".to_string()
        };
        planned_steps.push(PlannedStep {
            id: Uuid::new_v4().to_string(),
            step_type: "evaluation".to_string(),
            step_name: eval_name,
            step_order: (planned_steps.len() + 1) as i32,
            reason: eval_reason,
            user_decision: None,
            recommended_technique: Some(eval_tech),
            technique_reason: Some("Evaluasi holistik dengan grafik visual dan metrik presisi.".to_string()),
            generated_script: None,
            parameters: None,
            memory_used: None,
            columns_affected: None,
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

    if !planned_steps.iter().any(|s| s.step_type == "load_data") {
        planned_steps.insert(0, PlannedStep {
            id: Uuid::new_v4().to_string(),
            step_type: "load_data".to_string(),
            step_name: "Import & Load Data".to_string(),
            step_order: 0,
            reason: "Memuat dataset utama ke dalam memory namespace Python.".to_string(),
            user_decision: None,
            recommended_technique: Some("pd.read_csv".to_string()),
            technique_reason: Some("Membaca file CSV awal ke DataFrame primary `df`.".to_string()),
            generated_script: Some(load_script),
            parameters: None,
            memory_used: None,
            columns_affected: None,
        });
    } else if let Some(load_step) = planned_steps.iter_mut().find(|s| s.step_type == "load_data") {
        load_step.generated_script = Some(load_script);
    }

    for (idx, step) in planned_steps.iter_mut().enumerate() {
        step.step_order = idx as i32;
    }
}

fn inject_validated_library_steps(
    db_mutex: &std::sync::Mutex<crate::db::Database>,
    planned_steps: &mut Vec<PlannedStep>,
    profile: &DatasetProfile,
) {
    match db_mutex.lock() {
        Ok(db) => {
            match db.get_validated_library_steps(10) {
                Ok(lib_steps) => {
                    for lib_step in lib_steps {
                        let already_planned = planned_steps.iter().any(|s| s.step_type == lib_step.step_type);
                        if !already_planned && is_library_step_relevant(&lib_step, profile) {
                            // Sisipkan sebelum step 'training' jika ada, atau sebelum evaluasi/split
                            let insert_pos = planned_steps
                                .iter()
                                .position(|s| s.step_type == "training" || s.step_type == "train_test_split")
                                .unwrap_or_else(|| planned_steps.len().saturating_sub(1));

                            let reasoning = lib_step
                                .validation_reasoning
                                .as_deref()
                                .unwrap_or("Generalizable step dari AI Step Library");

                            planned_steps.insert(
                                insert_pos,
                                PlannedStep {
                                    id: Uuid::new_v4().to_string(),
                                    step_type: lib_step.step_type,
                                    step_name: lib_step.step_name.unwrap_or_else(|| "Library Custom Step".to_string()),
                                    step_order: (insert_pos + 1) as i32,
                                    reason: format!("[DARI LIBRARY AI] {}", reasoning),
                                    user_decision: None,
                                    recommended_technique: Some("AI Step Library (Generalizable)".to_string()),
                                    technique_reason: Some(format!("Langkah ini diadopsi otomatis dari AI Step Library karena terbukti meningkatkan akurasi: {}", reasoning)),
                                    generated_script: Some(lib_step.python_script),
                                    parameters: None,
                                    memory_used: Some("library".to_string()),
                                    columns_affected: None,
                                },
                            );
                        }
                    }
                }
                Err(e) => {
                    eprintln!("[cmd_plan_pipeline] Warning: Failed to query validated library steps: {}", e);
                }
            }
        }
        Err(e) => {
            eprintln!("[cmd_plan_pipeline] Warning: Failed to acquire database lock for library step injection: {}", e);
        }
    }

    for (idx, step) in planned_steps.iter_mut().enumerate() {
        step.step_order = idx as i32;
    }
}

fn emit_planning_progress(
    app: &tauri::AppHandle,
    phase: &str,
    step: usize,
    total_steps: usize,
    step_name: &str,
    status: &str,
    message: &str,
) {
    let _ = app.emit("pipeline:planning_progress", serde_json::json!({
        "phase": phase,
        "step": step,
        "total_steps": total_steps,
        "step_name": step_name,
        "status": status,
        "message": message,
    }));
}

#[tauri::command]
pub async fn cmd_plan_pipeline(
    app: tauri::AppHandle,
    target_columns: Vec<String>,
    objective: String,
    algorithm: String,
    training_mode: Option<String>,
    multi_model_candidates: Option<Vec<String>>,
    user_overrode_warning: bool,
    secondary_files: Option<Vec<String>>,
    preview: Option<bool>,
    state: State<'_, AppState>,
) -> Result<Vec<PlannedStep>, String> {
    let _operation = state.workspace_operation()?;
    let mut staged = state.inner().clone();
    staged.session = state.session.detached()?;
    prepare_pipeline(app, PipelinePlanRequest { target_columns, objective, algorithm, training_mode,
        multi_model_candidates, user_overrode_warning, secondary_files }, &staged, !preview.unwrap_or(false)).await
}

pub(crate) struct PipelinePlanRequest {
    pub(crate) target_columns: Vec<String>,
    pub(crate) objective: String,
    pub(crate) algorithm: String,
    pub(crate) training_mode: Option<String>,
    pub(crate) multi_model_candidates: Option<Vec<String>>,
    pub(crate) user_overrode_warning: bool,
    pub(crate) secondary_files: Option<Vec<String>>,
}

pub(crate) async fn prepare_pipeline(
    app: tauri::AppHandle,
    request: PipelinePlanRequest,
    state: &AppState,
    persist: bool,
) -> Result<Vec<PlannedStep>, String> {
    let PipelinePlanRequest { target_columns, objective, algorithm, training_mode,
        multi_model_candidates, user_overrode_warning, secondary_files } = request;
    // ── Fase 1, Tahap 1: Analisis Karakteristik Dataset & Profil Kolom ──
    emit_planning_progress(
        &app,
        "planning",
        1,
        4,
        "Analisis Karakteristik Dataset",
        "in_progress",
        "Menganalisis karakteristik dataset dan parameter target...",
    );

    if let Some(ref sec) = secondary_files {
        let _ = state.session.set_secondary_csvs(sec.clone());
    }

    let profile = state.session.ensure_secondary_profiles(&state.python_client).await?;
    let dataset_access_mode = state.session.require_dataset_access_mode()?;
    let (resolved_targets, is_clustering) = resolve_planning_target(&profile, &state.session, target_columns)?;

    // Get column advisor results from session (lazy fetch with fallback)
    let primary_target = resolved_targets.first().map(|s| s.as_str());
    let column_advisor = state.session.ensure_column_advisor(&state.python_client, primary_target, &profile).await?;

    emit_planning_progress(
        &app,
        "planning",
        1,
        4,
        "Analisis Karakteristik Dataset",
        "completed",
        "Karakteristik dataset dan advisor kolom siap",
    );
    tokio::time::sleep(tokio::time::Duration::from_millis(150)).await;

    let training_mode = training_mode.as_deref().unwrap_or("single");
    let resolved_candidates: Vec<String> = match &multi_model_candidates {
        Some(cands) if !cands.is_empty() => cands.clone(),
        _ => {
            if profile.problem_type.as_deref() == Some("regression") {
                vec![
                    "Random Forest Regressor".to_string(),
                    "Ridge Regression".to_string(),
                    "Gradient Boosting Regressor".to_string(),
                ]
            } else {
                vec![
                    "Random Forest Classifier".to_string(),
                    "Logistic Regression".to_string(),
                    "Gradient Boosting Classifier".to_string(),
                ]
            }
        }
    };
    let multi_model_list = resolved_candidates.join(", ");
    let strategy = PlanningStrategy { algorithm: &algorithm, mode: training_mode, candidates: &multi_model_list };

    // ── Fase 1, Tahap 2: AI Merancang Arsitektur Pipeline (AI Call 1) ──
    emit_planning_progress(
        &app,
        "planning",
        2,
        4,
        "AI Merancang Arsitektur Pipeline",
        "in_progress",
        "AI sedang merancang urutan card tahapan pipeline...",
    );

    let (system_a, user_a) = build_step_a_prompts(&profile, &resolved_targets, &objective, &strategy, dataset_access_mode)?;
    let router = {
        let r = state.ai_router()?;
        r.clone()
    };
    let ai_response_a = router.route(TaskType::CodeGeneration, &user_a, &system_a)
        .await
        .map_err(|e| format!("Step A AI error: {}", e))?;
    state.session.track_usage_and_emit(&app, ai_response_a.prompt_tokens, ai_response_a.completion_tokens);

    let mut step_list_raw: Vec<RawPlannedStep> = extract_json(&ai_response_a.content)?;
    step_list_raw.retain(|step| is_supported_pipeline_step(&step.step_type));

    emit_planning_progress(
        &app,
        "planning",
        2,
        4,
        "AI Merancang Arsitektur Pipeline",
        "completed",
        "Arsitektur dasar pipeline berhasil dirancang",
    );
    tokio::time::sleep(tokio::time::Duration::from_millis(150)).await;

    // ── Fase 1, Tahap 3: AI Optimasi Fitur & Parameter Kolom (AI Call 2) ──
    emit_planning_progress(
        &app,
        "planning",
        3,
        4,
        "AI Optimasi Fitur & Parameter Kolom",
        "in_progress",
        "AI sedang menyelaraskan parameter teknis card pipeline...",
    );

    let (system_b, user_b) = build_step_b_prompts(&step_list_raw, &column_advisor, &profile, &resolved_targets, &objective, &strategy, dataset_access_mode)?;
    let ai_response_b = router.route(TaskType::CodeGeneration, &user_b, &system_b)
        .await
        .map_err(|e| format!("Step B AI error: {}", e))?;
    state.session.track_usage_and_emit(&app, ai_response_b.prompt_tokens, ai_response_b.completion_tokens);

    let raw_steps: Vec<RawPlannedStep> = extract_json(&ai_response_b.content)?;
    let mut planned_steps: Vec<PlannedStep> = raw_steps.into_iter().enumerate().map(|(idx, step)| {
        let rec_tech = ensure_recommended_technique(&step.step_type, step.recommended_technique);
        let rec_reason = ensure_technique_reason(&step.step_type, step.technique_reason);
        let step_params = if step.step_type == "model_comparison" {
            Some(vec![StepParameter {
                key: "candidates".to_string(),
                label: "Kandidat Algoritma".to_string(),
                description: "Daftar algoritma yang dievaluasi dalam 5-Fold Cross Validation".to_string(),
                param_type: "list".to_string(),
                value: serde_json::json!(resolved_candidates),
                default: serde_json::json!(resolved_candidates),
                options: Some(resolved_candidates.clone()),
                min: None,
                max: None,
                step: None,
                unit: None,
                source: Default::default(),
                ignored: false,
            }])
        } else {
            None
        };
        PlannedStep {
            id: Uuid::new_v4().to_string(),
            step_type: step.step_type,
            step_name: step.step_name,
            step_order: (idx + 1) as i32,
            reason: step.reason,
            user_decision: None,
            recommended_technique: rec_tech,
            technique_reason: rec_reason,
            generated_script: None,
            parameters: step_params,
            memory_used: None,
            columns_affected: step.columns_affected,
        }
    }).collect();

    emit_planning_progress(
        &app,
        "planning",
        3,
        4,
        "AI Optimasi Fitur & Parameter Kolom",
        "completed",
        "Parameter teknis dan metode berhasil dioptimasi",
    );
    tokio::time::sleep(tokio::time::Duration::from_millis(150)).await;

    // ── Fase 1, Tahap 4: Validasi Script & Dependensi Pipeline ──
    emit_planning_progress(
        &app,
        "planning",
        4,
        4,
        "Validasi Script & Dependensi",
        "in_progress",
        "Memvalidasi script eksekusi dan dependensi library...",
    );

    let load_script = state.session.build_load_data_script()?;
    ensure_required_pipeline_steps(
        &mut planned_steps,
        &profile,
        is_clustering,
        &algorithm,
        load_script,
        training_mode,
        &resolved_candidates,
    );

    // Procedural Library Snippets
    inject_validated_library_steps(&state.db, &mut planned_steps, &profile);
    planned_steps.retain(|step| is_supported_pipeline_step(&step.step_type));
    enforce_training_strategy(&mut planned_steps, is_clustering, training_mode, &algorithm);

    emit_planning_progress(
        &app,
        "planning",
        4,
        4,
        "Validasi Script & Dependensi",
        "completed",
        "Validasi script dan dependensi selesai",
    );
    tokio::time::sleep(tokio::time::Duration::from_millis(350)).await;

    // ── Simpan ke Database ──
    if !persist { return Ok(planned_steps); }

    if let Some(session) = state.session.get_current_session()? {
        let db = state.db()?;
        let mode = if user_overrode_warning { "manual_override" } else { "auto" };
        db.save_initial_pipeline(&session.id, &algorithm, mode, &planned_steps)
            .map_err(|e| format!("Gagal update session: {}", e))?;
    }

    // ── Fase 2: Playback Card Pipeline (Pacing Manusiawi ~1.000ms per card) ──
    let total_cards = planned_steps.len();
    for (idx, step) in planned_steps.iter().enumerate() {
        let card_num = idx + 1;
        let summary_msg = if let Some(ref tech) = step.recommended_technique {
            format!("Teknik: {}", tech)
        } else if !step.reason.is_empty() {
            step.reason.clone()
        } else {
            format!("Card {} selesai dikonfigurasi", step.step_name)
        };

        // Pancarkan status in_progress untuk card yang sedang diproses
        emit_planning_progress(
            &app,
            "playback",
            card_num,
            total_cards,
            &step.step_name,
            "in_progress",
            &format!("Mengonfigurasi card {}: {}...", card_num, step.step_name),
        );
        tokio::time::sleep(tokio::time::Duration::from_millis(500)).await;

        // Pancarkan status completed saat card selesai
        emit_planning_progress(
            &app,
            "playback",
            card_num,
            total_cards,
            &step.step_name,
            "completed",
            &summary_msg,
        );
        tokio::time::sleep(tokio::time::Duration::from_millis(500)).await;
    }

    Ok(planned_steps)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn profile() -> DatasetProfile {
        serde_json::from_value(serde_json::json!({
            "shape": [10, 2], "columns": ["x", "target"], "dtypes": {}, "missing_values": {}, "missing_ratio": {},
            "numeric_cols": ["x"], "categorical_cols": [], "unique_counts": {}, "sample": [],
            "problem_type": "classification", "target_candidates": ["target"]
        })).expect("profile")
    }

    #[test]
    fn planner_prompts_receive_latest_strategy_even_when_objective_mentions_the_old_one() {
        let objective = "Interview recommended XGBoost multi-model";
        for mode in ["single", "multi"] {
            let strategy = PlanningStrategy { algorithm: "Random Forest", mode, candidates: "Random Forest, Logistic Regression" };
            let (_, structure) = build_step_a_prompts(&profile(), &["target".into()], objective, &strategy, DatasetAccessMode::SampleData).expect("structure");
            let (_, methods) = build_step_b_prompts(&[], &[], &profile(), &["target".into()], objective, &strategy, DatasetAccessMode::SampleData).expect("methods");
            for prompt in [structure, methods] {
                assert!(prompt.contains("Algoritma single: Random Forest"));
                assert!(prompt.contains("Kandidat multi: Random Forest, Logistic Regression"));
                assert!(prompt.contains(mode));
                assert!(!prompt.contains("{{algorithm}}"));
            }
        }
    }

    #[test]
    fn planning_prompts_hide_advisor_top_values_in_structure_only_mode() {
        let advisor = vec![ColumnAdvisorResult {
            column: "b".into(),
            dtype: "categorical".into(),
            null_count: 0,
            missing_ratio: 0.0,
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
            cardinality: Some(2),
            top_values: Some(vec![serde_json::json!("TOP_VALUE_SENTINEL_932")]),
            has_high_cardinality: Some(false),
            recommended_encoder: Some("OneHotEncoder".into()),
            encoder_reason: None,
            recommended_imputer: None,
            imputer_reason: None,
        }];
        let strategy = PlanningStrategy { algorithm: "Random Forest", mode: "single", candidates: "" };
        let (_, structure) = build_step_b_prompts(
            &[], &advisor, &profile(), &["target".into()], "Prediksi", &strategy,
            DatasetAccessMode::StructureOnly,
        ).expect("structure");
        let (_, sample) = build_step_b_prompts(
            &[], &advisor, &profile(), &["target".into()], "Prediksi", &strategy,
            DatasetAccessMode::SampleData,
        ).expect("sample");
        assert!(!structure.contains("TOP_VALUE_SENTINEL_932"));
        assert!(sample.contains("TOP_VALUE_SENTINEL_932"));
    }

    #[test]
    fn preview_uses_requested_single_algorithm_or_multi_candidates_without_running_training() {
        let wrong_training: PlannedStep = serde_json::from_value(serde_json::json!({
            "id": "ai", "step_type": "training", "step_name": "Train XGBoost", "step_order": 1,
            "reason": "Old model", "recommended_technique": "XGBoost"
        })).expect("step");
        let old_comparison: PlannedStep = serde_json::from_value(serde_json::json!({
            "id": "old-comparison", "step_type": "model_comparison", "step_name": "Compare", "step_order": 2,
            "reason": "Compare XGBoost and SVM", "parameters": [
                {"key": "candidates", "label": "Candidates", "description": "Old candidates", "param_type": "list", "value": ["XGBoost", "SVM"], "default": ["XGBoost", "SVM"]},
                {"key": "cv_folds", "label": "Folds", "description": "CV folds", "param_type": "number", "value": 5, "default": 5}
            ]
        })).expect("comparison");
        for mode in ["single", "multi"] {
            let mut steps = vec![wrong_training.clone(), old_comparison.clone()];
            let candidates = vec!["Random Forest".into(), "Logistic Regression".into()];
            ensure_required_pipeline_steps(&mut steps, &profile(), false, "Random Forest", String::new(), mode, &candidates);
            enforce_training_strategy(&mut steps, false, mode, "Random Forest");
            if mode == "single" {
                let training = steps.iter().find(|s| s.step_type == "training").expect("training");
                assert_eq!(training.recommended_technique.as_deref(), Some("Random Forest"));
                assert_eq!(training.step_name, "Pelatihan Model Random Forest");
                assert!(steps.iter().all(|s| s.step_type != "model_comparison"));
            } else {
                assert!(steps.iter().all(|s| s.step_type != "training"));
                let comparison = steps.iter().find(|s| s.step_type == "model_comparison").expect("comparison");
                let params = comparison.parameters.as_ref().expect("params");
                let candidates = params.iter().find(|p| p.key == "candidates").expect("candidates");
                assert_eq!(candidates.value, serde_json::json!(["Random Forest", "Logistic Regression"]));
                assert_eq!(candidates.default, candidates.value);
                assert_eq!(params.iter().filter(|p| p.key == "candidates").count(), 1);
                assert!(params.iter().any(|p| p.key == "cv_folds"));
                assert!(!comparison.reason.contains("XGBoost"));
            }
            assert!(steps.iter().all(|s| s.user_decision.is_none()));
            assert!(steps.iter().filter(|s| s.step_type != "load_data").all(|s| s.generated_script.is_none()));
        }
    }

    #[test]
    fn planning_keeps_training_and_evaluation_without_model_download() {
        let profile = DatasetProfile {
            shape: vec![10, 2], columns: vec![], dtypes: serde_json::json!({}),
            missing_values: serde_json::json!({}), missing_ratio: serde_json::json!({}),
            numeric_cols: vec![], categorical_cols: vec![], unique_counts: serde_json::json!({}),
            sample: serde_json::json!([]), problem_type: Some("classification".into()),
            target_candidates: vec![], secondary_profiles: None,
        };
        let mut steps = Vec::new();
        ensure_required_pipeline_steps(&mut steps, &profile, false, "random_forest", String::new(), "single", &[]);
        assert!(steps.iter().any(|step| step.step_type == "training"));
        assert!(steps.iter().any(|step| step.step_type == "evaluation"));
        assert!(steps.iter().all(|step| is_supported_pipeline_step(&step.step_type)));
        assert!(!is_supported_pipeline_step(" DOWNLOAD_MODEL "));
    }
}
