// filepath: src/ai/prompts.rs

use crate::ai::prompt_loader::{load_prompt, render_template};

pub fn render_prompt(relative_path: &str, vars: &[(&str, String)]) -> Result<String, String> {
    let template = load_prompt(relative_path)?;
    Ok(render_template(&template, vars))
}
