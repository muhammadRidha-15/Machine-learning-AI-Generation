// filepath: src/commands/pipeline/algorithm.rs

use tauri::State;
use crate::state::AppState;
use crate::models::{DatasetAlgorithmCandidate, RecommendedAlgorithm};
use crate::ai::parser::extract_json;
use crate::ai::prompt_engine::{render_prompt, render_step_prompt};
use crate::ai::router::TaskType;

#[tauri::command]
pub async fn cmd_get_dataset_algorithms(
    state: State<'_, AppState>,
) -> Result<Vec<DatasetAlgorithmCandidate>, String> {
    let profile = state.session.require_dataset_profile()?;
    let raw_prob = profile.problem_type.as_deref().unwrap_or("classification");
    let problem_type = raw_prob.to_lowercase();

    let num_rows = profile.shape.first().copied().unwrap_or(0);
    let num_cols = profile.shape.get(1).copied().unwrap_or(0);
    let num_categoricals = profile.categorical_cols.len();
    let num_numerics = profile.numeric_cols.len();

    let mut candidates = Vec::new();

    match problem_type.as_str() {
        "regression" => {
            candidates.push(DatasetAlgorithmCandidate {
                name: "Random Forest Regressor".into(),
                confidence: if num_rows > 50 { 92 } else { 80 },
                explanation: format!(
                    "Sangat tangguh untuk data tabular ({} baris, {} numerik). Tahan terhadap outlier dan tidak peka skala.",
                    num_rows, num_numerics
                ),
                is_recommended: true,
            });
            candidates.push(DatasetAlgorithmCandidate {
                name: "XGBoost Regressor".into(),
                confidence: if num_rows > 100 { 88 } else { 75 },
                explanation: format!(
                    "Akurasi tinggi pada data kontinu kompleks ({} fitur). Optimal memodelkan hubungan non-linier.",
                    num_cols
                ),
                is_recommended: false,
            });
            candidates.push(DatasetAlgorithmCandidate {
                name: "Decision Tree Regressor".into(),
                confidence: 76,
                explanation: "Model berbasis aturan sederhana yang mudah diinterpretasikan untuk regresi.".into(),
                is_recommended: false,
            });
            candidates.push(DatasetAlgorithmCandidate {
                name: "Linear Regression".into(),
                confidence: if num_categoricals == 0 { 82 } else { 70 },
                explanation: "Model linier baseline cepat dan ringan untuk pola hubungan garis lurus.".into(),
                is_recommended: false,
            });
            candidates.push(DatasetAlgorithmCandidate {
                name: "Support Vector Regressor (SVR)".into(),
                confidence: 65,
                explanation: "Efektif pada dataset berdimensi tinggi, namun membutuhkan scaling fitur yang ketat.".into(),
                is_recommended: false,
            });
        }
        "clustering" | "unsupervised" => {
            candidates.push(DatasetAlgorithmCandidate {
                name: "K-Means Clustering".into(),
                confidence: 90,
                explanation: format!("Algoritma klastering efisien untuk membagi {} baris data ke dalam kelompok terpisah.", num_rows),
                is_recommended: true,
            });
            candidates.push(DatasetAlgorithmCandidate {
                name: "Hierarchical Clustering".into(),
                confidence: 78,
                explanation: "Membangun hierarki klaster berbentuk dendrogram tanpa perlu menentukan k di awal.".into(),
                is_recommended: false,
            });
            candidates.push(DatasetAlgorithmCandidate {
                name: "DBSCAN".into(),
                confidence: 70,
                explanation: "Klaster berbasis kerapatan data, efektif menemukan bentuk klaster sembarang dan mendeteksi noise.".into(),
                is_recommended: false,
            });
            candidates.push(DatasetAlgorithmCandidate {
                name: "Gaussian Mixture Models (GMM)".into(),
                confidence: 68,
                explanation: "Klaster probabilistik berbasis distribusi Gaussian untuk klaster berbentuk elips.".into(),
                is_recommended: false,
            });
        }
        "anomaly_detection" | "anomaly" => {
            candidates.push(DatasetAlgorithmCandidate {
                name: "Isolation Forest".into(),
                confidence: 94,
                explanation: "Mendeteksi pencilan (anomaly) secara efisien dengan mengisolasi poin data langka.".into(),
                is_recommended: true,
            });
        }
        _ => {
            candidates.push(DatasetAlgorithmCandidate {
                name: "Random Forest".into(),
                confidence: if num_rows > 50 { 94 } else { 82 },
                explanation: format!(
                    "Sangat seimbang untuk klasifikasi data tabular ({} baris, {} fitur kategori). Performa stabil tanpa butuh scaling berlebih.",
                    num_rows, num_categoricals
                ),
                is_recommended: true,
            });
            candidates.push(DatasetAlgorithmCandidate {
                name: "XGBoost / LightGBM".into(),
                confidence: if num_rows > 100 { 89 } else { 78 },
                explanation: format!(
                    "Performa sangat tinggi untuk data kelas terstruktur dengan {} fitur.",
                    num_cols
                ),
                is_recommended: false,
            });
            candidates.push(DatasetAlgorithmCandidate {
                name: "Decision Tree".into(),
                confidence: 78,
                explanation: "Pohon keputusan mudah dipahami dan visual untuk memahami aturan klasifikasi.".into(),
                is_recommended: false,
            });
            candidates.push(DatasetAlgorithmCandidate {
                name: "Logistic Regression".into(),
                confidence: 74,
                explanation: "Model baseline linier yang cepat, efisien, dan memberikan probabilitas kelas.".into(),
                is_recommended: false,
            });
            candidates.push(DatasetAlgorithmCandidate {
                name: "Support Vector Machine (SVM)".into(),
                confidence: 66,
                explanation: "Bagus untuk batas keputusan linier/non-linier kompleks, sensitif terhadap skala fitur.".into(),
                is_recommended: false,
            });
            candidates.push(DatasetAlgorithmCandidate {
                name: "K-Nearest Neighbor (KNN)".into(),
                confidence: 55,
                explanation: "Sederhana berdasarkan kedekatan tetangga, namun sensitif terhadap skala dan skala data besar.".into(),
                is_recommended: false,
            });
            candidates.push(DatasetAlgorithmCandidate {
                name: "Naive Bayes".into(),
                confidence: 52,
                explanation: "Klasifikasi probabilistik sangat cepat untuk baseline awal.".into(),
                is_recommended: false,
            });
        }
    }

    Ok(candidates)
}

