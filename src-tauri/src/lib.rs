mod ai;
mod commands;
mod db;
mod diagnostics;
mod mcp;
mod models;
mod security;
mod sidecar;
mod state;
mod workspace;

use db::Database;
use state::AppState;
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    Manager,
};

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
    let diagnostic_writer = diagnostics::bootstrap();
    let app = tauri::Builder::default()
        .setup(|app| {
            let db_path = app
                .path()
                .app_data_dir()
                .expect("Failed to get app data dir")
                .join("app.db");

            std::fs::create_dir_all(db_path.parent().unwrap())
                .expect("Failed to create app data dir");

            let db = Database::open(&db_path).expect("Failed to open SQLite database");

            let artifact_root = app
                .path()
                .app_data_dir()
                .expect("Failed to get app data dir")
                .join("project-artifacts");
            let app_state = AppState::new_with_artifact_root(db, artifact_root)
                .map_err(|e| Box::<dyn std::error::Error>::from(e))?;
            {
                let db = app_state
                    .db()
                    .map_err(|e| Box::<dyn std::error::Error>::from(e))?;
                let active_p = db
                    .get_active_provider()
                    .unwrap_or_else(|_| "9router".to_string());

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
                                        nr.base_url =
                                            base_url.trim().trim_end_matches('/').to_string();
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
            setup_project_tray(app)?;

            // Spawn MCP server (stdio transport, background task)
            // CATATAN: stdout dikuasai rmcp saat MCP aktif — jangan println! ke stdout.
            {
                let mcp_state = std::sync::Arc::new(
                    app.state::<AppState>().inner().clone(),
                );
                tauri::async_runtime::spawn(async move {
                    if let Err(e) = crate::mcp::start(mcp_state).await {
                        eprintln!("[MCP] server error: {e}");
                    }
                });
            }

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
                        if let Ok(db) = s.db() {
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
        .build(tauri::generate_context!())
        .expect("error while building Tauri application");

    app.run(|app_handle, event| {
        if let tauri::RunEvent::ExitRequested { api, .. } = event {
            let should_exit = app_handle
                .state::<AppState>()
                .close_guard()
                .map(|mut registry| registry.consume_shutdown_permission())
                .unwrap_or(false);
            if !should_exit {
                api.prevent_exit();
                let _ = crate::commands::project_close_guard::request_application_close(
                    app_handle,
                    crate::workspace::close_guard::CloseGuardKind::Quit,
                );
            }
        }
    });
    if let Some(writer) = diagnostic_writer {
        let _ = writer.shutdown(std::time::Duration::from_millis(500));
    }
}

fn setup_project_tray(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let quit = MenuItem::with_id(app, "project-safe-quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&quit])?;
    TrayIconBuilder::with_id("project-controls")
        .menu(&menu)
        .on_menu_event(|app_handle, event| {
            if event.id().as_ref() == "project-safe-quit" {
                let _ = crate::commands::project_close_guard::request_application_close(
                    app_handle,
                    crate::workspace::close_guard::CloseGuardKind::TrayQuit,
                );
            }
        })
        .build(app)?;
    Ok(())
}
