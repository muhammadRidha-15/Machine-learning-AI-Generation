// filepath: src/ai/preprocessing.rs

use std::path::PathBuf;

pub fn read_preprocessing_guide(step_type: &str) -> String {
    let filename = match step_type {
        "missing_values" | "missing_numeric" | "missing_categorical" | "drop_high_missing" => {
            "missing-values-guide.md"
        }
        "encoding" | "categorical_encoding" => "categorical-encoding-guide.md",
        "scaling" | "scaling_normalization" => "scaling-normalization-guide.md",
        "outlier" | "outlier_removal" => "outlier-handling-guide.md",
        "feature_engineering" => "feature-engineering-guide.md",
        "feature_selection" => "feature-selection-guide.md",
        "dimensionality_reduction" => "dimensionality-reduction-guide.md",
        "class_balancing" => "class-balancing-guide.md",
        "data_splitting_leakage" | "train_test_split" => "data-splitting-leakage-guide.md",
        "datetime_text" => "datetime-text-guide.md",
        "safe_execution" => "safe-execution-guide.md",
        _ => "preprocessing-guide.md",
    };

    for path in guide_paths(filename) {
        if let Ok(content) = std::fs::read_to_string(&path) {
            return content;
        }
    }

    String::new()
}

fn guide_paths(filename: &str) -> Vec<PathBuf> {
    let mut paths = Vec::new();

    if let Ok(curr_dir) = std::env::current_dir() {
        paths.push(curr_dir.join("ai-reference").join("preprocessing").join(filename));
    }

    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(parent) = exe_path.parent().and_then(|p| p.parent()) {
            paths.push(parent.join("ai-reference").join("preprocessing").join(filename));
        }
    }

    paths.push(PathBuf::from("ai-reference").join("preprocessing").join(filename));
    paths.push(PathBuf::from("C:\\ProjectCoding\\Ai-Dekstop-ML\\ai-reference\\preprocessing").join(filename));

    paths
}
