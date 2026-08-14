use tauri::{State, Emitter};
use serde::{Deserialize, Serialize};
use crate::state::AppState;
use crate::ai::router::TaskType;
use crate::ai::skill::read_skill;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StepContext {
    pub step_id: String,
    pub step_type: String,
    pub step_name: String,
    pub status: String,
    pub technique: Option<String>,
    pub user_decision: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatResult {
    pub intent: String,           // "chat" | "regenerate_step" | "objective_change"
    pub message: String,          // balasan/penjelasan untuk user
    pub proposed_action: Option<String>, // ringkasan human-readable untuk proposal box
    pub step_id: Option<String>,
    pub step_type: Option<String>,
    pub technique: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RegenerateResult {
    pub step_id: String,
    pub script: String,
    pub provider_used: String,
}

#[tauri::command]
pub async fn cmd_send_chat(
    message: String,
    steps_context: Vec<StepContext>,
    target_columns: Vec<String>,
    goal_mode: String,
    state: State<'_, AppState>,
) -> Result<ChatResult, String> {
    if message.trim().is_empty() {
        return Err("Pesan tidak boleh kosong".to_string());
    }

    let dataset_info = {
        let profile_guard = state.dataset_profile.lock().map_err(|e| e.to_string())?;
        if let Some(ref prof) = *profile_guard {
            format!(
                "Dataset aktif: {} baris, {} kolom. Kolom: {:?}. Tipe masalah: {:?}.",
                prof.shape.first().unwrap_or(&0),
                prof.shape.get(1).unwrap_or(&0),
                prof.columns,
                prof.problem_type
            )
        } else {
            "Belum ada dataset yang diupload.".to_string()
        }
    };

    let steps_str = steps_context.iter().enumerate().map(|(i, s)| {
        let decision = s.user_decision.as_deref().unwrap_or("-");
        let technique = s.technique.as_deref().unwrap_or("default");
        format!("  {}. [{}] {} ({}) — teknik: {}, keputusan: {}", 
            i+1, s.status, s.step_name, s.step_type, technique, decision)
    }).collect::<Vec<_>>().join("\n");

    let target_cols_str = target_columns.join(", ");

    let system_prompt = format!(
        "You are an intelligent ML assistant for SkripsiML.\n\n\
        PIPELINE CONTEXT:\n\
        Dataset: {}\n\
        Target: {} (mode: {})\n\
        Steps:\n{}\n\n\
        TASK: Detect the user's intent and respond with a JSON object ONLY (no markdown, no explanation).\n\n\
        Intent types:\n\
        - \"chat\": General question/discussion about ML, dataset, or pipeline. Just answer.\n\
        - \"regenerate_step\": User wants to change technique for a specific step.\n\
        - \"objective_change\": User wants to change target column or goal mode.\n\n\
        Response format (ALWAYS return valid JSON):\n\
        {{\n  \
          \"intent\": \"chat\" | \"regenerate_step\" | \"objective_change\",\n  \
          \"message\": \"balasan AI dalam bahasa Indonesia (friendly, 1-3 kalimat)\",\n  \
          \"proposed_action\": \"ringkasan aksi dalam 1 kalimat (null jika intent=chat)\",\n  \
          \"step_id\": \"id step jika regenerate_step (null jika tidak)\",\n  \
          \"step_type\": \"tipe step jika regenerate_step (null jika tidak)\",\n  \
          \"technique\": \"nama teknik yang diminta (null jika tidak ada)\"\n\
        }}\n\n\
        FEW-SHOT EXAMPLES:\n\
        User: \"kenapa perlu scaling?\" → {{\"intent\":\"chat\",\"message\":\"Scaling diperlukan agar...\",\"proposed_action\":null,\"step_id\":null,\"step_type\":null,\"technique\":null}}\n\
        User: \"pakai RobustScaler untuk scaling\" → {{\"intent\":\"regenerate_step\",\"message\":\"Saya akan mengganti teknik scaling menjadi RobustScaler.\",\"proposed_action\":\"Ganti teknik scaling dari StandardScaler ke RobustScaler\",\"step_id\":\"<id scaling step>\",\"step_type\":\"scaling\",\"technique\":\"RobustScaler\"}}\n\
        User: \"ganti target ke revenue\" → {{\"intent\":\"objective_change\",\"message\":\"Saya akan mengubah target kolom menjadi revenue.\",\"proposed_action\":\"Ganti target kolom ke revenue\",\"step_id\":null,\"step_type\":null,\"technique\":null}}",
        dataset_info, target_cols_str, goal_mode, steps_str
    );

    let router = {
        let r = state.ai_router.lock().map_err(|e| e.to_string())?;
        r.clone()
    };

    let response = router
        .route(TaskType::ChatQA, &message, &system_prompt)
        .await
        .map_err(|e| format!("AI error: {}", e))?;

    let content = response.content.trim();
    let json_str = if let (Some(start), Some(end)) = (content.find('{'), content.rfind('}')) {
        &content[start..=end]
    } else {
        content
    };

    let chat_result: ChatResult = serde_json::from_str(json_str)
        .map_err(|e| format!("Gagal parse chat result: {}. Content: {}", e, content))?;

    Ok(chat_result)
}

#[tauri::command]
pub async fn cmd_apply_chat_action(
    step_id: String,
    step_type: String,
    technique: String,
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<RegenerateResult, String> {
    let profile = state.dataset_profile.lock()
        .map_err(|e| e.to_string())?
        .clone()
        .ok_or("Belum ada dataset yang diupload".to_string())?;

    let skill_content = read_skill(&step_type);

    let system_prompt = format!(
"{}\n\n---\nYou are an expert Python ML engineer. Generate ONLY executable Python code — no explanation, no markdown, no comments, no code blocks.\n\nRules:\n- Input: variable `df` (pandas DataFrame) already loaded\n- Output: variable `df` (transformed DataFrame)\n- Handle errors gracefully with try/except\n- Use ONLY: pandas, numpy, sklearn, matplotlib, seaborn, scipy, math, json, warnings\n- Do NOT use: os, sys, subprocess, open(), exec(), eval()",
        skill_content
    );

    let profile_json = serde_json::to_string_pretty(&profile)
        .unwrap_or_default();

    let user_prompt = format!(
        "Dataset profile:\n{}\n\nTask: Generate Python code for step: {}\nRequired technique: {}\n\nGenerate the transformation code only.",
        profile_json, step_type, technique
    );

    let router = {
        let r = state.ai_router.lock().map_err(|e| e.to_string())?;
        r.clone()
    };

    let ai_response = router
        .route(TaskType::CodeGeneration, &user_prompt, &system_prompt)
        .await
        .map_err(|e| format!("AI error: {}", e))?;

    let script = ai_response.content.clone();

    {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        db.save_step_script(&step_id, &script)
            .map_err(|e| format!("Gagal simpan step script: {}", e))?;
        db.update_step_status(&step_id, "pending")
            .map_err(|e| format!("Gagal update step status pending: {}", e))?;
    }

    let result = RegenerateResult {
        step_id: step_id.clone(),
        script: script.clone(),
        provider_used: ai_response.provider.clone(),
    };

    app.emit("step:regenerated", &result)
        .map_err(|e| e.to_string())?;

    Ok(result)
}

#[tauri::command]
pub async fn cmd_check_ai_status(
    state: State<'_, AppState>,
) -> Result<bool, String> {
    let router = {
        let r = state.ai_router.lock().map_err(|e| e.to_string())?;
        r.clone()
    };
    router
        .test_connection()
        .await
        .map(|_| true)
        .map_err(|e| e.to_string())
}
