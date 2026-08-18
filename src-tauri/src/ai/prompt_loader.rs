// filepath: src/ai/prompt_loader.rs

use std::collections::HashMap;
use std::path::PathBuf;

pub fn load_prompt(relative_path: &str) -> Result<String, String> {
    for path in prompt_paths(relative_path) {
        if let Ok(content) = std::fs::read_to_string(&path) {
            return Ok(strip_frontmatter(&content));
        }
    }

    Err(format!("Prompt tidak ditemukan: {}", relative_path))
}

pub fn render_template(template: &str, vars: &[(&str, String)]) -> String {
    let vars: HashMap<&str, String> = vars.iter().cloned().collect();
    let mut rendered = template.to_string();

    for (key, value) in vars {
        rendered = rendered.replace(&format!("{{{{{}}}}}", key), &value);
    }

    rendered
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
