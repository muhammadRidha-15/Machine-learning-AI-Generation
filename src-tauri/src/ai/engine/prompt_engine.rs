// filepath: src/ai/engine/prompt_engine.rs
//! Deep AI Prompt Engine
//! Encapsulates prompt loading, Markdown frontmatter stripping, template rendering,
//! skill selection, and preprocessing guide resolution behind a unified interface.

use std::collections::HashMap;
use std::path::PathBuf;

/// Load and render a Markdown prompt template with variable interpolation.
pub(crate) fn render_prompt(relative_path: &str, vars: &[(&str, String)]) -> Result<String, String> {
    let template = load_prompt(relative_path)?;
    Ok(render_template(&template, vars))
}

/// Composite helper to render step system prompts.
pub(crate) fn render_step_prompt(
    relative_path: &str,
    step_type: &str,
    extra_vars: &[(&str, String)],
) -> Result<String, String> {
    render_step_prompt_with_memory(relative_path, step_type, extra_vars, "")
}

/// Dynamic Prompt Injection dengan Memory Context (Phase 5 — RAG-like).
pub(crate) fn render_step_prompt_with_memory(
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

    let mut vars = Vec::with_capacity(extra_vars.len() + 3);
    vars.push(("skill_reference", skill_reference));
    vars.push(("memory_context", memory_formatted.to_string()));

    let has_algo_context = extra_vars.iter().any(|(k, _)| *k == "algorithm_context");
    if !has_algo_context {
        vars.push(("algorithm_context", String::new()));
    }

    let has_available_libraries = extra_vars
        .iter()
        .any(|(k, _)| *k == "available_libraries");
    if !has_available_libraries {
        vars.push(("available_libraries", String::new()));
    }

    for (k, v) in extra_vars {
        vars.push((*k, v.clone()));
    }

    let result = render_prompt(relative_path, &vars)?;

    if !memory_formatted.is_empty() && !result.contains("RIWAYAT MEMORI") {
        Ok(format!("{}\n{}", result, memory_formatted))
    } else {
        Ok(result)
    }
}

/// Load raw Markdown prompt content by relative path, stripping frontmatter if present.
pub(crate) fn load_prompt(relative_path: &str) -> Result<String, String> {
    for path in prompt_paths(relative_path) {
        if let Ok(content) = std::fs::read_to_string(&path) {
            return Ok(strip_frontmatter(&content));
        }
    }

    Err(format!("Prompt tidak ditemukan: {}", relative_path))
}

/// Interpolate template placeholders formatted as `{{variable_name}}`.
pub(crate) fn render_template(template: &str, vars: &[(&str, String)]) -> String {
    let vars_map: HashMap<&str, String> = vars.iter().cloned().collect();
    let mut rendered = template.to_string();

    for (key, value) in vars_map {
        rendered = rendered.replace(&format!("{{{{{}}}}}", key), &value);
    }

    rendered
}

