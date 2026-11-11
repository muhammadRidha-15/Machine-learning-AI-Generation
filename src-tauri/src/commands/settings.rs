// filepath: src/commands/settings.rs

use tauri::State;
use crate::state::AppState;
use crate::db::ai_config::ProviderConfig;
use crate::ai::claude::ClaudeClient;
use crate::ai::gemini::GeminiClient;
use crate::ai::openai::OpenAIClient;
use crate::ai::router9_client::NineRouterClient;

fn apply_nine_router_base_url(
    client: &mut NineRouterClient,
    requested: Option<&str>,
    persisted: Option<&str>,
) {
    if let Some(url) = requested.or(persisted) {
        client.base_url = if url.trim().is_empty() {
            "http://localhost:20128/v1".to_string()
        } else {
            url.trim().trim_end_matches('/').to_string()
        };
    }
}

/// Auto-select best model from gateway ranking, or restore stored selection.
pub(crate) async fn auto_select_model(state: &crate::state::AppState) -> Result<(), String> {
    use crate::ai::router9_client::pick_best_model;

    let stored = {
        let db = state.db()?;
        db.get_selected_model("9router").unwrap_or_default()
    };

    if !stored.is_empty() {
        let mut router = state.ai_router()?;
        if let Some(ref mut nr) = router.nine_router {
            nr.model = stored;
        }
        return Ok(());
    }

    let client_clone = {
        let router = state.ai_router()?;
        router.nine_router.clone()
    };

    if let Some(client) = client_clone {
        let models = client.fetch_models().await.unwrap_or_default();
        if !models.is_empty() {
            let best = pick_best_model(&models);
            {
                let mut router = state.ai_router()?;
                if let Some(ref mut nr) = router.nine_router {
                    nr.model = best.clone();
                }
            }
            let db = state.db()?;
            let _ = db.save_selected_model("9router", &best);
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn cmd_get_provider_config(
    provider: String,
    state: State<'_, AppState>,
) -> Result<ProviderConfig, String> {
    let db = state.db()?;
    db.get_provider_config(&provider)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_set_provider_config(
    provider: String,
    api_key: Option<String>,
    model: Option<String>,
    base_url: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let key_str = api_key.as_deref().unwrap_or("").trim();
    let model_str = model.as_deref().unwrap_or("").trim();

    {
        let db = state.db()?;
        db.save_provider_config(
            &provider,
            api_key.as_deref().map(str::trim),
            if model_str.is_empty() { None } else { Some(model_str) },
            base_url.as_deref(),
        ).map_err(|e| format!("Gagal menyimpan konfigurasi {}: {}", provider, e))?;
    }

    let should_auto_select = provider == "9router" && model_str.is_empty() && !key_str.is_empty();

    // Update in-memory router inside explicit block so MutexGuard is dropped before any .await
    {
        let mut router = state.ai_router()?;
        let clear_key = api_key.as_deref().is_some_and(|key| key.trim().is_empty());
        match provider.as_str() {
            _ if clear_key => match provider.as_str() {
                "9router" => router.nine_router = None,
                "gemini" => router.gemini = None,
                "claude" => router.claude = None,
                "openai" => router.openai = None,
                _ => {}
            },
            "9router" => {
                if !key_str.is_empty() {
                    let mut client = NineRouterClient::new(key_str.to_string());
                    let persisted_base_url = if base_url.is_none() {
                        state.db()?.get_provider_config("9router").ok().and_then(|config| config.base_url)
                    } else {
                        None
                    };
                    apply_nine_router_base_url(
                        &mut client,
                        base_url.as_deref(),
                        persisted_base_url.as_deref(),
                    );
                    if !model_str.is_empty() {
                        client = client.with_model(model_str.to_string());
                    }
                    router.nine_router = Some(client);
                } else if let Some(ref mut client) = router.nine_router {
                    if let Some(url) = base_url.as_deref() {
                        client.base_url = if url.trim().is_empty() {
                            "http://localhost:20128/v1".to_string()
                        } else {
                            url.trim().trim_end_matches('/').to_string()
                        };
                    }
                    if !model_str.is_empty() {
                        client.model = model_str.to_string();
                    }
                }
            }
            "gemini" => {
                if !key_str.is_empty() {
                    let mut client = GeminiClient::new(key_str.to_string());
                    if !model_str.is_empty() {
                        client = client.with_model(model_str.to_string());
                    }
                    router.gemini = Some(client);
                } else if let Some(ref mut client) = router.gemini {
                    if !model_str.is_empty() {
                        client.model = model_str.to_string();
                    }
                }
            }
            "claude" => {
                if !key_str.is_empty() {
                    let mut client = ClaudeClient::new(key_str.to_string());
                    if !model_str.is_empty() {
                        client = client.with_model(model_str.to_string());
                    }
                    router.claude = Some(client);
                } else if let Some(ref mut client) = router.claude {
                    if !model_str.is_empty() {
                        client.model = model_str.to_string();
                    }
                }
            }
            "openai" => {
                if !key_str.is_empty() {
                    let mut client = OpenAIClient::new(key_str.to_string());
                    if !model_str.is_empty() {
                        client = client.with_model(model_str.to_string());
                    }
                    router.openai = Some(client);
                } else if let Some(ref mut client) = router.openai {
                    if !model_str.is_empty() {
                        client.model = model_str.to_string();
                    }
                }
            }
            _ => {}
        }
    }

    if should_auto_select {
        let _ = auto_select_model(&state).await;
    }

    Ok(())
}

#[tauri::command]
pub async fn cmd_fetch_provider_models(
    provider: String,
    api_key: Option<String>,
    state: State<'_, AppState>,
) -> Result<Vec<String>, String> {
    let key = if let Some(ref k) = api_key {
        if !k.trim().is_empty() {
            k.trim().to_string()
        } else {
            let db = state.db()?;
            db.get_provider_config(&provider)
                .ok()
                .and_then(|c| c.api_key)
                .unwrap_or_default()
        }
    } else {
        let db = state.db()?;
        db.get_provider_config(&provider)
            .ok()
            .and_then(|c| c.api_key)
            .unwrap_or_default()
    };

    match provider.as_str() {
        "9router" => {
            let stored_base_url = {
                let db = state.db()?;
                db.get_provider_config("9router").ok().and_then(|config| config.base_url)
            };
            let client = {
                let router = state.ai_router()?;
                let mut client = if let Some(ref nr) = router.nine_router {
                    nr.clone()
                } else if !key.is_empty() {
                    NineRouterClient::new(key)
                } else {
                    return Err("Belum ada API Key 9Router".to_string());
                };
                apply_nine_router_base_url(&mut client, None, stored_base_url.as_deref());
                client
            };
            client
                .fetch_models()
                .await
                .map_err(|e| format!("Gagal mengambil model 9Router: {}", e))
        }
        "openai" => {
            if key.is_empty() {
                return Err("API Key OpenAI belum diisi".to_string());
            }
            let client = OpenAIClient::new(key);
            client
                .fetch_models()
                .await
                .map_err(|e| format!("Gagal mengambil model OpenAI: {}", e))
        }
        "claude" => {
            if key.is_empty() {
                return Err("API Key Claude belum diisi".to_string());
            }
            let client = ClaudeClient::new(key);
            client
                .fetch_models()
                .await
                .map_err(|e| format!("Gagal mengambil model Claude: {}", e))
        }
        "gemini" => {
            if key.is_empty() {
                return Err("API Key Gemini belum diisi".to_string());
            }
            let client = GeminiClient::new(key);
            client
                .fetch_models()
                .await
                .map_err(|e| format!("Gagal mengambil model Gemini: {}", e))
        }
        _ => Err(format!("Unknown provider: {}", provider)),
    }
}

#[tauri::command]
pub async fn cmd_get_active_provider(
    state: State<'_, AppState>,
) -> Result<String, String> {
    let db = state.db()?;
    db.get_active_provider().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_set_active_provider(
    provider: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    {
        let db = state.db()?;
        db.set_active_provider(&provider).map_err(|e| e.to_string())?;
    }
    let mut router = state.ai_router()?;
    router.active_provider = provider;
    Ok(())
}

#[tauri::command]
pub async fn cmd_test_provider_connection(
    provider: String,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    let router = {
        let r = state.ai_router()?;
        r.clone()
    };
    router.test_provider_connection(&provider).await
        .map(|_| true)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_test_connection(
    state: State<'_, AppState>,
) -> Result<bool, String> {
    let router = {
        let r = state.ai_router()?;
        r.clone()
    };
    router.test_connection().await
        .map(|_| true)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_has_9router_key(
    state: State<'_, AppState>,
) -> Result<bool, String> {
    let router = state.ai_router()?;
    Ok(router.nine_router.is_some())
}

#[tauri::command]
pub async fn cmd_get_active_model(
    state: State<'_, AppState>,
) -> Result<String, String> {
    let router = state.ai_router()?;
    match router.active_provider.as_str() {
        "claude" => Ok(router.claude.as_ref().map(|c| c.model.clone()).unwrap_or_default()),
        "openai" => Ok(router.openai.as_ref().map(|o| o.model.clone()).unwrap_or_default()),
        "gemini" => Ok("gemini-1.5-flash".to_string()),
        _ => Ok(router.nine_router.as_ref().map(|nr| nr.model.clone()).unwrap_or_default()),
    }
}

// Backward-compatible wrappers
#[tauri::command]
pub async fn cmd_set_9router_key(
    api_key: String,
    model: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    cmd_set_provider_config("9router".to_string(), Some(api_key), model, None, state).await
}

#[tauri::command]
pub async fn cmd_fetch_9router_models(
    api_key: Option<String>,
    state: State<'_, AppState>,
) -> Result<Vec<String>, String> {
    cmd_fetch_provider_models("9router".to_string(), api_key, state).await
}

#[tauri::command]
pub async fn cmd_set_9router_model(
    model: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    cmd_set_provider_config("9router".to_string(), None, Some(model), None, state).await
}

#[tauri::command]
pub async fn cmd_get_9router_key_hint(
    state: State<'_, AppState>,
) -> Result<String, String> {
    let db = state.db()?;
    db.get_api_key_hint("9router").map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_set_gemini_key(
    api_key: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    cmd_set_provider_config("gemini".to_string(), Some(api_key), None, None, state).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn key_update_without_base_url_keeps_persisted_custom_endpoint() {
        let mut client = NineRouterClient::new("new-key".to_string());
        apply_nine_router_base_url(&mut client, None, Some("https://gateway.example/v1/"));
        assert_eq!(client.base_url, "https://gateway.example/v1");
    }
}

#[tauri::command]
pub async fn cmd_get_gemini_key_hint(
    state: State<'_, AppState>,
) -> Result<String, String> {
    let db = state.db()?;
    db.get_api_key_hint("gemini").map_err(|e| e.to_string())
}
