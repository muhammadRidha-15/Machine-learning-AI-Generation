// filepath: src-tauri/src/workspace/pipeline_semantics.rs
//! # Pipeline Semantics & Smart Placement Engine
//!
//! Penentu posisi otomatis StepCard berdasarkan **4 Jangkar Wajib** dan
//! **3 Zona Fase Semantik** dari `step_catalog` (`DEC-051`):
//! - Slot 0: Jangkar `load_data` (selalu indeks 0)
//! - Slot 1: Zona `pre_split` (transformasi stateless baris-per-baris)
//! - Slot 2: Jangkar `split_data` (batas anti-leakage)
//! - Slot 3: Zona `post_split_feature` (transformasi stateful train-only)
//! - Slot 4: Jembatan `train_test_data` (ekstraksi subset X/y)
//! - Slot 5: Jangkar `training` / `model_comparison`
//! - Slot 6: Jangkar `evaluation`
//! - Slot 7: Zona `post_training` (diagnostik & visualisasi plot)

use crate::models::PlannedStep;
use crate::workspace::step_catalog::{
    canonicalize_step_type, resolve_phase, StepCatalogEntry, StepPhase,
};

/// Slot urutan berbasis 4 jangkar + jembatan `train_test_data` + 3 zona fase.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum PipelineZoneSlot {
    LoadData = 0,
    PreSplit = 1,
    SplitData = 2,
    PostSplitFeature = 3,
    TrainTestData = 4,
    Training = 5,
    Evaluation = 6,
    PostTraining = 7,
}

impl PipelineZoneSlot {
    pub(crate) fn from_step_type(step_type: &str) -> Self {
        Self::from_step_type_with_catalog(step_type, &[])
    }

    /// Menentukan zona untuk `step_type` dengan menghormati fase katalog non-builtin
    /// (`custom_step_catalog`/`session_step_catalog`).
    pub(crate) fn from_step_type_with_catalog(
        step_type: &str,
        catalog_entries: &[StepCatalogEntry],
    ) -> Self {
        let canonical = canonicalize_step_type(step_type);
        match canonical.as_str() {
            "load_data" => Self::LoadData,
            "split_data" => Self::SplitData,
            "train_test_data" => Self::TrainTestData,
            "training" | "model_comparison" => Self::Training,
            "evaluation" => Self::Evaluation,
            _ => match resolve_phase(&canonical, None, catalog_entries) {
                StepPhase::PreSplit => Self::PreSplit,
                StepPhase::PostSplitFeature => Self::PostSplitFeature,
                StepPhase::PostTraining => Self::PostTraining,
            },
        }
    }

    #[allow(dead_code)]
    pub(crate) fn infer_from_context(
        step_type: &str,
        step_name: Option<&str>,
        instruction: Option<&str>,
    ) -> Self {
        Self::infer_from_context_with_catalog(step_type, step_name, instruction, &[])
    }

    pub(crate) fn infer_from_context_with_catalog(
        step_type: &str,
        step_name: Option<&str>,
        instruction: Option<&str>,
        catalog_entries: &[StepCatalogEntry],
    ) -> Self {
        let canonical = canonicalize_step_type(step_type);
        if canonical != "custom" && canonical != "custom_transformation" {
            return Self::from_step_type_with_catalog(&canonical, catalog_entries);
        }

        let combined = format!(
            "{} {}",
            step_name.unwrap_or(""),
            instruction.unwrap_or("")
        )
        .to_lowercase();

        if combined.contains("drop")
            || combined.contains("buang")
            || combined.contains("hapus")
            || combined.contains("remove")
        {
            return Self::PreSplit;
        }
        if combined.contains("split_data") || combined.contains("bagi dataset") {
            return Self::SplitData;
        }
        if combined.contains("train_test_data") || combined.contains("siapkan x_train") {
            return Self::TrainTestData;
        }
        if combined.contains("evaluasi") || combined.contains("plot_") {
            return Self::PostTraining;
        }

        // Default aman untuk step custom tak dikenal: post_split_feature (anti-leakage)
        Self::PostSplitFeature
    }
}

