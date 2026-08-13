use tauri::State;
use crate::state::AppState;
use crate::ai::gemini::GeminiClient;
use crate::ai::router9_client::NineRouterClient;

#[tauri::command]
pub async fn cmd_set_9router_key(
    api_key: String,
    model: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    if api_key.trim().is_empty() {
        return Err("API key tidak boleh kosong".to_string());
    }

    let hint = if api_key.len() >= 4 {
        api_key[api_key.len() - 4..].to_string()
    } else {
        api_key.clone()
    };

    {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        db.set_api_key_hint("9router", &hint)
            .map_err(|e| format!("Gagal simpan hint: {}", e))?;
        db.save_api_key("9router", &api_key)
            .map_err(|e| format!("Gagal simpan key: {}", e))?;
    }

    let mut client = NineRouterClient::new(api_key);
    if let Some(m) = model {
        client = client.with_model(m);
    }

    let mut router = state.ai_router.lock().map_err(|e| e.to_string())?;
    router.nine_router = Some(client);

    Ok(())
}

#[tauri::command]
pub async fn cmd_fetch_9router_models(
    api_key: Option<String>,
    state: State<'_, AppState>,
) -> Result<Vec<String>, String> {
    let client = {
        let router = state.ai_router.lock().map_err(|e| e.to_string())?;
        if let Some(ref nr) = router.nine_router {
            nr.clone()
        } else if let Some(key) = api_key {
            NineRouterClient::new(key)
        } else {
            return Err("Belum ada API Key 9Router".to_string());
        }
    };

    client
        .fetch_models()
        .await
        .map_err(|e| format!("Gagal mengambil model 9Router: {}", e))
}

#[tauri::command]
pub async fn cmd_set_9router_model(
    model: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let mut router = state.ai_router.lock().map_err(|e| e.to_string())?;
    if let Some(ref mut nr) = router.nine_router {
        nr.model = model;
        Ok(())
    } else {
        Err("9Router client belum diinisialisasi dengan API Key".to_string())
    }
}

#[tauri::command]
pub async fn cmd_get_9router_key_hint(
    state: State<'_, AppState>,
) -> Result<String, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.get_api_key_hint("9router")
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_set_gemini_key(
    api_key: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    if api_key.trim().is_empty() {
        return Err("API key tidak boleh kosong".to_string());
    }

    let hint = if api_key.len() >= 4 {
        api_key[api_key.len() - 4..].to_string()
    } else {
        api_key.clone()
    };

    {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        db.set_api_key_hint("gemini", &hint)
            .map_err(|e| format!("Gagal simpan hint: {}", e))?;
        db.save_api_key("gemini", &api_key)
            .map_err(|e| format!("Gagal simpan key: {}", e))?;
    }

    let mut router = state.ai_router.lock().map_err(|e| e.to_string())?;
    router.gemini = Some(GeminiClient::new(api_key));

    Ok(())
}

#[tauri::command]
pub async fn cmd_get_gemini_key_hint(
    state: State<'_, AppState>,
) -> Result<String, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.get_api_key_hint("gemini")
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_test_connection(
    state: State<'_, AppState>,
) -> Result<bool, String> {
    let router = {
        let r = state.ai_router.lock().map_err(|e| e.to_string())?;
        r.clone()
    };
    router.test_connection().await
        .map(|_| true)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_set_active_provider(
    provider: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.set_active_provider(&provider)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_has_9router_key(
    state: State<'_, AppState>,
) -> Result<bool, String> {
    let router = state.ai_router.lock().map_err(|e| e.to_string())?;
    Ok(router.nine_router.is_some())
}

#[tauri::command]
pub async fn cmd_get_active_model(
    state: State<'_, AppState>,
) -> Result<String, String> {
    let router = state.ai_router.lock().map_err(|e| e.to_string())?;
    if let Some(ref nr) = router.nine_router {
        Ok(nr.model.clone())
    } else {
        Ok(String::new())
    }
}
