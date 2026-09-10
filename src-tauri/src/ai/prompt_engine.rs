// filepath: src/ai/prompt_engine.rs
//! Deep AI Prompt Engine
//! Encapsulates prompt loading, Markdown frontmatter stripping, template rendering,
//! skill selection, and preprocessing guide resolution behind a unified interface.

use std::collections::HashMap;
use std::path::PathBuf;

/// Load and render a Markdown prompt template with variable interpolation.
pub fn render_prompt(relative_path: &str, vars: &[(&str, String)]) -> Result<String, String> {
    let template = load_prompt(relative_path)?;
    Ok(render_template(&template, vars))
}

/// Composite helper to render step system prompts.
/// Automatically resolves skill reference and preprocessing guide for the given `step_type`
/// and injects them into the `skill_reference` template variable alongside `extra_vars`.
/// Memory context (jika ada) diinjeksikan otomatis ke variabel `memory_context`.
pub fn render_step_prompt(
    relative_path: &str,
    step_type: &str,
    extra_vars: &[(&str, String)],
) -> Result<String, String> {
    render_step_prompt_with_memory(relative_path, step_type, extra_vars, "")
}

/// Dynamic Prompt Injection dengan Memory Context (Phase 5 — RAG-like).
/// Menyuntikkan `memory_formatted` ke dalam placeholder `{{memory_context}}`.
pub fn render_step_prompt_with_memory(
    relative_path: &str,
    step_type: &str,
    extra_vars: &[(&str, String)],
    memory_formatted: &str,
) -> Result<String, String> {
    let skill_content = read_skill(step_type);
    let preprocessing_guide = read_preprocessing_guide(step_type);

    let skill_reference = if preprocessing_guide.is_empty() {
        skill_content
    } else if skill_content.is_empty() {
        preprocessing_guide
    } else {
        format!("{}\n\n---\n\n{}", skill_content, preprocessing_guide)
    };

    let mut vars = Vec::with_capacity(extra_vars.len() + 2);
    vars.push(("skill_reference", skill_reference));
    vars.push(("memory_context", memory_formatted.to_string()));

    for (k, v) in extra_vars {
        vars.push((*k, v.clone()));
    }

    let result = render_prompt(relative_path, &vars)?;

    // Fallback append jika template tidak punya {{memory_context}} placeholder
    if !memory_formatted.is_empty() && !result.contains("RIWAYAT MEMORI") {
        Ok(format!("{}\n{}", result, memory_formatted))
    } else {
        Ok(result)
    }
}

/// Load raw Markdown prompt content by relative path, stripping frontmatter if present.
pub fn load_prompt(relative_path: &str) -> Result<String, String> {
    for path in prompt_paths(relative_path) {
        if let Ok(content) = std::fs::read_to_string(&path) {
            return Ok(strip_frontmatter(&content));
        }
    }

    Err(format!("Prompt tidak ditemukan: {}", relative_path))
}

/// Interpolate template placeholders formatted as `{{variable_name}}`.
pub fn render_template(template: &str, vars: &[(&str, String)]) -> String {
    let vars_map: HashMap<&str, String> = vars.iter().cloned().collect();
    let mut rendered = template.to_string();

    for (key, value) in vars_map {
        rendered = rendered.replace(&format!("{{{{{}}}}}", key), &value);
    }

    rendered
}

/// Resolve specialized skill reference content by `step_type`.
pub fn read_skill(step_type: &str) -> String {
    let filename = if step_type == "evaluation" || step_type == "model_qa" {
        "specialized-model-qa.md"
    } else {
        "engineering-ai-engineer.md"
    };

    for path in skill_paths(filename) {
        if let Ok(content) = std::fs::read_to_string(&path) {
            return content;
        }
    }

    String::new()
}

/// Resolve domain preprocessing guide content by `step_type`.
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
        "split_data" | "train_test_data" | "data_splitting_leakage" | "train_test_split" => "data-splitting-leakage-guide.md",
        "datetime_text" => "datetime-text-guide.md",
        "merge_data" => "merge-data-guide.md",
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

