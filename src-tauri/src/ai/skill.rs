use std::path::PathBuf;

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
