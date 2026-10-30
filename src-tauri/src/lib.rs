mod ai;
mod commands;
mod db;
mod models;
mod security;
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

            let artifact_root = app.path().app_data_dir()
                .expect("Failed to get app data dir")
                .join("project-artifacts");
            let app_state = AppState::new_with_artifact_root(db, artifact_root)
                .map_err(|e| Box::<dyn std::error::Error>::from(e))?;
            {
                let db = app_state
                    .db()
                    .map_err(|e| Box::<dyn std::error::Error>::from(e))?;
                let active_p = db.get_active_provider().unwrap_or_else(|_| "9router".to_string());

                {
                    let mut router = app_state
                        .ai_router()
                        .map_err(|e| Box::<dyn std::error::Error>::from(e))?;
                    router.active_provider = active_p;

                    if let Ok(conf) = db.get_provider_config("9router") {
                        if let Some(key) = conf.api_key {
                            if !key.is_empty() {
                                let mut nr = crate::ai::router9_client::NineRouterClient::new(key);
                                if let Some(base_url) = conf.base_url {
                                    if !base_url.trim().is_empty() {
                                        nr.base_url = base_url.trim().trim_end_matches('/').to_string();
                                    }
                                }
                                if !conf.selected_model.is_empty() {
                                    nr = nr.with_model(conf.selected_model);
                                }
                                router.nine_router = Some(nr);
                            }
                        }
                    }

                    if let Ok(conf) = db.get_provider_config("gemini") {
                        if let Some(key) = conf.api_key {
                            if !key.is_empty() {
                                router.gemini = Some(crate::ai::gemini::GeminiClient::new(key));
                            }
                        }
                    }

                    if let Ok(conf) = db.get_provider_config("claude") {
                        if let Some(key) = conf.api_key {
                            if !key.is_empty() {
                                let mut c = crate::ai::claude::ClaudeClient::new(key);
                                if !conf.selected_model.is_empty() {
                                    c = c.with_model(conf.selected_model);
                                }
                                router.claude = Some(c);
                            }
                        }
                    }

                    if let Ok(conf) = db.get_provider_config("openai") {
                        if let Some(key) = conf.api_key {
                            if !key.is_empty() {
                                let mut o = crate::ai::openai::OpenAIClient::new(key);
                                if !conf.selected_model.is_empty() {
                                    o = o.with_model(conf.selected_model);
                                }
                                router.openai = Some(o);
                            }
                        }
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
