# Rust Backend — Tauri Commands

## Daftar Tauri Commands

```rust
// src-tauri/src/commands/registry.rs

pub fn generate_handler() -> impl Fn(Invoke) -> bool {
    tauri::generate_handler![
        crate::greet,
        crate::cmd_ping_sidecar,

        // Pipeline commands
        crate::commands::pipeline::upload::cmd_upload_csv,
        crate::commands::pipeline::upload::cmd_profile_secondary_csv,
        crate::commands::pipeline::upload::cmd_sync_secondary_csvs,
        crate::commands::pipeline::interview::cmd_interview_chat,
        crate::commands::pipeline::objective::cmd_interpret_objective,
        crate::commands::pipeline::objective::cmd_finalize_objective,
        crate::commands::pipeline::planning::cmd_plan_pipeline,
        crate::commands::pipeline::execution::cmd_run_step,
        crate::commands::pipeline::execution::cmd_get_session_preview,
        crate::commands::pipeline::execution::cmd_reset_session_kernel,
        crate::commands::pipeline::decisions::cmd_approve_step,
        crate::commands::pipeline::decisions::cmd_skip_step,
        crate::commands::pipeline::algorithm::cmd_recommend_algorithm,
        crate::commands::pipeline::algorithm::cmd_validate_algorithm,
        crate::commands::pipeline::algorithm::cmd_get_dataset_algorithms,
        crate::commands::pipeline::step_mutation::cmd_insert_step,
        crate::commands::pipeline::step_mutation::cmd_delete_step,
        crate::commands::pipeline::step_mutation::cmd_generate_custom_step_script,
        crate::commands::pipeline::step_mutation::cmd_analyze_custom_step,
        crate::commands::pipeline::step_mutation::cmd_save_step_script,
        crate::commands::pipeline::export::cmd_export_file,
        crate::commands::pipeline::export::cmd_export_dataset_from_session,
        crate::commands::pipeline::export::cmd_end_python_session,
        crate::commands::pipeline::export::cmd_finalize_session,
        crate::commands::pipeline::session::cmd_list_sessions,
        crate::commands::pipeline::session::cmd_load_session,
        crate::commands::pipeline::session::cmd_get_column_advisor,

        // Chat commands
        crate::commands::chat::send::cmd_send_chat,
        crate::commands::chat::actions::cmd_apply_chat_action,
        crate::commands::chat::actions::cmd_check_ai_status,

        // Multi-Provider AI Settings commands (TICK-701)
        crate::commands::settings::cmd_get_provider_config,
        crate::commands::settings::cmd_set_provider_config,
        crate::commands::settings::cmd_fetch_provider_models,
        crate::commands::settings::cmd_get_active_provider,
        crate::commands::settings::cmd_set_active_provider,
        crate::commands::settings::cmd_test_provider_connection,
        crate::commands::settings::cmd_set_9router_key,
        crate::commands::settings::cmd_fetch_9router_models,
        crate::commands::settings::cmd_set_9router_model,
        crate::commands::settings::cmd_get_9router_key_hint,
        crate::commands::settings::cmd_set_gemini_key,
        crate::commands::settings::cmd_get_gemini_key_hint,
        crate::commands::settings::cmd_test_connection,
        crate::commands::settings::cmd_has_9router_key,
        crate::commands::settings::cmd_get_active_model,

        // Memory commands (Phase 5)
        crate::commands::memory::cmd_get_memory_stats,
        crate::commands::memory::cmd_get_episodic_memories,
        crate::commands::memory::cmd_query_relevant_memories,
        crate::commands::memory::cmd_get_pending_prompt_patches,
        crate::commands::memory::cmd_review_prompt_patch,
        crate::commands::memory::cmd_clear_memory,
        crate::commands::memory::cmd_save_custom_step_to_memory,
        crate::commands::memory::cmd_get_chat_context,
        crate::commands::memory::cmd_upsert_chat_context,
        crate::commands::memory::cmd_delete_chat_context,
        crate::commands::memory::cmd_get_library_steps,
        crate::commands::memory::cmd_delete_library_step,
        crate::commands::memory::cmd_get_library_stats,

        // Token usage commands
        crate::commands::token::cmd_get_token_usage,
        crate::commands::token::cmd_reset_token_usage,

        // Model training commands
        crate::commands::model::train_model,
        crate::commands::model::cmd_export_trained_model,

        // Package manager commands
        crate::commands::packages::cmd_list_installed_packages,
        crate::commands::packages::cmd_check_package_status,
        crate::commands::packages::cmd_install_package,
        crate::commands::packages::cmd_uninstall_package,
    ]
}
```

---

## Command Implementations

### Multi-Provider AI Settings Commands (`commands/settings.rs`)

```rust
#[tauri::command]
pub async fn cmd_get_provider_config(
    provider: String,
    state: State<'_, AppState>,
) -> Result<ProviderConfig, String> {
    let db = state.db()?;
    db.get_provider_config(&provider).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_set_provider_config(
    provider: String,
    api_key: Option<String>,
    model: Option<String>,
    base_url: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    // Simpan ke SQLite ai_config via fallible state.db()? & update in-memory Router9
    ...
}

#[tauri::command]
pub async fn cmd_set_active_provider(
    provider: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let db = state.db()?;
    db.set_active_provider(&provider).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_test_provider_connection(
    provider: String,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    let router = state.ai_router()?.clone();
    router.test_provider_connection(&provider).await
        .map(|_| true)
        .map_err(|e| e.to_string())
}

### Column Advisor & Session Commands (`commands/pipeline/session.rs`)

```rust
#[tauri::command]
pub async fn cmd_get_column_advisor(
    state: State<'_, AppState>,
) -> Result<Option<Vec<ColumnAdvisorResult>>, String> {
    Ok(state.session.get_column_advisor())
}
```

### Library Steps Commands (`commands/memory.rs`)

```rust
#[tauri::command]
pub async fn cmd_get_library_steps(
    state: State<'_, AppState>,
) -> Result<Vec<LibraryStepItem>, String> {
    let db = state.db()?;
    db.get_library_steps().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_delete_library_step(
    id: i64,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    let db = state.db()?;
    db.delete_library_step(id).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_get_library_stats(
    state: State<'_, AppState>,
) -> Result<LibraryStats, String> {
    let db = state.db()?;
    db.get_library_stats().map_err(|e| e.to_string())
}
```
```
