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
        let has_text = !profile.text_cols.is_empty();
        let has_missing = profile.missing_values.as_object().map_or(false, |m| !m.is_empty());

        let high_cardinality_count = if let Some(unique_map) = profile.unique_counts.as_object() {
            unique_map.values().filter(|v| v.as_i64().unwrap_or(0) > 10).count()
        } else {
            0
        };

        let raw_candidates =
            crate::workspace::task_registry::algorithm_candidates(Some(problem_type.as_str()));

        let pref_clean = preferred_algo.unwrap_or("").to_lowercase();

        let mut candidates: Vec<DatasetAlgorithmCandidate> = raw_candidates
            .into_iter()
            .map(|candidate| {
                let name = candidate.name;
                let base_expl = candidate.explanation;
                let base_score = candidate.score;
                let lower_name = name.to_lowercase();
                let is_pref = !pref_clean.is_empty() && (lower_name.contains(&pref_clean) || pref_clean.contains(&lower_name));

                let confidence = if is_pref {
                    95
                } else {
                    let mut score = base_score;

                    // Dataset size adjustment
                    if num_rows < 100 {
                        if name.contains("Logistic") {
                            score += 5;
                        } else if name.contains("XGBoost") || name.contains("MLP") {
                            score -= 8;
                        }
                    } else if num_rows > 1000 {
                        if name.contains("Random Forest") || name.contains("XGBoost") {
                            score += 5;
                        } else if name.contains("SVM") {
                            score -= 5;
                        }
                    }

                    // High cardinality adjustment
                    if high_cardinality_count > 0 {
                        if name.contains("Random Forest") || name.contains("XGBoost") {
                            score += 3;
                        } else if name.contains("Logistic") || name.contains("SVM") || name.contains("MLP") {
                            score -= 7;
                        }
                    }

                    // Missing values adjustment
                    if has_missing {
                        if name.contains("Random Forest") || name.contains("XGBoost") {
                            score += 3;
                        } else if name.contains("SVM") {
                            score -= 6;
                        }
                    }

                    // Free-text features favor linear / margin models over tree ensembles
                    if has_text {
                        if name.contains("Logistic") {
                            score += 10;
                        } else if name.contains("SVM") {
                            score += 14;
                        } else if name.contains("MLP") {
                            score += 5;
                        } else if name.contains("Random Forest") || name.contains("XGBoost") {
                            score -= 12;
                        }
                    }

                    // Categorical feature ratio adjustment
                    if num_categoricals > num_numerics {
                        if name.contains("SVM") {
                            score -= 5;
                        } else if name.contains("MLP") {
                            score -= 3;
                        }
                    }

                    score.clamp(20, 95)
                };

                let explanation = if is_pref {
                    format!("Rekomendasi Utama: Diusulkan dari analisis sesi wawancara AI untuk dataset ini ({} baris, {} fitur).", num_rows, num_cols)
                } else {
                    format!("{} (Evaluasi data: {} baris, {} fitur).", base_expl, num_rows, num_cols)
                };

                DatasetAlgorithmCandidate {
                    name,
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
            text_cols: vec![],
            unique_counts: serde_json::json!({"target": 2}),
            sample: serde_json::json!([]),
            problem_type: Some("classification".into()),
            target_candidates: vec!["target".into()],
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

    #[test]
    fn test_text_dataset_prefers_logistic_regression() {
        let mut profile = fake_classification_profile();
        profile.text_cols = vec!["review".into()];
        let candidates = AlgorithmDomainService::evaluate_candidates(&profile, None);
        assert_eq!(candidates[0].name, "Logistic Regression");
        assert_eq!(candidates.len(), 5);
    }
}