/// Memeriksa apakah teks instruksi pengguna menyebutkan nama/jenis langkah tertentu sebagai acuan (*anchor*).
pub(crate) fn find_anchor_position(
    existing_steps: &[PlannedStep],
    text_context: &str,
) -> Option<usize> {
    let lower_text = text_context.to_lowercase();

    for (marker, offset, insert_after) in [
        ("setelah ", 8usize, true),
        ("after ", 6usize, true),
        ("sebelum ", 8usize, false),
        ("before ", 7usize, false),
    ] {
        if let Some(pos) = lower_text.find(marker) {
            let raw_target = lower_text[pos + offset..]
                .split_whitespace()
                .next()
                .unwrap_or("");
            let clean_target =
                raw_target.trim_matches(|c: char| !c.is_alphanumeric() && c != '_' && c != '-');
            let canonical_target = canonicalize_step_type(clean_target);

            if !clean_target.is_empty() {
                for (idx, step) in existing_steps.iter().enumerate() {
                    let name_lower = step.step_name.to_lowercase();
                    let type_lower = step.step_type.to_lowercase();
                    let canonical_step = canonicalize_step_type(&step.step_type);

                    let matches = name_lower.contains(clean_target)
                        || type_lower.contains(clean_target)
                        || canonical_step == canonical_target
                        || (clean_target.contains("load")
                            && (canonical_step == "load_data" || name_lower.contains("import")));

                    if matches {
                        return Some(if insert_after { idx + 1 } else { idx });
                    }
                }
            }
        }
    }

    None
}

/// Menghitung indeks posisi 0-based terbaik untuk menyisipkan `new_step_type` ke dalam `existing_steps`.
#[allow(dead_code)]
pub(crate) fn resolve_optimal_step_position(
    existing_steps: &[PlannedStep],
    new_step_type: &str,
) -> usize {
    resolve_optimal_step_position_with_context(existing_steps, new_step_type, None, None)
}

/// Penentu posisi otomatis berbasis 4 jangkar & 3 zona fase dengan dukungan konteks instruksi.
pub(crate) fn resolve_optimal_step_position_with_context(
    existing_steps: &[PlannedStep],
    new_step_type: &str,
    step_name: Option<&str>,
    instruction: Option<&str>,
) -> usize {
    resolve_optimal_step_position_with_catalog(
        existing_steps,
        new_step_type,
        step_name,
        instruction,
        &[],
    )
}

/// Penentu posisi otomatis yang menghormati fase entri katalog non-builtin.
pub(crate) fn resolve_optimal_step_position_with_catalog(
    existing_steps: &[PlannedStep],
    new_step_type: &str,
    step_name: Option<&str>,
    instruction: Option<&str>,
    catalog_entries: &[StepCatalogEntry],
) -> usize {
    if existing_steps.is_empty() {
        return 0;
    }

    let target_slot = PipelineZoneSlot::infer_from_context_with_catalog(
        new_step_type,
        step_name,
        instruction,
        catalog_entries,
    );
    if target_slot == PipelineZoneSlot::LoadData {
        return 0;
    }

    let min_position = existing_steps
        .iter()
        .enumerate()
        .filter(|(_, s)| {
            PipelineZoneSlot::from_step_type_with_catalog(&s.step_type, catalog_entries)
                == PipelineZoneSlot::LoadData
        })
        .map(|(idx, _)| idx + 1)
        .max()
        .unwrap_or(0);

    let combined_text = format!("{} {}", step_name.unwrap_or(""), instruction.unwrap_or(""));
    let anchor_pos = find_anchor_position(existing_steps, &combined_text)
        .filter(|pos| *pos >= min_position);
    let mut optimal_pos = match anchor_pos {
        Some(pos) => pos.min(existing_steps.len()),
        None => {
            let mut pos = min_position;
            for (idx, step) in existing_steps.iter().enumerate() {
                let current_slot =
                    PipelineZoneSlot::from_step_type_with_catalog(&step.step_type, catalog_entries);
                if current_slot <= target_slot {
                    pos = idx + 1;
                } else {
                    if pos < min_position {
                        pos = min_position;
                    }
                    break;
                }
            }
            pos
        }
    };

    let canonical_new = canonicalize_step_type(new_step_type);
    if canonical_new == "text_cleaning" {
        // Label teks dibuat dari teks yang sudah dibersihkan: sisipkan sebelum data_labeling.
        if let Some(label_idx) = existing_steps
            .iter()
            .position(|s| canonicalize_step_type(&s.step_type) == "data_labeling")
        {
            if PipelineZoneSlot::from_step_type_with_catalog(
                &existing_steps[label_idx].step_type,
                catalog_entries,
            ) == PipelineZoneSlot::PreSplit
            {
                optimal_pos = optimal_pos.min(label_idx).max(min_position);
            }
        }
    } else if canonical_new == "data_labeling" {
        if let Some(text_idx) = existing_steps
            .iter()
            .rposition(|s| canonicalize_step_type(&s.step_type) == "text_cleaning")
        {
            optimal_pos = optimal_pos.max(text_idx + 1);
        }
        if let Some(split_idx) = existing_steps.iter().position(|s| {
            PipelineZoneSlot::from_step_type_with_catalog(&s.step_type, catalog_entries)
                == PipelineZoneSlot::SplitData
        }) {
            optimal_pos = optimal_pos.min(split_idx);
        }
    }

    optimal_pos.min(existing_steps.len())
}