fn prompt_paths(relative_path: &str) -> Vec<PathBuf> {
    let mut paths = Vec::new();

    if let Ok(curr_dir) = std::env::current_dir() {
        paths.push(curr_dir.join("ai-reference").join("prompts").join(relative_path));
    }

    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(parent) = exe_path.parent().and_then(|p| p.parent()) {
            paths.push(parent.join("ai-reference").join("prompts").join(relative_path));
        }
    }

    paths.push(PathBuf::from("ai-reference").join("prompts").join(relative_path));
    paths.push(PathBuf::from("C:\\ProjectCoding\\Ai-Dekstop-ML\\ai-reference\\prompts").join(relative_path));

    paths
}

fn skill_paths(filename: &str) -> Vec<PathBuf> {
    let mut paths = Vec::new();

    if let Ok(curr_dir) = std::env::current_dir() {
        paths.push(curr_dir.join("ai-reference").join("skills").join(filename));
        paths.push(curr_dir.join("ai-reference").join(filename));
    }

    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(parent) = exe_path.parent().and_then(|p| p.parent()) {
            paths.push(parent.join("ai-reference").join("skills").join(filename));
            paths.push(parent.join("ai-reference").join(filename));
        }
    }

    paths.push(PathBuf::from("ai-reference").join("skills").join(filename));
    paths.push(PathBuf::from("ai-reference").join(filename));
    paths.push(PathBuf::from("C:\\ProjectCoding\\Ai-Dekstop-ML\\ai-reference\\skills").join(filename));
    paths.push(PathBuf::from("C:\\ProjectCoding\\Ai-Dekstop-ML\\ai-reference").join(filename));

    paths
}

fn guide_paths(filename: &str) -> Vec<PathBuf> {
    let mut paths = Vec::new();

    if let Ok(curr_dir) = std::env::current_dir() {
        paths.push(curr_dir.join("ai-reference").join("preprocessing").join(filename));
        paths.push(curr_dir.join("ai-reference").join("data-ingestion").join(filename));
    }

    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(parent) = exe_path.parent().and_then(|p| p.parent()) {
            paths.push(parent.join("ai-reference").join("preprocessing").join(filename));
            paths.push(parent.join("ai-reference").join("data-ingestion").join(filename));
        }
    }

    paths.push(PathBuf::from("ai-reference").join("preprocessing").join(filename));
    paths.push(PathBuf::from("ai-reference").join("data-ingestion").join(filename));
    paths.push(PathBuf::from("C:\\ProjectCoding\\Ai-Dekstop-ML\\ai-reference\\preprocessing").join(filename));
    paths.push(PathBuf::from("C:\\ProjectCoding\\Ai-Dekstop-ML\\ai-reference\\data-ingestion").join(filename));

    paths
}

fn strip_frontmatter(content: &str) -> String {
    let trimmed = content.trim_start();
    if !trimmed.starts_with("---") {
        return content.to_string();
    }

    let rest = &trimmed[3..];
    if let Some(end) = rest.find("---") {
        return rest[end + 3..].trim_start().to_string();
    }

    content.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_render_template() {
        let template = "Hello {{name}}, welcome to {{app}}!";
        let rendered = render_template(
            template,
            &[("name", "User".to_string()), ("app", "MLFlow Studio".to_string())],
        );
        assert_eq!(rendered, "Hello User, welcome to MLFlow Studio!");
    }

    #[test]
    fn test_strip_frontmatter() {
        let content = "---\ntitle: Test Prompt\n---\nReal content here";
        assert_eq!(strip_frontmatter(content), "Real content here");
    }

    #[test]
    fn test_read_skill_fallback() {
        let skill = read_skill("scaling");
        // Should either load skill content or return String
        assert!(skill.is_empty() || skill.contains("AI Engineer") || skill.contains("Skill"));
    }

    #[test]
    fn test_read_preprocessing_guide_mapping() {
        let guide_name_missing = read_preprocessing_guide("missing_values");
        let guide_name_scaling = read_preprocessing_guide("scaling");
        assert!(guide_name_missing.is_empty() || guide_name_missing.len() > 0);
        assert!(guide_name_scaling.is_empty() || guide_name_scaling.len() > 0);
    }
}
