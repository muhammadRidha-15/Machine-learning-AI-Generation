mod ai;
mod commands;
mod db;
mod models;
mod sidecar;
mod state;
mod workspace;

use db::Database;
use state::AppState;
use tauri::Manager;

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[tauri::command]
async fn cmd_ping_sidecar(state: tauri::State<'_, AppState>) -> Result<String, String> {
    state
        .python_client
        .ping()
        .await
        .map(|_| "ok".to_string())
        .map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let db_path = app
                .path()
                .app_data_dir()
                .expect("Failed to get app data dir")
                .join("app.db");

            std::fs::create_dir_all(db_path.parent().unwrap())
                .expect("Failed to create app data dir");

            let db = Database::open(&db_path).expect("Failed to open SQLite database");

            let app_state = AppState::new(db);
            {
                let db = app_state.db.lock().expect("db lock");
                if let Ok(Some(key)) = db.get_api_key("9router") {
                    if !key.is_empty() {
                        let mut router = app_state.ai_router.lock().expect("router lock");
                        router.nine_router =
                            Some(crate::ai::router9_client::NineRouterClient::new(key));
                    }
                }
                let _ = crate::ai::chat_memory::apply_startup_decay(&db);
            }

            app.manage(app_state);

            let app_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let s = app_handle.state::<AppState>();
                let _ = crate::commands::settings::auto_select_model(&s).await;
            });

            // Periodic WAL Checkpoint (setiap 3 menit)
            let checkpoint_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let mut interval = tokio::time::interval(std::time::Duration::from_secs(180));
                loop {
                    interval.tick().await;
                    if let Some(s) = checkpoint_handle.try_state::<AppState>() {
                        if let Ok(db) = s.db.lock() {
                            let _ = db.conn.execute_batch("PRAGMA wal_checkpoint(PASSIVE);");
                        }
                    }
                }
            });

            Ok(())
        })
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(commands::registry::generate_handler())
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