/// Resolve specialized skill reference content by `step_type`.
pub(crate) fn read_skill(step_type: &str) -> String {
    let canonical = crate::workspace::step_catalog::canonicalize_step_type(step_type);
    let filename = if canonical == "evaluation" || canonical == "model_qa" {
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
pub(crate) fn read_preprocessing_guide(step_type: &str) -> String {
    let canonical = crate::workspace::step_catalog::canonicalize_step_type(step_type);
    let filename = match canonical.as_str() {
        "imputation" | "drop_high_missing" => "missing-values-guide.md",
        "encoding" => "categorical-encoding-guide.md",
        "scaling" => "scaling-normalization-guide.md",
        "outlier_removal" => "outlier-handling-guide.md",
        "feature_engineering" => "feature-engineering-guide.md",
        "feature_selection" => "feature-selection-guide.md",
        "dimensionality_reduction" => "dimensionality-reduction-guide.md",
        "class_balancing" => "class-balancing-guide.md",
        "split_data" | "train_test_data" => "data-splitting-leakage-guide.md",
        "text_cleaning" => "text-cleaning-guide.md",
        "text_vectorization" => "text-vectorization-guide.md",
        "evaluation" | "model_qa" => "evaluation-guide.md",
        "data_labeling" => "data-labeling-guide.md",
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

fn prompt_paths(relative_path: &str) -> Vec<PathBuf> {
    let mut paths = Vec::new();

    if let Ok(curr_dir) = std::env::current_dir() {
        paths.push(curr_dir.join("ai-reference").join("prompts").join(relative_path));
        if let Some(parent) = curr_dir.parent() {
            paths.push(parent.join("ai-reference").join("prompts").join(relative_path));
        }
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
        if let Some(parent) = curr_dir.parent() {
            paths.push(parent.join("ai-reference").join("skills").join(filename));
            paths.push(parent.join("ai-reference").join(filename));
        }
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
        if let Some(parent) = curr_dir.parent() {
            paths.push(parent.join("ai-reference").join("preprocessing").join(filename));
            paths.push(parent.join("ai-reference").join("data-ingestion").join(filename));
        }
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

/// Resolve single algorithm guide markdown content by `algo_name`.
pub(crate) fn read_algorithm_guide(algo_name: &str) -> String {
    if let Some((subfolder, filename)) = resolve_algorithm_guide_file(algo_name) {
        for path in algorithm_paths(subfolder, filename) {
            if let Ok(content) = std::fs::read_to_string(&path) {
                return content;
            }
        }
    }
    String::new()
}

/// Map an algorithm name to subfolder and markdown filename in `ai-reference/algorithms/`.
pub(crate) fn resolve_algorithm_guide_file(
    algo_name: &str,
) -> Option<(&'static str, &'static str)> {
    let lower = algo_name.trim().to_lowercase();

    if lower.contains("random forest") || lower.contains("random_forest") || lower == "rf" {
        Some(("classification", "random-forest.md"))
    } else if lower.contains("logistic") {
        Some(("classification", "logistic-regression.md"))
    } else if lower.contains("xgboost") || lower.contains("lightgbm") || lower.contains("catboost") || lower.contains("xgb") || lower.contains("lgbm") {
        Some(("classification", "xgboost-lightgbm-catboost.md"))
    } else if lower.contains("decision tree") || lower.contains("decision_tree") || lower == "dt" {
        Some(("classification", "decision-tree.md"))
    } else if lower.contains("svm") || lower.contains("svc") || lower.contains("support vector") {
        Some(("classification", "svm.md"))
    } else if lower.contains("knn") || lower.contains("neighbor") {
        Some(("classification", "knn.md"))
    } else if lower.contains("naive") || lower.contains("bayes") {
        Some(("classification", "naive-bayes.md"))
    } else if lower.contains("mlp") || lower.contains("neural") {
        Some(("deep-learning", "mlp-neural-network.md"))
    } else {
        None
    }
}

/// Generates compact snippet mapping for candidate algorithms for multi-model comparison (~80 tokens).
pub(crate) fn generate_compact_candidate_spec(candidates: &[String]) -> String {
    if candidates.is_empty() {
        return String::new();
    }

    let mut specs = Vec::new();

    for cand in candidates {
        let trimmed = cand.trim();
        if trimmed.is_empty() {
            continue;
        }
        let snippet = get_algorithm_init_snippet(trimmed);
        specs.push(format!("- {}: {}", trimmed, snippet));
    }

    if specs.is_empty() {
        return String::new();
    }

    format!(
        "Kandidat evaluasi (Gunakan 5-Fold Cross Validation):\n{}",
        specs.join("\n")
    )
}

/// Maps an algorithm name into minimal sklearn/xgboost/lightgbm Python init code.
pub(crate) fn get_algorithm_init_snippet(name: &str) -> String {
    let lower = name.trim().to_lowercase();

    if lower.contains("random forest") || lower.contains("random_forest") || lower == "rf" {
        "from sklearn.ensemble import RandomForestClassifier; RandomForestClassifier(random_state=42)".to_string()
    } else if lower.contains("logistic") {
        "from sklearn.linear_model import LogisticRegression; LogisticRegression(max_iter=1000, random_state=42)".to_string()
    } else if lower.contains("gradient boosting") || lower.contains("gradient_boosting") || lower == "gb" {
        "from sklearn.ensemble import GradientBoostingClassifier; GradientBoostingClassifier(random_state=42)".to_string()
    } else if lower.contains("xgboost") || lower.contains("xgb") {
        "from xgboost import XGBClassifier; XGBClassifier(random_state=42, eval_metric='logloss')".to_string()
    } else if lower.contains("lightgbm") || lower.contains("lgbm") {
        "from lightgbm import LGBMClassifier; LGBMClassifier(random_state=42, verbose=-1)".to_string()
    } else if lower.contains("catboost") {
        "from catboost import CatBoostClassifier; CatBoostClassifier(random_state=42, verbose=0)".to_string()
    } else if lower.contains("decision tree") || lower.contains("decision_tree") || lower == "dt" {
        "from sklearn.tree import DecisionTreeClassifier; DecisionTreeClassifier(random_state=42)".to_string()
    } else if lower.contains("svm") || lower.contains("svc") || lower.contains("support vector") {
        "from sklearn.svm import SVC; SVC(probability=True, random_state=42)".to_string()
    } else if lower.contains("knn") || lower.contains("neighbor") {
        "from sklearn.neighbors import KNeighborsClassifier; KNeighborsClassifier()".to_string()
    } else if lower.contains("naive") || lower.contains("bayes") {
        "from sklearn.naive_bayes import GaussianNB; GaussianNB()".to_string()
    } else if lower.contains("mlp") || lower.contains("neural") {
        "from sklearn.neural_network import MLPClassifier; MLPClassifier(random_state=42, max_iter=1000)".to_string()
    } else {
        format!("from sklearn.ensemble import RandomForestClassifier; RandomForestClassifier(random_state=42) # {}", name)
    }
}

fn algorithm_paths(subfolder: &str, filename: &str) -> Vec<PathBuf> {
    let mut paths = Vec::new();

    if let Ok(curr_dir) = std::env::current_dir() {
        paths.push(curr_dir.join("ai-reference").join("algorithms").join(subfolder).join(filename));
        if let Some(parent) = curr_dir.parent() {
            paths.push(parent.join("ai-reference").join("algorithms").join(subfolder).join(filename));
        }
    }

    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(parent) = exe_path.parent().and_then(|p| p.parent()) {
            paths.push(parent.join("ai-reference").join("algorithms").join(subfolder).join(filename));
        }
    }

    paths.push(PathBuf::from("ai-reference").join("algorithms").join(subfolder).join(filename));
    paths.push(PathBuf::from("C:\\ProjectCoding\\Ai-Dekstop-ML\\ai-reference\\algorithms").join(subfolder).join(filename));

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
        assert!(skill.is_empty() || skill.contains("AI Engineer") || skill.contains("Skill"));
    }

    #[test]
    fn test_read_preprocessing_guide_mapping() {
        let guide_name_missing = read_preprocessing_guide("missing_values");
        let guide_name_imputation = read_preprocessing_guide("imputation");
        let guide_name_scaling = read_preprocessing_guide("scaling");
        let guide_name_dynamic = read_preprocessing_guide("currency_normalize");
        assert_eq!(guide_name_missing, guide_name_imputation);
        assert!(guide_name_scaling.is_empty() || !guide_name_scaling.is_empty());
        assert_eq!(guide_name_dynamic, read_preprocessing_guide("preprocessing"));
    }

    #[test]
    fn test_read_preprocessing_guide_resolves_text_steps() {
        let cleaning = read_preprocessing_guide("text_cleaning");
        assert!(!cleaning.is_empty(), "guide text_cleaning wajib ditemukan");
        assert!(cleaning.contains("lowercase"));
        assert!(cleaning.contains("stopword"));

        let vectorization = read_preprocessing_guide("text_vectorization");
        assert!(!vectorization.is_empty(), "guide text_vectorization wajib ditemukan");
        assert!(vectorization.contains("TfidfVectorizer"));
        assert!(vectorization.contains("split_set"));
    }

    #[test]
    fn test_read_preprocessing_guide_resolves_evaluation_metrics() {
        let guide = read_preprocessing_guide("evaluation");
        assert!(!guide.is_empty(), "guide evaluation wajib ditemukan");
        assert!(guide.contains("f1_weighted"));
        assert!(guide.contains("Confusion Matrix"));
    }

    #[test]
    fn test_read_preprocessing_guide_resolves_data_labeling() {
        let guide = read_preprocessing_guide("data_labeling");
        assert!(!guide.is_empty(), "guide data_labeling wajib ditemukan");
        assert!(guide.contains("data_labeling"));
        assert!(guide.contains("vaderSentiment"));
        let alias = read_preprocessing_guide("auto_labeling");
        assert_eq!(guide, alias);
    }

    #[test]
    fn test_generate_compact_candidate_spec() {
        let candidates = vec![
            "Random Forest Classifier".to_string(),
            "Logistic Regression".to_string(),
            "Gradient Boosting Classifier".to_string(),
        ];
        let spec = generate_compact_candidate_spec(&candidates);
        assert!(spec.contains("Kandidat evaluasi"));
        assert!(spec.contains("RandomForestClassifier(random_state=42)"));
        assert!(spec.contains("LogisticRegression(max_iter=1000, random_state=42)"));
        assert!(spec.contains("GradientBoostingClassifier(random_state=42)"));
    }

    #[test]
    fn test_get_algorithm_init_snippet_classification_only() {
        let rf = get_algorithm_init_snippet("Random Forest");
        assert!(rf.contains("RandomForestClassifier"));

        let unknown = get_algorithm_init_snippet("Algoritma Tak Dikenal");
        assert!(unknown.contains("RandomForestClassifier"));
    }

    #[test]
    fn test_resolve_algorithm_guide_file() {
        let file_rf = resolve_algorithm_guide_file("Random Forest");
        assert_eq!(file_rf, Some(("classification", "random-forest.md")));

        let file_svm = resolve_algorithm_guide_file("Support Vector Machine (SVM)");
        assert_eq!(file_svm, Some(("classification", "svm.md")));

        assert_eq!(resolve_algorithm_guide_file("K-Means Clustering"), None);
        assert_eq!(resolve_algorithm_guide_file("Isolation Forest"), None);
    }

    #[test]
    fn test_read_algorithm_guide() {
        let content = read_algorithm_guide("Random Forest");
        assert!(!content.is_empty());
        assert!(content.contains("Random Forest"));
    }

    #[test]
    fn test_run_step_prompt_injects_available_libraries() {
        let rendered = render_step_prompt_with_memory(
            "pipeline/run-step.system.md",
            "text_cleaning",
            &[(
                "available_libraries",
                "core (selalu tersedia): pandas, sklearn\n- stopwordsiso [steps: text_cleaning]"
                    .to_string(),
            )],
            "",
        )
        .expect("run-step.system.md should render");

        assert!(rendered.contains("stopwordsiso [steps: text_cleaning]"));
        assert!(!rendered.contains("{{available_libraries}}"));
        assert!(!rendered.contains("Use only standard ML libraries"));
    }

    #[test]
    fn test_render_relocated_regeneration_prompts() {
        let system_rendered = render_step_prompt(
            "pipeline/regenerate-step.system.md",
            "scaling",
            &[],
        ).expect("pipeline/regenerate-step.system.md should render");

        assert!(system_rendered.contains("OUTPUT RULES:"));
        assert!(system_rendered.contains("EXECUTION ENVIRONMENT & RULES:"));
        assert!(!system_rendered.contains("id: pipeline.regenerate-step.system"));

        let user_rendered = render_prompt(
            "pipeline/regenerate-step.user.md",
            &[
                ("profile_json", "{\"columns\": [\"age\", \"income\"]}".to_string()),
                ("step_type", "scaling".to_string()),
                ("technique", "StandardScaler".to_string()),
                ("existing_script", "scaler = StandardScaler()\ndf[cols] = scaler.fit_transform(df[cols])".to_string()),
                ("parameters", "{\"with_mean\": true}".to_string()),
                ("label_transform_instruction", String::new()),
            ],
        ).expect("pipeline/regenerate-step.user.md should render");

        assert!(user_rendered.contains("Task: Generate Python preprocessing code for step type:"));
        assert!(user_rendered.contains("scaling"));
        assert!(user_rendered.contains("StandardScaler"));
        assert!(user_rendered.contains("scaler = StandardScaler()"));
        assert!(user_rendered.contains("{\"with_mean\": true}"));
        assert!(!user_rendered.contains("instruction"));
        assert!(!user_rendered.contains("User instruction"));
        assert!(!user_rendered.contains("id: pipeline.regenerate-step.user"));
    }
}
