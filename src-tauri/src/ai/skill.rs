pub fn read_skill(step_type: &str) -> String {
    let filename = if step_type == "evaluation" || step_type == "model_qa" {
        "specialized-model-qa.md"
    } else {
        "engineering-ai-engineer.md"
    };

    let mut paths = Vec::new();

    if let Ok(curr_dir) = std::env::current_dir() {
        paths.push(curr_dir.join("ai-reference").join(filename).to_string_lossy().to_string());
    }

    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(parent) = exe_path.parent().and_then(|p| p.parent()) {
            paths.push(parent.join("ai-reference").join(filename).to_string_lossy().to_string());
        }
    }

    paths.push(format!("ai-reference/{}", filename));
    paths.push(format!("C:\\ProjectCoding\\Ai-Dekstop-ML\\ai-reference\\{}", filename));

    for path in paths {
        if let Ok(content) = std::fs::read_to_string(&path) {
            return content;
        }
    }

    String::new()
}