#[tauri::command]
pub async fn cmd_recommend_algorithm(
    app: tauri::AppHandle,
    objective: String,
    state: State<'_, AppState>,
) -> Result<RecommendedAlgorithm, String> {
    let profile = state.session.require_dataset_profile()?;
    let profile_json = serde_json::to_string_pretty(&profile).unwrap_or_default();

    let system_prompt = render_step_prompt("algorithm/recommend.system.md", "engineering", &[])?;
    let user_prompt = render_prompt(
        "algorithm/recommend.user.md",
        &[
            ("objective", objective),
            ("profile_debug", profile_json),
        ],
    )?;

    let router = state.ai_router.lock().map_err(|e| e.to_string())?.clone();
    let resp = router.route(TaskType::CodeGeneration, &user_prompt, &system_prompt).await
        .map_err(|e| e.to_string())?;

    state.session.track_usage_and_emit(&app, resp.prompt_tokens, resp.completion_tokens);

    extract_json::<RecommendedAlgorithm>(&resp.content)
        .map_err(|e| format!("Gagal parse rekomendasi: {}", e))
}

#[tauri::command]
pub async fn cmd_validate_algorithm(
    app: tauri::AppHandle,
    algorithm: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let profile = state.session.require_dataset_profile()?;
    let profile_json = serde_json::to_string_pretty(&profile).unwrap_or_default();

    let system_prompt = render_step_prompt("algorithm/validate.system.md", "engineering", &[])?;
    let user_prompt = render_prompt(
        "algorithm/validate.user.md",
        &[
            ("algorithm", algorithm),
            ("profile_debug", profile_json),
        ],
    )?;

    let router = state.ai_router.lock().map_err(|e| e.to_string())?.clone();
    let resp = router.route(TaskType::CodeGeneration, &user_prompt, &system_prompt).await
        .map_err(|e| e.to_string())?;

    state.session.track_usage_and_emit(&app, resp.prompt_tokens, resp.completion_tokens);

    Ok(resp.content.trim().to_string())
}
