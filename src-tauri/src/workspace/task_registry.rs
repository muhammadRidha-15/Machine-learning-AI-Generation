// filepath: src-tauri/src/workspace/task_registry.rs

//! Single source of truth for task-type metadata dan katalog algoritma.
//!
//! Katalog algoritma dibaca dari `ai-reference/algorithms/catalog.json` yang
//! ditanam saat compile. Aplikasi hanya mendukung tugas klasifikasi; menambah
//! algoritma cukup mengedit `catalog.json` (dan guide/paket bila perlu).

use std::sync::OnceLock;

const ALGORITHM_CATALOG_JSON: &str = include_str!("../../../ai-reference/algorithms/catalog.json");

#[derive(Debug, Clone, serde::Deserialize)]
#[allow(dead_code)]
pub(crate) struct AlgorithmCatalogEntry {
    pub id: String,
    pub name: String,
    pub category: String,
    pub description: String,
    pub short_explanation: String,
    pub icon: String,
    pub base_score: i64,
    pub default_candidate: bool,
    pub requires_scaling: bool,
    pub handles_categorical_natively: bool,
    pub availability: String,
    pub python_module: String,
    pub python_class: String,
    pub required_package: Option<String>,
    pub init_snippet: String,
    pub guide_file: String,
    pub aliases: Vec<String>,
}

pub(crate) struct PlotStepDef {
    pub step_type: &'static str,
    pub step_name: &'static str,
    pub reason: &'static str,
    pub technique: &'static str,
    pub technique_reason: &'static str,
}

pub(crate) struct CandidateDef {
    pub name: String,
    pub explanation: String,
    pub score: i64,
}

pub(crate) struct TaskKind {
    pub id: &'static str,
    /// Nama `problem_type` yang dipetakan ke jenis tugas ini (lowercase).
    pub problem_types: &'static [&'static str],
    pub plot_steps: &'static [PlotStepDef],
}

// ─── Katalog plot ──────────────────────────────────────────────────────────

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

// ─── Registry ──────────────────────────────────────────────────────────────

const CLASSIFICATION: TaskKind = TaskKind {
    id: "classification",
    problem_types: &["classification", "binary_classification", "multiclass_classification"],
    plot_steps: PLOT_STEPS_CLASSIFICATION,
};

const TASK_KINDS: &[&TaskKind] = &[&CLASSIFICATION];

/// Cari deskriptor berdasarkan nama `problem_type`. `None` bila tidak terdaftar.
pub(crate) fn lookup(problem_type: &str) -> Option<&'static TaskKind> {
    let normalized = problem_type.trim().to_lowercase();
    TASK_KINDS
        .iter()
        .copied()
        .find(|kind| kind.problem_types.contains(&normalized.as_str()))
}

/// Seperti [`lookup`], tetapi nilai tidak dikenal jatuh ke klasifikasi (perilaku lama).
pub(crate) fn for_problem_type(problem_type: Option<&str>) -> &'static TaskKind {
    problem_type.and_then(lookup).unwrap_or(&CLASSIFICATION)
}

fn parse_catalog(
    json: &str,
) -> Result<Vec<AlgorithmCatalogEntry>, serde_json::Error> {
    serde_json::from_str(json)
}

fn catalog() -> &'static [AlgorithmCatalogEntry] {
    static CATALOG: OnceLock<Vec<AlgorithmCatalogEntry>> = OnceLock::new();
    CATALOG
        .get_or_init(|| parse_catalog(ALGORITHM_CATALOG_JSON).unwrap_or_default())
        .as_slice()
}

fn normalize_algorithm_key(name: &str) -> String {
    name.chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .map(|c| c.to_ascii_lowercase())
        .collect()
}

fn find_in_catalog<'a>(
    entries: &'a [AlgorithmCatalogEntry],
    name: &str,
) -> Option<&'a AlgorithmCatalogEntry> {
    let key = normalize_algorithm_key(name);
    if key.is_empty() {
        return None;
    }
    entries.iter().find(|entry| {
        normalize_algorithm_key(&entry.id) == key
            || normalize_algorithm_key(&entry.name) == key
            || entry
                .aliases
                .iter()
                .any(|alias| normalize_algorithm_key(alias) == key)
    })
}

