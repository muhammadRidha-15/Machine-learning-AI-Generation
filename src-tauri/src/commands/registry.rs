// filepath: src/commands/registry.rs

use tauri::ipc::Invoke;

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
        // Chat commands
        crate::commands::chat::send::cmd_send_chat,
        crate::commands::chat::actions::cmd_apply_chat_action,
        crate::commands::chat::actions::cmd_check_ai_status,
        // Settings commands
        crate::commands::settings::cmd_set_9router_key,
        crate::commands::settings::cmd_fetch_9router_models,
        crate::commands::settings::cmd_set_9router_model,
        crate::commands::settings::cmd_get_9router_key_hint,
        crate::commands::settings::cmd_set_gemini_key,
        crate::commands::settings::cmd_get_gemini_key_hint,
        crate::commands::settings::cmd_test_connection,
        crate::commands::settings::cmd_set_active_provider,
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