/// Memeriksa daftar langkah pipeline terhadap 4 jangkar wajib & 3 zona fase anti-leakage.
#[allow(dead_code)]
pub(crate) fn validate_pipeline_order(steps: &[PlannedStep]) -> Vec<String> {
    let mut warnings = Vec::new();
    if steps.is_empty() {
        return warnings;
    }

    if let Some(first) = steps.first() {
        if PipelineZoneSlot::from_step_type(&first.step_type) != PipelineZoneSlot::LoadData {
            warnings.push("Langkah pertama sebaiknya memuat data (load_data).".to_string());
        }
    }

    let split_pos = steps
        .iter()
        .position(|s| PipelineZoneSlot::from_step_type(&s.step_type) == PipelineZoneSlot::SplitData);
    let train_test_pos = steps.iter().position(|s| {
        PipelineZoneSlot::from_step_type(&s.step_type) == PipelineZoneSlot::TrainTestData
    });
    let training_pos = steps
        .iter()
        .position(|s| PipelineZoneSlot::from_step_type(&s.step_type) == PipelineZoneSlot::Training);

    if let Some(split_idx) = split_pos {
        for (idx, step) in steps.iter().enumerate() {
            if idx < split_idx
                && PipelineZoneSlot::from_step_type(&step.step_type)
                    == PipelineZoneSlot::PostSplitFeature
            {
                warnings.push(format!(
                    "Langkah '{}' berada sebelum 'split_data' — risiko data leakage jika statistik data uji ikut terhitung.",
                    step.step_name
                ));
            }
        }
    }

    if let Some(train_idx) = training_pos {
        if let Some(tt_idx) = train_test_pos {
            if train_idx < tt_idx {
                warnings.push(
                    "Langkah pelatihan model mendahului penyiapan subset train/test data."
                        .to_string(),
                );
            }
        } else if let Some(split_idx) = split_pos {
            if train_idx < split_idx {
                warnings.push(
                    "Langkah pelatihan model mendahului pemisahan data train/test (split_data)."
                        .to_string(),
                );
            }
        }
    }

    if let Some(train_idx) = training_pos {
        for (idx, step) in steps.iter().enumerate() {
            let slot = PipelineZoneSlot::from_step_type(&step.step_type);
            if matches!(slot, PipelineZoneSlot::Evaluation | PipelineZoneSlot::PostTraining)
                && idx < train_idx
            {
                warnings.push(format!(
                    "Langkah evaluasi/visualisasi '{}' berada sebelum pelatihan model.",
                    step.step_name
                ));
            }
        }
    }

    let labeling_pos = steps
        .iter()
        .position(|s| canonicalize_step_type(&s.step_type) == "data_labeling");
    if let Some(labeling_idx) = labeling_pos {
        if split_pos.is_some_and(|split_idx| labeling_idx > split_idx) {
            warnings.push(format!(
                "Langkah '{}' (data_labeling) berada setelah split_data — data_labeling harus di zona pre_split sebelum split_data.",
                steps[labeling_idx].step_name
            ));
        }
        if let Some(text_idx) = steps
            .iter()
            .position(|s| canonicalize_step_type(&s.step_type) == "text_cleaning")
        {
            if labeling_idx < text_idx {
                warnings.push(format!(
                    "Langkah '{}' (data_labeling) berada sebelum text_cleaning — label teks harus dibuat dari teks yang sudah dibersihkan.",
                    steps[labeling_idx].step_name
                ));
            }
        }
    }

    warnings
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_step(step_type: &str, step_name: &str, order: i32) -> PlannedStep {
        PlannedStep {
            id: format!("step-{order}"),
            step_type: step_type.to_string(),
            step_name: step_name.to_string(),
            step_order: order,
            reason: String::new(),
            user_decision: None,
            recommended_technique: None,
            technique_reason: None,
            generated_script: None,
            parameters: None,
            memory_used: None,
            columns_affected: None,
        }
    }

    #[test]
    fn test_resolve_position_empty_pipeline() {
        let steps: Vec<PlannedStep> = vec![];
        assert_eq!(resolve_optimal_step_position(&steps, "encoding"), 0);
    }

    #[test]
    fn test_resolve_position_after_load_data() {
        let steps = vec![
            make_step("load_data", "Import Dataset", 0),
            make_step("drop_columns", "Drop ID Columns", 1),
            make_step("split_data", "Split Data", 2),
            make_step("encoding", "Categorical Encoding", 3),
            make_step("model_training", "Pelatihan Model", 4),
        ];

        // Kedua step berada di zona post_split_feature -> ditempatkan setelah split_data & sebelum training
        assert_eq!(resolve_optimal_step_position(&steps, "imputation"), 4);
        assert_eq!(resolve_optimal_step_position(&steps, "scaling"), 4);
    }

    #[test]
    fn test_resolve_position_split_data_and_train_test_data() {
        let steps = vec![
            make_step("load_data", "Import Dataset", 0),
            make_step("drop_columns", "Drop ID Columns", 1),
            make_step("imputation", "Median Imputer", 2),
            make_step("scaling", "StandardScaler", 3),
            make_step("model_training", "Pelatihan Model", 4),
        ];

        assert_eq!(resolve_optimal_step_position(&steps, "split_data"), 2);
        assert_eq!(resolve_optimal_step_position(&steps, "train_test_data"), 4);
    }

    #[test]
    fn test_never_places_before_load_data() {
        let steps = vec![
            make_step("load_data", "Import Data Utama", 0),
            make_step("model_training", "Pelatihan Model", 1),
        ];

        assert_eq!(resolve_optimal_step_position(&steps, "imputation"), 1);
        assert_eq!(resolve_optimal_step_position(&steps, "scaling"), 1);
    }

    #[test]
    fn test_context_infer_custom_drop_step() {
        let steps = vec![
            make_step("load_data", "Import Data", 0),
            make_step("split_data", "Split Data", 1),
            make_step("model_training", "Pelatihan Model", 2),
        ];

        let pos = resolve_optimal_step_position_with_context(
            &steps,
            "custom",
            Some("Drop ID"),
            Some("Hapus kolom student_id yang tidak relevan"),
        );
        assert_eq!(pos, 1);
    }

    #[test]
    fn catalog_phase_controls_placement_of_custom_and_candidate_steps() {
        use crate::workspace::step_catalog::{CatalogOrigin, StepCatalogEntry, StepPhase};

        let entry = |step_type: &str, phase: StepPhase, origin: CatalogOrigin| StepCatalogEntry {
            step_type: step_type.into(),
            display_name: step_type.into(),
            phase,
            description: String::new(),
            default_technique: None,
            origin,
            status: "active".into(),
            usage_count: 0,
        };
        let catalog = vec![
            entry("pre_split_clean", StepPhase::PreSplit, CatalogOrigin::Custom),
            entry(
                "post_split_scaler",
                StepPhase::PostSplitFeature,
                CatalogOrigin::Candidate,
            ),
            entry(
                "post_train_report",
                StepPhase::PostTraining,
                CatalogOrigin::Custom,
            ),
        ];
        let steps = vec![
            make_step("load_data", "Import Data", 0),
            make_step("drop_columns", "Drop ID", 1),
            make_step("split_data", "Split Data", 2),
            make_step("imputation", "Imputasi", 3),
            make_step("training", "Pelatihan Model", 4),
            make_step("evaluation", "Evaluasi", 5),
        ];

        // PreSplit -> sebelum split_data (indeks 2)
        assert_eq!(
            resolve_optimal_step_position_with_catalog(
                &steps,
                "pre_split_clean",
                None,
                None,
                &catalog
            ),
            2
        );
        // PostSplitFeature -> setelah split_data/imputation, sebelum training (indeks 4)
        assert_eq!(
            resolve_optimal_step_position_with_catalog(
                &steps,
                "post_split_scaler",
                None,
                None,
                &catalog
            ),
            4
        );
        // PostTraining -> setelah evaluation (indeks 6)
        assert_eq!(
            resolve_optimal_step_position_with_catalog(
                &steps,
                "post_train_report",
                None,
                None,
                &catalog
            ),
            6
        );
    }

    #[test]
    fn test_explicit_anchor_after_step() {
        let steps = vec![
            make_step("load_data", "Import Data", 0),
            make_step("custom", "drop_irrelevant", 1),
            make_step("encoding", "Encoding Kolom", 2),
            make_step("model_training", "Pelatihan Model", 3),
        ];

        let pos = resolve_optimal_step_position_with_context(
            &steps,
            "custom",
            Some("Print Data"),
            Some("Print df setelah drop_irrelevant"),
        );
        assert_eq!(pos, 2);
    }

    #[test]
    fn test_validate_pipeline_order_clean() {
        let steps = vec![
            make_step("load_data", "Import Dataset", 0),
            make_step("drop_columns", "Drop ID Columns", 1),
            make_step("split_data", "Split Data", 2),
            make_step("imputation", "Median Imputer", 3),
            make_step("scaling", "StandardScaler", 4),
            make_step("train_test_data", "Train Test Data", 5),
            make_step("model_training", "Pelatihan Model", 6),
            make_step("evaluation", "Evaluasi Model", 7),
        ];

        let warnings = validate_pipeline_order(&steps);
        assert!(
            warnings.is_empty(),
            "Expected no warnings for valid pipeline sequence, got: {warnings:?}"
        );
    }

    #[test]
    fn test_validate_pipeline_order_warnings() {
        let steps = vec![
            make_step("scaling", "StandardScaler", 0),
            make_step("split_data", "Split Data", 1),
            make_step("evaluation", "Evaluasi Model", 2),
            make_step("model_training", "Pelatihan Model", 3),
        ];

        let warnings = validate_pipeline_order(&steps);
        assert!(warnings.len() >= 2);
        assert!(warnings.iter().any(|w| w.contains("load_data")));
        assert!(warnings.iter().any(|w| w.contains("sebelum pelatihan model")));
    }

    #[test]
    fn text_steps_resolve_to_pre_split_and_post_split_feature_zones() {
        let steps = vec![
            make_step("load_data", "Import Dataset", 0),
            make_step("drop_columns", "Drop ID Columns", 1),
            make_step("split_data", "Split Data", 2),
            make_step("imputation", "Median Imputer", 3),
            make_step("training", "Pelatihan Model", 4),
            make_step("evaluation", "Evaluasi Model", 5),
        ];

        // text_cleaning stateless -> sebelum split_data
        assert_eq!(resolve_optimal_step_position(&steps, "text_cleaning"), 2);
        // text_vectorization stateful -> setelah split_data/imputation, sebelum training
        assert_eq!(resolve_optimal_step_position(&steps, "text_vectorization"), 4);
    }

    #[test]
    fn data_labeling_lands_in_pre_split_after_text_cleaning() {
        let steps = vec![
            make_step("load_data", "Import Dataset", 0),
            make_step("text_cleaning", "Bersihkan Teks", 1),
            make_step("split_data", "Split Data", 2),
            make_step("training", "Pelatihan Model", 3),
        ];

        assert_eq!(resolve_optimal_step_position(&steps, "data_labeling"), 2);
        assert_eq!(resolve_optimal_step_position(&steps, "auto_labeling"), 2);

        let valid = vec![
            make_step("load_data", "Import Dataset", 0),
            make_step("text_cleaning", "Bersihkan Teks", 1),
            make_step("data_labeling", "Buat Label", 2),
            make_step("split_data", "Split Data", 3),
            make_step("training", "Pelatihan Model", 4),
            make_step("evaluation", "Evaluasi Model", 5),
        ];
        assert!(
            validate_pipeline_order(&valid).is_empty(),
            "data_labeling sebelum split_data tidak boleh menghasilkan warning"
        );
    }

    #[test]
    fn data_labeling_order_warnings_cover_split_and_text_cleaning_boundaries() {
        let after_split = vec![
            make_step("load_data", "Import Dataset", 0),
            make_step("split_data", "Split Data", 1),
            make_step("data_labeling", "Buat Label", 2),
            make_step("training", "Pelatihan Model", 3),
        ];
        let warnings = validate_pipeline_order(&after_split);
        assert!(
            warnings
                .iter()
                .any(|w| w.contains("data_labeling") && w.contains("split_data")),
            "data_labeling setelah split_data wajib diperingatkan: {warnings:?}"
        );

        let before_text_cleaning = vec![
            make_step("load_data", "Import Dataset", 0),
            make_step("data_labeling", "Buat Label", 1),
            make_step("text_cleaning", "Bersihkan Teks", 2),
            make_step("split_data", "Split Data", 3),
            make_step("training", "Pelatihan Model", 4),
        ];
        let warnings = validate_pipeline_order(&before_text_cleaning);
        assert!(
            warnings
                .iter()
                .any(|w| w.contains("data_labeling") && w.contains("text_cleaning")),
            "data_labeling sebelum text_cleaning wajib diperingatkan: {warnings:?}"
        );
    }

    #[test]
    fn text_cleaning_inserts_before_existing_data_labeling() {
        let steps = vec![
            make_step("load_data", "Import Dataset", 0),
            make_step("data_labeling", "Buat Label", 1),
            make_step("split_data", "Split Data", 2),
            make_step("training", "Pelatihan Model", 3),
        ];

        assert_eq!(resolve_optimal_step_position(&steps, "text_cleaning"), 1);
        assert_eq!(resolve_optimal_step_position(&steps, "clean_text"), 1);
    }

    #[test]
    fn validate_pipeline_order_accepts_text_steps_and_flags_vectorization_before_split() {
        let valid = vec![
            make_step("load_data", "Import Dataset", 0),
            make_step("text_cleaning", "Bersihkan Teks", 1),
            make_step("split_data", "Split Data", 2),
            make_step("text_vectorization", "TF-IDF", 3),
            make_step("train_test_data", "Train Test Data", 4),
            make_step("training", "Pelatihan Model", 5),
            make_step("evaluation", "Evaluasi Model", 6),
        ];
        assert!(
            validate_pipeline_order(&valid).is_empty(),
            "urutan teks sah tidak boleh menghasilkan warning"
        );

        let leaky = vec![
            make_step("load_data", "Import Dataset", 0),
            make_step("text_vectorization", "TF-IDF", 1),
            make_step("split_data", "Split Data", 2),
            make_step("training", "Pelatihan Model", 3),
        ];
        let warnings = validate_pipeline_order(&leaky);
        assert!(warnings
            .iter()
            .any(|w| w.contains("TF-IDF") && w.contains("data leakage")));
    }
}