pub(crate) fn default_candidates(problem_type: Option<&str>) -> Vec<String> {
    let kind = for_problem_type(problem_type);
    catalog()
        .iter()
        .filter(|entry| {
            entry.default_candidate && entry.category.eq_ignore_ascii_case(kind.id)
        })
        .map(|entry| entry.name.clone())
        .collect()
}

pub(crate) fn algorithm_candidates(problem_type: Option<&str>) -> Vec<CandidateDef> {
    let kind = for_problem_type(problem_type);
    let mut candidates: Vec<CandidateDef> = catalog()
        .iter()
        .filter(|entry| entry.category.eq_ignore_ascii_case(kind.id))
        .map(|entry| CandidateDef {
            name: entry.name.clone(),
            explanation: entry.short_explanation.clone(),
            score: entry.base_score,
        })
        .collect();
    candidates.sort_by(|a, b| b.score.cmp(&a.score));
    candidates
}

/// Nama kanonik resmi untuk nama/id/alias yang dikenal, atau `None`.
pub(crate) fn canonical_algorithm_name(name: &str) -> Option<&'static str> {
    find_in_catalog(catalog(), name).map(|entry| entry.name.as_str())
}

/// True bila nama/algoritma adalah salah satu algoritma di katalog (atau aliasnya).
pub(crate) fn is_supported_algorithm(name: &str) -> bool {
    canonical_algorithm_name(name).is_some()
}

/// Path guide relatif di bawah `ai-reference/algorithms/`.
pub(crate) fn algorithm_guide_file(name: &str) -> Option<&'static str> {
    find_in_catalog(catalog(), name).map(|entry| entry.guide_file.as_str())
}

/// Snippet inisialisasi Python ringkas untuk kandidat multi-model.
pub(crate) fn algorithm_init_snippet(name: &str) -> Option<&'static str> {
    find_in_catalog(catalog(), name).map(|entry| entry.init_snippet.as_str())
}

/// Daftar markdown algoritma resmi untuk diinjeksi ke prompt AI.
pub(crate) fn supported_algorithms_prompt_block() -> String {
    catalog()
        .iter()
        .map(|entry| format!("- **{}**: {}", entry.name, entry.short_explanation))
        .collect::<Vec<_>>()
        .join("\n")
}

