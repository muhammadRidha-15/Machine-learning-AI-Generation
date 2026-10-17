// filepath: src-tauri/src/commands/pipeline/algorithm_service.rs

use crate::models::{DatasetAlgorithmCandidate, DatasetProfile};

pub(crate) struct AlgorithmDomainService;

impl AlgorithmDomainService {
    pub(crate) fn evaluate_candidates(
        profile: &DatasetProfile,
        preferred_algo: Option<&str>,
    ) -> Vec<DatasetAlgorithmCandidate> {
        let problem_type = profile
            .problem_type
            .as_deref()
            .unwrap_or("classification")
            .to_lowercase();

        let num_rows = profile.shape.first().copied().unwrap_or(0);
        let num_cols = profile.shape.get(1).copied().unwrap_or(0);
        let num_categoricals = profile.categorical_cols.len();
        let num_numerics = profile.numeric_cols.len();
        let has_missing = profile.missing_values.as_object().map_or(false, |m| !m.is_empty());

        let high_cardinality_count = if let Some(unique_map) = profile.unique_counts.as_object() {
            unique_map.values().filter(|v| v.as_i64().unwrap_or(0) > 10).count()
        } else {
            0
        };

        let raw_candidates: Vec<(&str, &str, i64)> = match problem_type.as_str() {
            "regression" => vec![
                ("Random Forest Regressor", "Sangat tangguh untuk data tabular. Tahan terhadap outlier dan tidak peka skala.", 88),
                ("XGBoost Regressor", "Akurasi tinggi pada data kontinu kompleks. Optimal memodelkan hubungan non-linier.", 85),
                ("Decision Tree Regressor", "Model berbasis aturan sederhana yang mudah diinterpretasikan untuk regresi.", 74),
                ("Linear Regression", "Model linier baseline cepat dan ringan untuk pola hubungan garis lurus.", 78),
                ("Support Vector Regressor (SVR)", "Efektif pada dataset berdimensi tinggi, namun membutuhkan scaling fitur yang ketat.", 65),
            ],
            "clustering" | "unsupervised" => vec![
                ("K-Means Clustering", "Algoritma klastering efisien untuk membagi data ke dalam kelompok terpisah.", 88),
                ("Hierarchical Clustering", "Membangun hierarki klaster berbentuk dendrogram tanpa perlu menentukan k di awal.", 76),
                ("DBSCAN", "Klaster berbasis kerapatan data, efektif menemukan bentuk klaster sembarang dan mendeteksi noise.", 72),
                ("Gaussian Mixture Models (GMM)", "Klaster probabilistik berbasis distribusi Gaussian untuk klaster berbentuk elips.", 68),
            ],
            "anomaly_detection" | "anomaly" => vec![
                ("Isolation Forest", "Mendeteksi pencilan (anomaly) secara efisien dengan mengisolasi poin data langka.", 92),
            ],
            _ => vec![
                ("Random Forest", "Sangat seimbang untuk klasifikasi data tabular. Performa stabil tanpa butuh scaling berlebih.", 90),
                ("XGBoost / LightGBM", "Performa sangat tinggi untuk data kelas terstruktur.", 86),
                ("Decision Tree", "Pohon keputusan mudah dipahami dan visual untuk memahami aturan klasifikasi.", 76),
                ("Logistic Regression", "Model baseline linier yang cepat, efisien, dan memberikan probabilitas kelas.", 75),
                ("Support Vector Machine (SVM)", "Bagus untuk batas keputusan linier/non-linier kompleks, sensitif terhadap skala fitur.", 66),
                ("K-Nearest Neighbor (KNN)", "Sederhana berdasarkan kedekatan tetangga, namun sensitif terhadap skala dan data besar.", 58),
                ("Naive Bayes", "Klasifikasi probabilistik sangat cepat untuk baseline awal.", 54),
            ],
        };

        let pref_clean = preferred_algo.unwrap_or("").to_lowercase();

        let mut candidates: Vec<DatasetAlgorithmCandidate> = raw_candidates
            .into_iter()
            .map(|(name, base_expl, base_score)| {
                let lower_name = name.to_lowercase();
                let is_pref = !pref_clean.is_empty() && (lower_name.contains(&pref_clean) || pref_clean.contains(&lower_name));

                let confidence = if is_pref {
                    95
                } else {
                    let mut score = base_score;

                    // Dataset size adjustment
                    if num_rows < 100 {
                        if name.contains("Decision Tree") || name.contains("Linear") || name.contains("Logistic") {
                            score += 5;
                        } else if name.contains("XGBoost") {
                            score -= 8;
                        }
                    } else if num_rows > 1000 {
                        if name.contains("Random Forest") || name.contains("XGBoost") {
                            score += 5;
                        } else if name.contains("KNN") || name.contains("Hierarchical") {
                            score -= 12;
                        }
                    }

                    // High cardinality adjustment
                    if high_cardinality_count > 0 {
                        if name.contains("Random Forest") || name.contains("XGBoost") {
                            score += 3;
                        } else if name.contains("Linear") || name.contains("SVM") || name.contains("SVR") {
                            score -= 7;
                        }
                    }

                    // Missing values adjustment
                    if has_missing {
                        if name.contains("Random Forest") || name.contains("XGBoost") {
                            score += 3;
                        } else if name.contains("SVM") || name.contains("KNN") {
                            score -= 6;
                        }
                    }

                    // Categorical feature ratio adjustment
                    if num_categoricals > num_numerics && (name.contains("SVM") || name.contains("SVR")) {
                        score -= 5;
                    }

                    score.clamp(20, 95)
                };

                let explanation = if is_pref {
                    format!("Rekomendasi Utama: Diusulkan dari analisis sesi wawancara AI untuk dataset ini ({} baris, {} fitur).", num_rows, num_cols)
                } else {
                    format!("{} (Evaluasi data: {} baris, {} fitur).", base_expl, num_rows, num_cols)
                };

                DatasetAlgorithmCandidate {
                    name: name.to_string(),
                    confidence: confidence as u32,
                    explanation,
                    is_recommended: is_pref,
                }
            })
            .collect();

        // If no candidate was marked as preferred, mark the highest score item as recommended
        if !candidates.iter().any(|c| c.is_recommended) {
            if let Some(top) = candidates.iter_mut().max_by_key(|c| c.confidence) {
                top.is_recommended = true;
            }
        }

        // Sort by is_recommended first, then by confidence descending
        candidates.sort_by(|a, b| {
            b.is_recommended
                .cmp(&a.is_recommended)
                .then_with(|| b.confidence.cmp(&a.confidence))
        });

        candidates
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fake_classification_profile() -> DatasetProfile {
        DatasetProfile {
            shape: vec![200, 4],
            columns: vec!["f1".into(), "f2".into(), "f3".into(), "target".into()],
            dtypes: serde_json::json!({"f1": "float64", "f2": "float64", "f3": "float64", "target": "int64"}),
            missing_values: serde_json::json!({}),
            missing_ratio: serde_json::json!({}),
            numeric_cols: vec!["f1".into(), "f2".into(), "f3".into()],
            categorical_cols: vec![],
            unique_counts: serde_json::json!({"target": 2}),
            sample: serde_json::json!([]),
            problem_type: Some("classification".into()),
            target_candidates: vec!["target".into()],
            secondary_profiles: None,
        }
    }

    #[test]
    fn test_classification_candidates_evaluation() {
        let profile = fake_classification_profile();
        let candidates = AlgorithmDomainService::evaluate_candidates(&profile, None);
        assert!(!candidates.is_empty());
        assert!(candidates[0].is_recommended);
        assert_eq!(candidates[0].name, "Random Forest");
    }

    #[test]
    fn test_preferred_algorithm_boost() {
        let profile = fake_classification_profile();
        let candidates = AlgorithmDomainService::evaluate_candidates(&profile, Some("logistic"));
        assert!(!candidates.is_empty());
        assert!(candidates[0].is_recommended);
        assert_eq!(candidates[0].name, "Logistic Regression");
        assert_eq!(candidates[0].confidence, 95);
    }
}
