mod state;
mod commands;
mod ai;
mod db;
mod sidecar;
mod utils;

use state::AppState;
use db::Database;
use tauri::Manager;
use commands::pipeline::{
    cmd_upload_csv, cmd_plan_pipeline, cmd_run_step, cmd_approve_step, cmd_skip_step,
    cmd_interpret_objective, cmd_export_file, cmd_export_dataset_from_session, cmd_end_python_session
};
use commands::settings::{cmd_set_9router_key, cmd_fetch_9router_models, cmd_set_9router_model, cmd_get_9router_key_hint, cmd_set_gemini_key, cmd_get_gemini_key_hint, cmd_test_connection, cmd_set_active_provider, cmd_has_9router_key, cmd_get_active_model};
use commands::ai::{cmd_send_chat, cmd_check_ai_status, cmd_apply_chat_action};

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[tauri::command]
async fn cmd_ping_sidecar(
    state: tauri::State<'_, AppState>,
) -> Result<String, String> {
    state.python_client
        .ping()
        .await
        .map(|_| "ok".to_string())
        .map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let db_path = app.path()
                .app_data_dir()
                .expect("Failed to get app data dir")
                .join("app.db");

            std::fs::create_dir_all(db_path.parent().unwrap())
                .expect("Failed to create app data dir");

            let db = Database::open(&db_path)
                .expect("Failed to open SQLite database");

            let app_state = AppState::new(db);
            {
                let db = app_state.db.lock().expect("db lock");
                if let Ok(Some(key)) = db.get_api_key("9router") {
                    if !key.is_empty() {
                        drop(db);
                        let mut router = app_state.ai_router.lock().expect("router lock");
                        router.nine_router = Some(
                            crate::ai::router9_client::NineRouterClient::new(key)
                        );
                    }
                }
            }

            app.manage(app_state);

            let app_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let s = app_handle.state::<AppState>();
                let _ = crate::commands::settings::auto_select_model(&s).await;
            });

            Ok(())
        })
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            greet,
            cmd_ping_sidecar,
            cmd_upload_csv,
            cmd_interpret_objective,
            cmd_plan_pipeline,
            cmd_run_step,
            cmd_approve_step,
            cmd_skip_step,
            cmd_set_9router_key,
            cmd_fetch_9router_models,
            cmd_set_9router_model,
            cmd_get_9router_key_hint,
            cmd_set_gemini_key,
            cmd_get_gemini_key_hint,
            cmd_test_connection,
            cmd_set_active_provider,
            cmd_send_chat,
            cmd_apply_chat_action,
            cmd_check_ai_status,
            cmd_has_9router_key,
            cmd_get_active_model,
            cmd_export_file,
            cmd_export_dataset_from_session,
            cmd_end_python_session,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
