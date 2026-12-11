// filepath: src/workspace/step_catalog_ordering.rs
//! Penegakan urutan deterministik 4 jangkar wajib + 3 zona fase (`DEC-051`).

use std::collections::HashMap;

use crate::models::PlannedStep;

use super::step_catalog::{
    canonicalize_step_type, resolve_phase, StepCatalogEntry, StepPhase,
};

/// `data_labeling` wajib berjalan setelah `text_cleaning` (label teks dibuat dari teks bersih)
/// dan tetap di zona `pre_split` sebelum `split_data`.
fn move_data_labeling_after_text_cleaning(bucket: &mut Vec<PlannedStep>) -> Option<String> {
    let labeling_idx = bucket
        .iter()
        .position(|s| canonicalize_step_type(&s.step_type) == "data_labeling")?;
    let last_text_idx = bucket
        .iter()
        .rposition(|s| canonicalize_step_type(&s.step_type) == "text_cleaning")?;
    if labeling_idx > last_text_idx {
        return None;
    }
    let step = bucket.remove(labeling_idx);
    let insert_at = bucket
        .iter()
        .rposition(|s| canonicalize_step_type(&s.step_type) == "text_cleaning")
        .map_or(0, |idx| idx + 1);
    let warning = format!(
        "Urutan fase: langkah '{}' (data_labeling) dipindahkan ke setelah text_cleaning.",
        step.step_name
    );
    bucket.insert(insert_at, step);
    Some(warning)
}

/// Menegakkan 4 jangkar wajib (`load_data` di indeks 0, `split_data`, `training`/`model_comparison`,
/// `evaluation` + plot) + jembatan `train_test_data` dan 3 zona fase (`pre_split`,
/// `post_split_feature`, `post_training`) secara deterministik sambil menjaga urutan relatif
/// di dalam setiap zona.
///
/// Mengembalikan daftar peringatan diagnostik bila ada langkah yang dipindahkan (mis. anti-leakage).
pub(crate) fn enforce_pipeline_structure(
    steps: &mut Vec<PlannedStep>,
    declared_phases: &HashMap<String, StepPhase>,
    catalog_entries: &[StepCatalogEntry],
) -> Vec<String> {
    let mut warnings = Vec::new();
    if steps.is_empty() {
        return warnings;
    }

    let orig_split_idx = steps
        .iter()
        .position(|s| canonicalize_step_type(&s.step_type) == "split_data");
    let orig_train_idx = steps.iter().position(|s| {
        matches!(
            canonicalize_step_type(&s.step_type).as_str(),
            "training" | "model_comparison"
        )
    });

    let mut load_bucket = Vec::new();
    let mut pre_split_bucket = Vec::new();
    let mut split_bucket = Vec::new();
    let mut post_split_bucket = Vec::new();
    let mut train_test_bucket = Vec::new();
    let mut training_bucket = Vec::new();
    let mut evaluation_bucket = Vec::new();
    let mut post_training_bucket = Vec::new();

    for (idx, step) in steps.drain(..).enumerate() {
        let canonical = canonicalize_step_type(&step.step_type);
        match canonical.as_str() {
            "load_data" => {
                if idx != 0 {
                    warnings.push(format!(
                        "Jangkar load_data '{}' dipindahkan ke indeks 0.",
                        step.step_name
                    ));
                }
                load_bucket.push(step);
            }
            "split_data" => split_bucket.push(step),
            "train_test_data" => train_test_bucket.push(step),
            "training" | "model_comparison" => training_bucket.push(step),
            "evaluation" => {
                if orig_train_idx.is_some_and(|train_idx| idx < train_idx) {
                    warnings.push(format!(
                        "Urutan fase: '{}' (evaluation) dipindahkan ke setelah pelatihan model.",
                        step.step_name
                    ));
                }
                evaluation_bucket.push(step);
            }
            _ => {
                let declared = declared_phases.get(&canonical).map(|p| p.as_str());
                let phase = resolve_phase(&canonical, declared, catalog_entries);
                match phase {
                    StepPhase::PreSplit => {
                        if orig_split_idx.is_some_and(|split_idx| idx > split_idx) {
                            warnings.push(format!(
                                "Urutan fase: langkah pre_split '{}' ({}) dipindahkan ke sebelum split_data.",
                                step.step_name, canonical
                            ));
                        }
                        pre_split_bucket.push(step);
                    }
                    StepPhase::PostSplitFeature => {
                        if orig_split_idx.is_some_and(|split_idx| idx < split_idx) {
                            warnings.push(format!(
                                "Anti-leakage: langkah '{}' ({}) dipindahkan dari sebelum split_data ke zona post_split_feature.",
                                step.step_name, canonical
                            ));
                        }
                        post_split_bucket.push(step);
                    }
                    StepPhase::PostTraining => {
                        if orig_train_idx.is_some_and(|train_idx| idx < train_idx) {
                            warnings.push(format!(
                                "Urutan fase: langkah '{}' ({}) dipindahkan ke zona post_training setelah pelatihan model.",
                                step.step_name, canonical
                            ));
                        }
                        post_training_bucket.push(step);
                    }
                }
            }
        }
    }

    if let Some(warning) = move_data_labeling_after_text_cleaning(&mut pre_split_bucket) {
        warnings.push(warning);
    }

    steps.extend(load_bucket);
    steps.extend(pre_split_bucket);
    steps.extend(split_bucket);
    steps.extend(post_split_bucket);
    steps.extend(train_test_bucket);
    steps.extend(training_bucket);
    steps.extend(evaluation_bucket);
    steps.extend(post_training_bucket);

    for (idx, step) in steps.iter_mut().enumerate() {
        step.step_order = idx as i32;
    }

    warnings
}
