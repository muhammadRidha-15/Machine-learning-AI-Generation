// filepath: src/commands/pipeline/execution/ast_retry.rs

use crate::sidecar::client::ScriptValidation;
use crate::state::AppState;

use super::truncate_text_bytes;

pub(super) const MAX_AST_RETRIES: u32 = 5;
const AST_RETRY_PROMPT_MAX_BYTES: usize = 8192;

fn numbered_code(code: &str) -> String {
    code.lines()
        .enumerate()
        .map(|(index, line)| format!("{:>4}: {}", index + 1, line))
        .collect::<Vec<_>>()
        .join("\n")
}

fn allowed_imports_prompt(allowed_imports: &[String]) -> String {
    if allowed_imports.is_empty() {
        return "gunakan hanya modul yang tercantum pada bagian available_libraries di system prompt"
            .to_string();
    }
    allowed_imports.join(", ")
}

pub(super) fn build_ast_retry_prompt(
    base_prompt: &str,
    retry: u32,
    rejected_code: &str,
    rejection: &str,
    allowed_imports: &[String],
) -> String {
    let rejected = truncate_text_bytes(&numbered_code(rejected_code), AST_RETRY_PROMPT_MAX_BYTES);
    let allowed_imports = allowed_imports_prompt(allowed_imports);
    format!(
        "{base_prompt}\n\n## Perbaikan Validasi AST\nPercobaan perbaikan AST ke-{retry} dari {MAX_AST_RETRIES}.\nSkrip sebelumnya ditolak oleh validator AST. Perbaiki pelanggaran berikut dan jangan ulangi.\n\nSkrip yang ditolak (dengan nomor baris):\n```python\n{rejected}\n```\n\nAlasan penolakan terakhir:\n{rejection}\n\nDaftar impor yang diizinkan oleh validator AST: {allowed_imports}.\nDilarang: impor relatif, impor di luar daftar yang diizinkan, serta panggilan/refleksi eval, exec, compile, __import__, open, globals, locals, __builtins__, __globals__, __subclasses__.\nKembalikan tetap JSON valid berisi explanation, code, parameters sesuai format system prompt."
    )
}

pub(super) async fn validate_generated_script_outcome(
    state: &AppState,
    step_type: &str,
    code: &str,
) -> ScriptValidation {
    if code.trim().is_empty() {
        return match state
            .python_client
            .validate_script_outcome("", "", Some(step_type))
            .await
        {
            ScriptValidation::Valid { allowed_imports, .. }
            | ScriptValidation::Rejected { allowed_imports, .. } => ScriptValidation::Rejected {
                message: "Skrip AI kosong.".into(),
                allowed_imports,
            },
            ScriptValidation::Transport(message) => ScriptValidation::Transport(message),
        };
    }
    state
        .python_client
        .validate_script_outcome("", code, Some(step_type))
        .await
}

pub(super) async fn validate_generated_script(
    state: &AppState,
    step_type: &str,
    code: &str,
) -> Result<(), String> {
    match validate_generated_script_outcome(state, step_type, code).await {
        ScriptValidation::Valid { .. } => Ok(()),
        ScriptValidation::Rejected { message, .. } | ScriptValidation::Transport(message) => {
            Err(format!("Validasi skrip AI gagal: {message}"))
        }
    }
}
