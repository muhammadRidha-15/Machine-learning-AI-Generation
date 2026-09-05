// filepath: src/commands/memory.rs
//! Tauri IPC Commands untuk Phase 5 — AI Memory & Self-Learning System.
//!
//! Menyediakan 9 endpoint Tauri IPC yang menghubungkan frontend UI dengan engine memori backend:
//! 1. `cmd_get_memory_stats`
//! 2. `cmd_get_episodic_memories`
//! 3. `cmd_query_relevant_memories`
//! 4. `cmd_get_pending_prompt_patches`
//! 5. `cmd_review_prompt_patch`
//! 6. `cmd_clear_memory`
//! 7. `cmd_save_custom_step_to_memory`
//! 8. `cmd_get_chat_context`
//! 9. `cmd_upsert_chat_context`
//!
//! Catatan Token Usage: Seluruh command IPC di file ini zero-AI-call (hanya database SQLite)
//! sehingga tidak memerlukan pelacakan token tambahan.

use tauri::State;
use crate::models::DatasetProfile;
use crate::models::memory::{
    ChatContextSnippet, EpisodicMemoryRecord, MemoryStats, ProceduralSnippet,
    PromptPatch, RelevantMemories, SaveCustomStepInput, UpsertChatContextInput,
};
use crate::state::AppState;

/// 1. Mengambil statistik jumlah entri di seluruh 5 tabel memori.
#[tauri::command]
pub async fn cmd_get_memory_stats(
    state: State<'_, AppState>,
) -> Result<MemoryStats, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.get_memory_stats().map_err(|e| e.to_string())
}

/// 2. Mengambil riwayat eksperimen episodik terbaru.
#[tauri::command]
pub async fn cmd_get_episodic_memories(
    limit: Option<usize>,
    state: State<'_, AppState>,
) -> Result<Vec<EpisodicMemoryRecord>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.get_episodic_memories(limit.unwrap_or(20))
        .map_err(|e| e.to_string())
}

/// 3. Query pencarian memori relevan (RAG-like retrieval).
#[tauri::command]
pub async fn cmd_query_relevant_memories(
    step_type: Option<String>,
    problem_type: String,
    dataset_profile_json: Option<String>,
    state: State<'_, AppState>,
) -> Result<RelevantMemories, String> {
    let profile: Option<DatasetProfile> = dataset_profile_json
        .and_then(|json| serde_json::from_str(&json).ok());

    let db = state.db.lock().map_err(|e| e.to_string())?;

    let memories = crate::ai::memory_retriever::retrieve_relevant_memories(
        &db,
        &problem_type,
        step_type.as_deref(),
        profile.as_ref(),
        &[],
    );

    Ok(memories)
}

/// 4. Mengambil daftar patch prompt yang sedang menunggu review user.
#[tauri::command]
pub async fn cmd_get_pending_prompt_patches(
    state: State<'_, AppState>,
) -> Result<Vec<PromptPatch>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.get_pending_prompt_patches().map_err(|e| e.to_string())
}

/// 5. Memproses keputusan pengguna terhadap usulan patch (Human-in-the-Loop).
/// Jika approved=true, perbarui file Markdown di `ai-reference/prompts/`.
#[tauri::command]
pub async fn cmd_review_prompt_patch(
    patch_id: i64,
    approved: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let patch = {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        let patches = db.get_pending_prompt_patches().map_err(|e| e.to_string())?;
        patches.into_iter().find(|p| p.id == patch_id)
            .ok_or_else(|| format!("Prompt patch #{} tidak ditemukan atau sudah diproses", patch_id))?
    };

    if approved {
        let target_file_path = std::path::PathBuf::from(&patch.target_file);
        if target_file_path.exists() {
            if let Ok(existing_content) = std::fs::read_to_string(&target_file_path) {
                let updated = if let Some(ref orig) = patch.original_snippet {
                    existing_content.replace(orig, &patch.proposed_snippet)
                } else {
                    format!("{}\n\n<!-- Auto-Patch Human-Approved -->\n{}\n", existing_content, patch.proposed_snippet)
                };
                let _ = std::fs::write(&target_file_path, updated);
            }
        }
    }

    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.review_prompt_patch(patch_id, approved)
        .map_err(|e| format!("Gagal mengupdate status patch: {}", e))
}

/// 6. Menghapus memori lokal berdasarkan tipe ("procedural", "episodic", "failure", "chat_context", "all").
#[tauri::command]
pub async fn cmd_clear_memory(
    memory_type: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.clear_memory(&memory_type).map_err(|e| e.to_string())
}

/// 7. Menyimpan step kustom buatan user ke procedural memory (auto-save pada peningkatan skor).
#[tauri::command]
pub async fn cmd_save_custom_step_to_memory(
    step_type: String,
    step_name: String,
    python_script: String,
    trigger_condition: String,
    dataset_pattern_json: Option<String>,
    score_improvement: f64,
    session_id: String,
    state: State<'_, AppState>,
) -> Result<i64, String> {
    let input = SaveCustomStepInput {
        step_type,
        step_name,
        python_script,
        trigger_condition,
        dataset_pattern: dataset_pattern_json,
        score_improvement,
        session_id,
        is_user_created: true,
        is_library_validated: false,
        validation_reasoning: None,
    };

    let db = state.db.lock().map_err(|e| e.to_string())?;
    crate::ai::self_learning::save_user_step_on_improvement(&db, &input)?
        .ok_or_else(|| "Custom step tidak memenuhi kriteria penyimpanan".to_string())
}

/// 8. Mengambil konteks chat yang relevan (Mem0-like).
#[tauri::command]
pub async fn cmd_get_chat_context(
    query_keywords: Vec<String>,
    limit: Option<usize>,
    state: State<'_, AppState>,
) -> Result<Vec<ChatContextSnippet>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.get_relevant_chat_contexts(&query_keywords, limit.unwrap_or(5))
        .map_err(|e| e.to_string())
}

/// 9. Menyimpan atau memperbarui satu konteks chat (upsert Mem0-like).
#[tauri::command]
pub async fn cmd_upsert_chat_context(
    context_type: String,
    context_key: String,
    context_value: String,
    session_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let input = UpsertChatContextInput {
        context_type,
        context_key,
        context_value,
        session_id,
    };

    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.upsert_chat_context(&input).map_err(|e| e.to_string())
}

/// 10. Menghapus satu konteks chat spesifik berdasarkan key (Mem0-like).
#[tauri::command]
pub async fn cmd_delete_chat_context(
    context_key: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.delete_chat_context_by_key(&context_key)
        .map_err(|e| e.to_string())
}

/// 11. Mengambil semua step library yang sudah tervalidasi (`is_library_validated = 1`).
#[tauri::command]
pub async fn cmd_get_library_steps(
    limit: Option<usize>,
    state: State<'_, AppState>,
) -> Result<Vec<ProceduralSnippet>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.get_validated_library_steps(limit.unwrap_or(50))
        .map_err(|e| e.to_string())
}

/// 12. Menghapus satu step dari library berdasarkan ID.
#[tauri::command]
pub async fn cmd_delete_library_step(
    id: i64,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.conn
        .execute("DELETE FROM procedural_memory WHERE id = ?1", [id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// 13. Mengambil statistik memori lengkap termasuk `library_validated_count`.
#[tauri::command]
pub async fn cmd_get_library_stats(
    state: State<'_, AppState>,
) -> Result<MemoryStats, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.get_memory_stats().map_err(|e| e.to_string())
}
