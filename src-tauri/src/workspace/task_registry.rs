// filepath: src-tauri/src/workspace/task_registry.rs

//! Single source of truth for task-type metadata.
//!
//! Aplikasi hanya mendukung tugas klasifikasi. Menambah jenis tugas baru berarti
//! menambah satu `TaskKind` di `TASK_KINDS` beserta aset miliknya (katalog plot,
//! kandidat algoritma, guide) dan membuka validator di
//! `ai/engine/prompt_engine.rs` serta `python-engine/core/task_types.py`.
//! Konsumen (`algorithm_service`, `planning`, `execution`, `prompt_engine`)
//! membaca deskriptor, bukan mencocokkan string `problem_type` sendiri.

pub(crate) struct PlotStepDef {
    pub step_type: &'static str,
    pub step_name: &'static str,
    pub reason: &'static str,
    pub technique: &'static str,
    pub technique_reason: &'static str,
}

pub(crate) struct CandidateDef {
    pub name: &'static str,
    pub explanation: &'static str,
    pub score: i64,
}

pub(crate) struct TaskKind {
    pub id: &'static str,
    /// Nama `problem_type` yang dipetakan ke jenis tugas ini (lowercase).
    pub problem_types: &'static [&'static str],
    pub default_candidates: &'static [&'static str],
    pub algorithm_candidates: &'static [CandidateDef],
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

// ─── Kandidat algoritma ────────────────────────────────────────────────────

const ALGORITHM_CANDIDATES_CLASSIFICATION: &[CandidateDef] = &[
    CandidateDef { name: "Random Forest", explanation: "Sangat seimbang untuk klasifikasi data tabular. Performa stabil tanpa butuh scaling berlebih.", score: 90 },
    CandidateDef { name: "XGBoost / LightGBM", explanation: "Performa sangat tinggi untuk data kelas terstruktur.", score: 86 },
    CandidateDef { name: "Decision Tree", explanation: "Pohon keputusan mudah dipahami dan visual untuk memahami aturan klasifikasi.", score: 76 },
    CandidateDef { name: "Logistic Regression", explanation: "Model baseline linier yang cepat, efisien, dan memberikan probabilitas kelas.", score: 75 },
    CandidateDef { name: "Support Vector Machine (SVM)", explanation: "Bagus untuk batas keputusan linier/non-linier kompleks, sensitif terhadap skala fitur.", score: 66 },
    CandidateDef { name: "K-Nearest Neighbor (KNN)", explanation: "Sederhana berdasarkan kedekatan tetangga, namun sensitif terhadap skala dan data besar.", score: 58 },
    CandidateDef { name: "Naive Bayes", explanation: "Klasifikasi probabilistik sangat cepat untuk baseline awal.", score: 54 },
];

// Kandidat multi-model default di jalur planning/execution.
const DEFAULT_CANDIDATES_CLASSIFICATION: &[&str] = &[
    "Random Forest Classifier",
    "Logistic Regression",
    "Gradient Boosting Classifier",
];

// ─── Registry ──────────────────────────────────────────────────────────────

const CLASSIFICATION: TaskKind = TaskKind {
    id: "classification",
    problem_types: &["classification", "binary_classification", "multiclass_classification"],
    default_candidates: DEFAULT_CANDIDATES_CLASSIFICATION,
    algorithm_candidates: ALGORITHM_CANDIDATES_CLASSIFICATION,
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

pub(crate) fn default_candidates(problem_type: Option<&str>) -> Vec<String> {
    for_problem_type(problem_type)
        .default_candidates
        .iter()
        .map(|name| name.to_string())
        .collect()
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
            vec!["Random Forest Classifier", "Logistic Regression", "Gradient Boosting Classifier"]
        );
        assert_eq!(default_candidates(None)[0], "Random Forest Classifier");
    }

    #[test]
    fn algorithm_candidates_come_from_descriptor() {
        let names: Vec<&str> = for_problem_type(Some("classification"))
            .algorithm_candidates
            .iter()
            .map(|c| c.name)
            .collect();
        assert_eq!(names[0], "Random Forest");
        assert!(names.contains(&"Logistic Regression"));
    }
}