/// Cari definisi plot lintas jenis tugas.
pub(crate) fn find_plot_step(step_type: &str) -> Option<&'static PlotStepDef> {
    TASK_KINDS
        .iter()
        .flat_map(|kind| kind.plot_steps.iter())
        .find(|def| def.step_type == step_type)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_problem_type_maps_to_one_kind() {
        for kind in TASK_KINDS {
            for name in kind.problem_types {
                assert_eq!(lookup(name).map(|k| k.id), Some(kind.id), "alias {name}");
            }
        }
    }

    #[test]
    fn non_classification_types_are_not_registered() {
        for problem_type in ["regression", "clustering", "anomaly_detection", "unsupervised", "time_series"] {
            assert!(lookup(problem_type).is_none(), "harus None: {problem_type}");
        }
        assert!(lookup("").is_none());
    }

    #[test]
    fn unknown_problem_type_falls_back_to_classification() {
        assert_eq!(for_problem_type(None).id, "classification");
        assert_eq!(for_problem_type(Some("regression")).id, "classification");
        assert_eq!(for_problem_type(Some("time_series")).id, "classification");
    }

    #[test]
    fn plot_catalog_is_classification_only() {
        assert_eq!(for_problem_type(Some("classification")).plot_steps[0].step_type, "plot_confusion_matrix");
        assert_eq!(find_plot_step("plot_confusion_matrix").map(|d| d.technique), Some("confusion matrix heatmap"));
        assert!(find_plot_step("plot_residuals").is_none());
        assert!(find_plot_step("plot_cluster_scatter").is_none());
    }

    #[test]
    fn default_candidates_are_classification_models() {
        assert_eq!(
            default_candidates(Some("regression")),
            vec![
                "XGBoost",
                "Random Forest",
                "Logistic Regression",
                "Support Vector Machine (SVM)",
                "Neural Network (MLP Classifier)",
            ]
        );
        assert_eq!(default_candidates(None)[0], "XGBoost");
    }

    #[test]
    fn algorithm_candidates_come_from_catalog() {
        let candidates = algorithm_candidates(Some("classification"));
        assert_eq!(candidates.len(), 5);
        assert_eq!(candidates[0].name, "Random Forest");
        assert!(candidates.iter().any(|c| c.name == "Logistic Regression"));
        assert!(candidates.iter().any(|c| c.name == "XGBoost"));
    }

    #[test]
    fn catalog_parses_five_core_models() {
        let entries = parse_catalog(ALGORITHM_CATALOG_JSON).expect("catalog valid");
        assert_eq!(entries.len(), 5);
        let ids: Vec<&str> = entries.iter().map(|e| e.id.as_str()).collect();
        for expected in ["xgboost", "random_forest", "logistic_regression", "svm", "mlp_classifier"] {
            assert!(ids.contains(&expected), "missing {expected}");
        }
    }

    #[test]
    fn catalog_parser_accepts_new_entry() {
        let mut entries: Vec<serde_json::Value> =
            serde_json::from_str(ALGORITHM_CATALOG_JSON).expect("json array");
        entries.push(serde_json::json!({
            "id": "extra_trees_dummy",
            "name": "Extra Trees Dummy",
            "category": "classification",
            "description": "Dummy",
            "short_explanation": "Dummy model",
            "icon": "TreeDeciduous",
            "base_score": 70,
            "default_candidate": false,
            "requires_scaling": false,
            "handles_categorical_natively": false,
            "availability": "experimental",
            "python_module": "sklearn.ensemble",
            "python_class": "ExtraTreesClassifier",
            "required_package": null,
            "init_snippet": "from sklearn.ensemble import ExtraTreesClassifier",
            "guide_file": "classification/extra-trees.md",
            "aliases": ["etdummy"]
        }));
        let parsed: Vec<AlgorithmCatalogEntry> =
            parse_catalog(&serde_json::to_string(&entries).expect("serialize"))
                .expect("extended catalog valid");
        assert_eq!(parsed.len(), 6);
        let dummy = find_in_catalog(&parsed, "ET Dummy").expect("dummy lookup by alias");
        assert_eq!(dummy.id, "extra_trees_dummy");
        assert_eq!(dummy.name, "Extra Trees Dummy");
        assert!(find_in_catalog(&parsed, "Gradient Boosting").is_none());
    }

    #[test]
    fn canonical_aliases_and_prompt_block() {
        assert_eq!(canonical_algorithm_name("xgb"), Some("XGBoost"));
        assert_eq!(canonical_algorithm_name("Random Forest Classifier"), Some("Random Forest"));
        assert_eq!(canonical_algorithm_name("logistic"), Some("Logistic Regression"));
        assert_eq!(canonical_algorithm_name("SVC"), Some("Support Vector Machine (SVM)"));
        assert_eq!(canonical_algorithm_name("mlp"), Some("Neural Network (MLP Classifier)"));
        assert_eq!(canonical_algorithm_name("Gradient Boosting"), None);
        assert!(!is_supported_algorithm("KNN"));
        assert_eq!(algorithm_guide_file("XGBoost"), Some("classification/xgboost.md"));
        assert!(algorithm_init_snippet("Random Forest")
            .map_or(false, |s| s.contains("RandomForestClassifier")));

        let block = supported_algorithms_prompt_block();
        for name in ["XGBoost", "Random Forest", "Logistic Regression", "Support Vector Machine (SVM)", "Neural Network (MLP Classifier)"] {
            assert!(block.contains(name), "prompt block missing {name}");
        }
    }
}
