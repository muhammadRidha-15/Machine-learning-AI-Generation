// filepath: src/commands/pipeline/planning.rs

use std::collections::HashMap;
use tauri::{Emitter, State};
use crate::state::AppState;
use crate::models::{PlannedStep, RawPlannedStep, DatasetProfile, StepParameter};
use crate::models::memory::ProceduralSnippet;
use crate::ai::parser::extract_json;
use crate::ai::router::TaskType;
use crate::workspace::pipeline_semantics::resolve_optimal_step_position_with_context;
use crate::workspace::step_catalog::{
    self, builtin_catalog_entries, canonicalize_step_type, enforce_pipeline_structure,
    format_catalog_index, is_valid_step_slug, lookup_builtin, resolve_phase, CatalogMode,
    SessionCatalogStep, StepCatalogEntry, StepPhase,
};
use crate::workspace::task_registry;

use super::planning_prompts::{
    build_label_transform_instruction, build_step_a_prompts, build_step_b_prompts,
    PlanningPromptContext, PlanningStrategy,
};

use uuid::Uuid;

// ─── Plot Step Catalog ─────────────────────────────────────────────────────
//
// Katalog plot hidup di `workspace/task_registry.rs` (satu sumber per jenis tugas).

fn plot_steps_for(problem_type: &str) -> &'static [task_registry::PlotStepDef] {
    task_registry::for_problem_type(Some(problem_type)).plot_steps
}

/// Memeriksa apakah library step relevan dengan profil dataset secara rule-based (zero AI call).
fn is_library_step_relevant(lib_step: &ProceduralSnippet, profile: &DatasetProfile) -> bool {
    let cond = lib_step.trigger_condition.to_lowercase();
    if cond.is_empty() || cond == "always" {
        return true;
    }

    if cond.contains("missing_values") || cond.contains("has_missing") {
        let has_missing = profile.missing_values.as_object().map_or(false, |m| !m.is_empty());
        if has_missing {
            return true;
        }
    }

    if cond.contains("high_cardinality") {
        if let Some(unique_map) = profile.unique_counts.as_object() {
            let has_high_card = unique_map.values().any(|v| v.as_i64().unwrap_or(0) > 50);
            if has_high_card {
                return true;
            }
        }
    }

    // Default: izinkan jika trigger condition bersifat umum
    true
}

fn make_plot_step(def: &task_registry::PlotStepDef, order: i32) -> PlannedStep {
    PlannedStep {
        id: Uuid::new_v4().to_string(),
        step_type: def.step_type.to_string(),
        step_name: def.step_name.to_string(),
        step_order: order,
        reason: def.reason.to_string(),
        user_decision: None,
        recommended_technique: Some(def.technique.to_string()),
        technique_reason: Some(def.technique_reason.to_string()),
        generated_script: None,
        parameters: None,
        memory_used: None,
        columns_affected: None,
    }
}

// ─── Step Metadata Fallbacks ───────────────────────────────────────────────

fn ensure_recommended_technique(step_type: &str, ai_value: Option<String>) -> Option<String> {
    if let Some(value) = ai_value.filter(|v| !v.trim().is_empty()) {
        return Some(value);
    }

    if step_type.eq_ignore_ascii_case("missing_categorical") {
        return Some("mode imputation".to_string());
    }
    if step_type.eq_ignore_ascii_case("datetime_text") {
        return Some("datetime parts".to_string());
    }

    lookup_builtin(step_type)
        .and_then(|def| def.default_technique)
        .map(str::to_string)
        .or_else(|| task_registry::find_plot_step(step_type).map(|d| d.technique.to_string()))
}

fn ensure_technique_reason(step_type: &str, ai_value: Option<String>) -> Option<String> {
    if let Some(value) = ai_value.filter(|v| !v.trim().is_empty()) {
        return Some(value);
    }

    if step_type.eq_ignore_ascii_case("missing_categorical") {
        return Some("Mode cocok untuk mengisi kategori dengan nilai paling umum.".to_string());
    }

    lookup_builtin(step_type)
        .and_then(|def| def.technique_reason)
        .map(str::to_string)
        .or_else(|| task_registry::find_plot_step(step_type).map(|d| d.technique_reason.to_string()))
}

fn resolve_planning_target(
    profile: &DatasetProfile,
    session: &crate::workspace::session::WorkspaceSession,
    target_columns: Vec<String>,
) -> Result<Vec<String>, String> {
    let mut resolved_targets = target_columns;

    if resolved_targets.is_empty() {
        if let Ok(Some(existing_target)) = session.get_target_column() {
            if !existing_target.is_empty() {
                resolved_targets.push(existing_target);
            }
        }
        if resolved_targets.is_empty() {
            if let Some(first_candidate) = profile.target_candidates.first() {
                resolved_targets.push(first_candidate.clone());
            }
        }
    }

    if let Some(target_col) = resolved_targets.first() {
        let _ = session.set_target_column(target_col.clone());
    }

    Ok(resolved_targets)
}

pub(crate) fn is_supported_pipeline_step(step_type: &str) -> bool {
    let step_type = step_type.trim();
    !step_type.eq_ignore_ascii_case("download_model") && !step_type.eq_ignore_ascii_case("merge_data")
}

/// Filters Step B `columns_affected` to actual profile columns, never target columns.
/// Drops `drop_columns` steps that end up with no valid column.
fn sanitize_step_columns_against_profile(
    planned_steps: &mut Vec<PlannedStep>,
    profile: &DatasetProfile,
    resolved_targets: &[String],
) -> Vec<String> {
    let mut warnings = Vec::new();
    planned_steps.retain_mut(|step| {
        let mut removed = Vec::new();
        if let Some(columns) = step.columns_affected.as_mut() {
            columns.retain_mut(|column| {
                *column = column.trim().to_string();
                let is_actual = profile.columns.iter().any(|actual| actual == column);
                let is_target = resolved_targets.iter().any(|target| target == column);
                if is_actual && !is_target {
                    true
                } else {
                    removed.push(column.clone());
                    false
                }
            });
        }
        for column in removed {
            warnings.push(format!(
                "step '{}' ({}): kolom '{}' tidak ada di profil dataset atau merupakan target; diabaikan.",
                step.step_name, step.step_type, column
            ));
        }
        if step.step_type == "drop_columns"
            && !step
                .columns_affected
                .as_ref()
                .is_some_and(|columns| !columns.is_empty())
        {
            warnings.push(format!(
                "step drop_columns '{}' dibuang karena tidak memiliki kolom valid di profil dataset.",
                step.step_name
            ));
            return false;
        }
        true
    });
    for (idx, step) in planned_steps.iter_mut().enumerate() {
        step.step_order = (idx + 1) as i32;
    }
    warnings
}

fn enforce_training_strategy(steps: &mut Vec<PlannedStep>, mode: &str, algorithm: &str) {
    steps.retain(|step| if mode != "multi" {
        step.step_type != "model_comparison"
    } else { step.step_type != "training" && step.step_type != "model_training" });
    for (idx, step) in steps.iter_mut().enumerate() {
        step.step_order = idx as i32;
        if matches!(step.step_type.as_str(), "training" | "model_training") {
            step.step_name = format!("Pelatihan Model {algorithm}");
            step.recommended_technique = Some(algorithm.to_string());
            step.reason = format!("Melatih algoritma {algorithm}; menunggu Jalankan.");
            step.parameters = None;
        }
    }
}

fn ensure_required_pipeline_steps(
    planned_steps: &mut Vec<PlannedStep>,
    profile: &DatasetProfile,
    algorithm: &str,
    load_script: String,
    training_mode: &str,
    resolved_candidates: &[String],
) {
    let has_split_data = planned_steps.iter().any(|s| s.step_type == "split_data");
    let has_train_test_data = planned_steps.iter().any(|s| s.step_type == "train_test_data" || s.step_type == "train_test_split" || s.step_type == "data_splitting_leakage");
    let has_training = planned_steps.iter().any(|s| s.step_type == "training");
    let has_comparison = planned_steps.iter().any(|s| s.step_type == "model_comparison");
    let has_eval = planned_steps.iter().any(|s| s.step_type == "evaluation");

    if !has_split_data {
        let optimal_pos = resolve_optimal_step_position_with_context(planned_steps, "split_data", None, None);
        planned_steps.insert(optimal_pos, PlannedStep {
            id: Uuid::new_v4().to_string(),
            step_type: "split_data".to_string(),
            step_name: "Pemisahan Label Index Data Latih & Uji (Split Data)".to_string(),
            step_order: (optimal_pos + 1) as i32,
            reason: "Tandai baris data latih (80%) dan data uji (20%) di df['split_set'] untuk cegah data leakage saat scaling.".to_string(),
            user_decision: None,
            recommended_technique: Some("train/test split index (80/20)".to_string()),
            technique_reason: Some("Menandai masker train/test di DataFrame sebelum skaling.".to_string()),
            generated_script: None,
            parameters: None,
            memory_used: None,
            columns_affected: None,
        });
    }

    if !has_train_test_data {
        let optimal_pos = resolve_optimal_step_position_with_context(planned_steps, "train_test_data", None, None);
        planned_steps.insert(optimal_pos, PlannedStep {
            id: Uuid::new_v4().to_string(),
            step_type: "train_test_data".to_string(),
            step_name: "Ekstraksi Subset Fitur X & Target Y (Train Test Data)".to_string(),
            step_order: (optimal_pos + 1) as i32,
            reason: "Memisahkan DataFrame terskala menjadi variabel X_train, X_test, y_train, y_test untuk pelatihan model.".to_string(),
            user_decision: None,
            recommended_technique: Some("subset extraction".to_string()),
            technique_reason: Some("Mengekstrak matriks fitur X dan vektor target Y berbasis split_set.".to_string()),
            generated_script: None,
            parameters: None,
            memory_used: None,
            columns_affected: None,
        });
    }

    if training_mode == "multi" {
        if !has_comparison {
            let optimal_pos = resolve_optimal_step_position_with_context(planned_steps, "model_comparison", None, None);
            planned_steps.insert(optimal_pos, PlannedStep {
                id: Uuid::new_v4().to_string(),
                step_type: "model_comparison".to_string(),
                step_name: "Perbandingan Model (Multi-Model)".to_string(),
                step_order: (optimal_pos + 1) as i32,
                reason: String::new(),
                user_decision: None,
                recommended_technique: Some("5-Fold Cross Validation".to_string()),
                technique_reason: Some("Evaluasi empiris kandidat model pada data train".to_string()),
                generated_script: None,
                parameters: None,
                memory_used: None,
                columns_affected: None,
            });
        }

        // User-selected candidates are authoritative even when AI returns old parameters.
        for step in planned_steps.iter_mut() {
            if step.step_type == "model_comparison" {
                step.reason = format!("Evaluasi 5-fold cross-validation empiris pada {} untuk memilih model terbaik.", resolved_candidates.join(", "));
                let parameters = step.parameters.get_or_insert_with(Vec::new);
                parameters.retain(|parameter| parameter.key != "candidates");
                parameters.push(StepParameter {
                    key: "candidates".to_string(),
                    label: "Kandidat Algoritma".to_string(),
                    description: "Daftar algoritma yang dievaluasi dalam 5-Fold Cross Validation".to_string(),
                    param_type: "list".to_string(),
                    value: serde_json::json!(resolved_candidates),
                    default: serde_json::json!(resolved_candidates),
                    options: Some(resolved_candidates.to_vec()),
                    min: None,
                    max: None,
                    step: None,
                    unit: None,
                    source: Default::default(),
                    ignored: false,
                });
            }
        }
    } else if !has_training {
        let alg_name = if algorithm.trim().is_empty() || algorithm == "Tidak Spesifik" {
            "random_forest".to_string()
        } else {
            algorithm.to_string()
        };
        planned_steps.push(PlannedStep {
            id: Uuid::new_v4().to_string(),
            step_type: "training".to_string(),
            step_name: "Pelatihan Model Machine Learning".to_string(),
            step_order: (planned_steps.len() + 1) as i32,
            reason: format!("Melatih algoritma {} pada data pelatihan yang sudah ter-preprocess.", alg_name),
            user_decision: None,
            recommended_technique: Some(alg_name),
            technique_reason: Some("Algoritma terpilih diproses pada subset data latih (X_train, y_train).".to_string()),
            generated_script: None,
            parameters: None,
            memory_used: None,
            columns_affected: None,
        });
    }

    if !has_eval {
        planned_steps.push(PlannedStep {
            id: Uuid::new_v4().to_string(),
            step_type: "evaluation".to_string(),
            step_name: "Evaluasi Metrik & Visualisasi Performa Model".to_string(),
            step_order: (planned_steps.len() + 1) as i32,
            reason: "Menghitung metrik kuantitatif dan membuat plot visualisasi (Confusion Matrix, ROC, Feature Importance).".to_string(),
            user_decision: None,
            recommended_technique: Some("metrics & diagnostic plots".to_string()),
            technique_reason: Some("Evaluasi holistik dengan grafik visual dan metrik presisi.".to_string()),
            generated_script: None,
            parameters: None,
            memory_used: None,
            columns_affected: None,
        });
    }

    let problem_type = profile.problem_type.as_deref().unwrap_or("classification");
    let catalog = plot_steps_for(problem_type);

    for def in catalog {
        if !planned_steps.iter().any(|s| s.step_type == def.step_type) {
            let order = (planned_steps.len() + 1) as i32;
            planned_steps.push(make_plot_step(def, order));
        }
    }

    if !planned_steps.iter().any(|s| s.step_type == "load_data") {
        planned_steps.insert(0, PlannedStep {
            id: Uuid::new_v4().to_string(),
            step_type: "load_data".to_string(),
            step_name: "Import & Load Data".to_string(),
            step_order: 0,
            reason: "Memuat dataset utama ke dalam memory namespace Python.".to_string(),
            user_decision: None,
            recommended_technique: Some("pd.read_csv".to_string()),
            technique_reason: Some("Membaca file CSV awal ke DataFrame primary `df`.".to_string()),
            generated_script: Some(load_script),
            parameters: None,
            memory_used: None,
            columns_affected: None,
        });
    } else if let Some(load_step) = planned_steps.iter_mut().find(|s| s.step_type == "load_data") {
        load_step.generated_script = Some(load_script);
    }

    for (idx, step) in planned_steps.iter_mut().enumerate() {
        step.step_order = idx as i32;
    }
}

fn inject_validated_library_steps(
    db_mutex: &std::sync::Mutex<crate::db::Database>,
    planned_steps: &mut Vec<PlannedStep>,
    profile: &DatasetProfile,
) {
    match db_mutex.lock() {
        Ok(db) => {
            match db.get_validated_library_steps(10) {
                Ok(lib_steps) => {
                    for lib_step in lib_steps {
                        let already_planned = planned_steps.iter().any(|s| s.step_type == lib_step.step_type);
                        if !already_planned && is_library_step_relevant(&lib_step, profile) {
                            // Sisipkan sebelum step 'training' jika ada, atau sebelum evaluasi/split
                            let insert_pos = planned_steps
                                .iter()
                                .position(|s| s.step_type == "training" || s.step_type == "train_test_split")
                                .unwrap_or_else(|| planned_steps.len().saturating_sub(1));

                            let reasoning = lib_step
                                .validation_reasoning
                                .as_deref()
                                .unwrap_or("Generalizable step dari AI Step Library");

                            planned_steps.insert(
                                insert_pos,
                                PlannedStep {
                                    id: Uuid::new_v4().to_string(),
                                    step_type: lib_step.step_type,
                                    step_name: lib_step.step_name.unwrap_or_else(|| "Library Custom Step".to_string()),
                                    step_order: (insert_pos + 1) as i32,
                                    reason: format!("[DARI LIBRARY AI] {}", reasoning),
                                    user_decision: None,
                                    recommended_technique: Some("AI Step Library (Generalizable)".to_string()),
                                    technique_reason: Some(format!("Langkah ini diadopsi otomatis dari AI Step Library karena terbukti meningkatkan akurasi: {}", reasoning)),
                                    generated_script: Some(lib_step.python_script),
                                    parameters: None,
                                    memory_used: Some("library".to_string()),
                                    columns_affected: None,
                                },
                            );
                        }
                    }
                }
                Err(e) => {
                    eprintln!("[cmd_plan_pipeline] Warning: Failed to query validated library steps: {}", e);
                }
            }
        }
        Err(e) => {
            eprintln!("[cmd_plan_pipeline] Warning: Failed to acquire database lock for library step injection: {}", e);
        }
    }

    for (idx, step) in planned_steps.iter_mut().enumerate() {
        step.step_order = idx as i32;
    }
}

fn emit_planning_progress(
    app: &tauri::AppHandle,
    phase: &str,
    step: usize,
    total_steps: usize,
    step_name: &str,
    status: &str,
    message: &str,
) {
    let _ = app.emit("pipeline:planning_progress", serde_json::json!({
        "phase": phase,
        "step": step,
        "total_steps": total_steps,
        "step_name": step_name,
        "status": status,
        "message": message,
    }));
}

#[tauri::command]
pub async fn cmd_plan_pipeline(
    app: tauri::AppHandle,
    target_columns: Vec<String>,
    objective: String,
    algorithm: String,
    training_mode: Option<String>,
    multi_model_candidates: Option<Vec<String>>,
    user_overrode_warning: bool,
    preview: Option<bool>,
    state: State<'_, AppState>,
) -> Result<Vec<PlannedStep>, String> {
    let _operation = state.workspace_operation()?;
    let mut staged = state.inner().clone();
    staged.session = state.session.detached()?;
    prepare_pipeline(app, PipelinePlanRequest { target_columns, objective, algorithm, training_mode,
        multi_model_candidates, user_overrode_warning }, &staged, !preview.unwrap_or(false)).await
}

pub(crate) struct PipelinePlanRequest {
    pub(crate) target_columns: Vec<String>,
    pub(crate) objective: String,
    pub(crate) algorithm: String,
    pub(crate) training_mode: Option<String>,
    pub(crate) multi_model_candidates: Option<Vec<String>>,
    pub(crate) user_overrode_warning: bool,
}

fn normalize_and_collect_candidates(
    raw_steps: &mut [RawPlannedStep],
    catalog_entries: &[StepCatalogEntry],
    declared_phases: &mut HashMap<String, StepPhase>,
    candidates: &mut Vec<SessionCatalogStep>,
) {
    for step in raw_steps.iter_mut() {
        let canonical = canonicalize_step_type(&step.step_type);
        step.step_type = canonical.clone();

        let resolved = resolve_phase(&canonical, step.phase.as_deref(), catalog_entries);
        declared_phases.entry(canonical.clone()).or_insert(resolved);

        let is_known_catalog = lookup_builtin(&canonical).is_some()
            || canonical.starts_with("plot_")
            || canonical == "custom"
            || canonical == "custom_transformation"
            || catalog_entries.iter().any(|entry| {
                entry.step_type == canonical
                    && entry.origin != step_catalog::CatalogOrigin::Candidate
            });

        if !is_known_catalog
            && is_valid_step_slug(&canonical)
            && !candidates.iter().any(|c| c.step_type == canonical)
        {
            let description = step
                .catalog_description
                .as_deref()
                .map(str::trim)
                .filter(|d| !d.is_empty())
                .unwrap_or_else(|| step.reason.trim());
            let description = if description.is_empty() {
                format!("Langkah kustom '{}'.", step.step_name)
            } else {
                description.to_string()
            };
            candidates.push(SessionCatalogStep {
                step_type: canonical,
                display_name: step.step_name.trim().to_string(),
                phase: resolved,
                description,
                default_technique: step
                    .recommended_technique
                    .as_deref()
                    .map(str::trim)
                    .filter(|t| !t.is_empty())
                    .map(str::to_string),
                origin: "candidate".to_string(),
            });
        }
    }
}

pub(crate) fn finalize_planned_steps(
    planned_steps: &mut Vec<PlannedStep>,
    profile: &DatasetProfile,
    algorithm: &str,
    load_script: String,
    training_mode: &str,
    resolved_candidates: &[String],
    declared_phases: &HashMap<String, StepPhase>,
    catalog_entries: &[StepCatalogEntry],
) -> Vec<String> {
    for step in planned_steps.iter_mut() {
        step.step_type = canonicalize_step_type(&step.step_type);
    }
    ensure_required_pipeline_steps(
        planned_steps,
        profile,
        algorithm,
        load_script,
        training_mode,
        resolved_candidates,
    );
    planned_steps.retain(|step| is_supported_pipeline_step(&step.step_type));
    enforce_training_strategy(planned_steps, training_mode, algorithm);
    enforce_pipeline_structure(planned_steps, declared_phases, catalog_entries)
}

/// Menyimpan definisi step baru **hanya** di `session_step_catalog` sesi aktif.
///
/// Tidak pernah menulis ke `custom_step_catalog` global, tidak pada preview
/// (`persist == false`), dan tidak pada `CatalogMode::FrozenBenchmark`.
fn persist_session_candidates(
    state: &AppState,
    session_id: Option<&str>,
    candidates: &[SessionCatalogStep],
    persist: bool,
) {
    if !persist || state.catalog_mode != CatalogMode::Interactive || candidates.is_empty() {
        return;
    }
    let Some(session_id) = session_id else {
        return;
    };
    let Ok(db) = state.db() else {
        return;
    };
    for candidate in candidates {
        if let Err(err) = db.upsert_session_catalog_step(session_id, candidate) {
            eprintln!(
                "[planning] Warning: gagal simpan session_step_catalog '{}': {err}",
                candidate.step_type
            );
        }
    }
}

pub(crate) async fn prepare_pipeline(
    app: tauri::AppHandle,
    request: PipelinePlanRequest,
    state: &AppState,
    persist: bool,
) -> Result<Vec<PlannedStep>, String> {
    let PipelinePlanRequest { target_columns, objective, algorithm, training_mode,
        multi_model_candidates, user_overrode_warning } = request;
    // ── Fase 1, Tahap 1: Analisis Karakteristik Dataset & Profil Kolom ──
    emit_planning_progress(
        &app,
        "planning",
        1,
        4,
        "Analisis Karakteristik Dataset",
        "in_progress",
        "Menganalisis karakteristik dataset dan parameter target...",
    );

    let profile = state.session.require_dataset_profile()?;
    let dataset_access_mode = state.session.require_dataset_access_mode()?;
    let resolved_targets = resolve_planning_target(&profile, &state.session, target_columns)?;
    let label_transform = state
        .session
        .get_objective_spec()
        .ok()
        .flatten()
        .and_then(|spec| spec.target_label_transform);
    let label_transform_instruction =
        build_label_transform_instruction(&profile, &resolved_targets, label_transform.as_ref());

    // Get column advisor results from session (lazy fetch with fallback)
    let primary_target = resolved_targets.first().map(|s| s.as_str());
    let column_advisor = state.session.ensure_column_advisor(&state.python_client, primary_target, &profile).await?;

    emit_planning_progress(
        &app,
        "planning",
        1,
        4,
        "Analisis Karakteristik Dataset",
        "completed",
        "Karakteristik dataset dan advisor kolom siap",
    );
    tokio::time::sleep(tokio::time::Duration::from_millis(150)).await;

    let training_mode = training_mode.as_deref().unwrap_or("single");
    let resolved_candidates: Vec<String> = match &multi_model_candidates {
        Some(cands) if !cands.is_empty() => cands.clone(),
        _ => task_registry::default_candidates(profile.problem_type.as_deref()),
    };
    let multi_model_list = resolved_candidates.join(", ");
    let strategy = PlanningStrategy { algorithm: &algorithm, mode: training_mode, candidates: &multi_model_list };

    let active_session_id = state
        .session
        .get_current_session()
        .ok()
        .flatten()
        .map(|s| s.id);
    let catalog_entries = state
        .db()
        .ok()
        .and_then(|db| {
            db.list_visible_step_catalog(active_session_id.as_deref(), state.catalog_mode)
                .ok()
        })
        .unwrap_or_else(builtin_catalog_entries);
    let step_catalog_index = format_catalog_index(&catalog_entries, state.catalog_mode);

    // ── Fase 1, Tahap 2: AI Merancang Arsitektur Pipeline (AI Call 1) ──
    emit_planning_progress(
        &app,
        "planning",
        2,
        4,
        "AI Merancang Arsitektur Pipeline",
        "in_progress",
        "AI sedang merancang urutan card tahapan pipeline...",
    );

    let (system_a, user_a) = build_step_a_prompts(&PlanningPromptContext {
        profile: &profile,
        resolved_targets: &resolved_targets,
        user_objective: &objective,
        strategy: &strategy,
        dataset_access_mode,
        label_transform_instruction: &label_transform_instruction,
        step_catalog_index: &step_catalog_index,
        step_list: &[],
        column_advisor: &[],
        available_libraries: "",
    })?;
    let router = {
        let r = state.ai_router()?;
        r.clone()
    };
    let ai_response_a = router.route(TaskType::CodeGeneration, &user_a, &system_a)
        .await
        .map_err(|e| format!("Step A AI error: {}", e))?;
    state.session.track_usage_and_emit(&app, ai_response_a.prompt_tokens, ai_response_a.completion_tokens);

    let mut step_list_raw: Vec<RawPlannedStep> = extract_json(&ai_response_a.content)?;
    step_list_raw.retain(|step| is_supported_pipeline_step(&step.step_type));

    let mut declared_phases = HashMap::new();
    let mut candidate_steps = Vec::new();
    normalize_and_collect_candidates(
        &mut step_list_raw,
        &catalog_entries,
        &mut declared_phases,
        &mut candidate_steps,
    );

    emit_planning_progress(
        &app,
        "planning",
        2,
        4,
        "AI Merancang Arsitektur Pipeline",
        "completed",
        "Arsitektur dasar pipeline berhasil dirancang",
    );
    tokio::time::sleep(tokio::time::Duration::from_millis(150)).await;

    // ── Fase 1, Tahap 3: AI Optimasi Fitur & Parameter Kolom (AI Call 2) ──
    emit_planning_progress(
        &app,
        "planning",
        3,
        4,
        "AI Optimasi Fitur & Parameter Kolom",
        "in_progress",
        "AI sedang menyelaraskan parameter teknis card pipeline...",
    );

    let available_libraries =
        crate::commands::pipeline::execution::available_libraries::resolve_available_libraries(
            state,
        )
        .await;
    let (system_b, user_b) = build_step_b_prompts(&PlanningPromptContext {
        profile: &profile,
        resolved_targets: &resolved_targets,
        user_objective: &objective,
        strategy: &strategy,
        dataset_access_mode,
        label_transform_instruction: &label_transform_instruction,
        step_catalog_index: &step_catalog_index,
        step_list: &step_list_raw,
        column_advisor: &column_advisor,
        available_libraries: &available_libraries,
    })?;
    let ai_response_b = router.route(TaskType::CodeGeneration, &user_b, &system_b)
        .await
        .map_err(|e| format!("Step B AI error: {}", e))?;
    state.session.track_usage_and_emit(&app, ai_response_b.prompt_tokens, ai_response_b.completion_tokens);

    let mut raw_steps: Vec<RawPlannedStep> = extract_json(&ai_response_b.content)?;
    normalize_and_collect_candidates(
        &mut raw_steps,
        &catalog_entries,
        &mut declared_phases,
        &mut candidate_steps,
    );
    let mut planned_steps: Vec<PlannedStep> = raw_steps.into_iter().enumerate().map(|(idx, step)| {
        let rec_tech = ensure_recommended_technique(&step.step_type, step.recommended_technique);
        let rec_reason = ensure_technique_reason(&step.step_type, step.technique_reason);
        let step_params = if step.step_type == "model_comparison" {
            Some(vec![StepParameter {
                key: "candidates".to_string(),
                label: "Kandidat Algoritma".to_string(),
                description: "Daftar algoritma yang dievaluasi dalam 5-Fold Cross Validation".to_string(),
                param_type: "list".to_string(),
                value: serde_json::json!(resolved_candidates),
                default: serde_json::json!(resolved_candidates),
                options: Some(resolved_candidates.clone()),
                min: None,
                max: None,
                step: None,
                unit: None,
                source: Default::default(),
                ignored: false,
            }])
        } else {
            None
        };
        PlannedStep {
            id: Uuid::new_v4().to_string(),
            step_type: step.step_type,
            step_name: step.step_name,
            step_order: (idx + 1) as i32,
            reason: step.reason,
            user_decision: None,
            recommended_technique: rec_tech,
            technique_reason: rec_reason,
            generated_script: None,
            parameters: step_params,
            memory_used: None,
            columns_affected: step.columns_affected,
        }
    }).collect();

    for warning in sanitize_step_columns_against_profile(
        &mut planned_steps,
        &profile,
        &resolved_targets,
    ) {
        eprintln!("[planning] Warning: {warning}");
    }

    emit_planning_progress(
        &app,
        "planning",
        3,
        4,
        "AI Optimasi Fitur & Parameter Kolom",
        "completed",
        "Parameter teknis dan metode berhasil dioptimasi",
    );
    tokio::time::sleep(tokio::time::Duration::from_millis(150)).await;

    // ── Fase 1, Tahap 4: Validasi Script & Dependensi Pipeline ──
    emit_planning_progress(
        &app,
        "planning",
        4,
        4,
        "Validasi Script & Dependensi",
        "in_progress",
        "Memvalidasi script eksekusi dan dependensi library...",
    );

    let load_script = state.session.build_load_data_script()?;
    // Procedural Library Snippets (dimasukkan sebelum penegakan zona fase)
    inject_validated_library_steps(&state.db, &mut planned_steps, &profile);
    let structure_warnings = finalize_planned_steps(
        &mut planned_steps,
        &profile,
        &algorithm,
        load_script,
        training_mode,
        &resolved_candidates,
        &declared_phases,
        &catalog_entries,
    );
    for warning in &structure_warnings {
        eprintln!("[planning] {warning}");
    }

    // ── Simpan ke Database ──
    emit_planning_progress(
        &app,
        "planning",
        4,
        4,
        "Validasi Script & Dependensi",
        "completed",
        "Validasi script dan dependensi selesai",
    );
    tokio::time::sleep(tokio::time::Duration::from_millis(350)).await;

    if !persist { return Ok(planned_steps); }

    // Simpan definisi step baru hanya di `session_step_catalog` (origin = 'candidate'),
    // TIDAK pernah ke `custom_step_catalog` global saat planning, dan TIDAK pada preview
    // (`persist == false`) maupun mode benchmark beku.
    persist_session_candidates(
        state,
        active_session_id.as_deref(),
        &candidate_steps,
        persist,
    );

    if let Some(session) = state.session.get_current_session()? {
        let db = state.db()?;
        let mode = if user_overrode_warning { "manual_override" } else { "auto" };
        db.save_initial_pipeline(&session.id, &algorithm, mode, &planned_steps)
            .map_err(|e| format!("Gagal update session: {}", e))?;
    }

    // ── Fase 2: Playback Card Pipeline (Pacing Manusiawi ~1.000ms per card) ──
    let total_cards = planned_steps.len();
    for (idx, step) in planned_steps.iter().enumerate() {
        let card_num = idx + 1;
        let summary_msg = if let Some(ref tech) = step.recommended_technique {
            format!("Teknik: {}", tech)
        } else if !step.reason.is_empty() {
            step.reason.clone()
        } else {
            format!("Card {} selesai dikonfigurasi", step.step_name)
        };

        // Pancarkan status in_progress untuk card yang sedang diproses
        emit_planning_progress(
            &app,
            "playback",
            card_num,
            total_cards,
            &step.step_name,
            "in_progress",
            &format!("Mengonfigurasi card {}: {}...", card_num, step.step_name),
        );
        tokio::time::sleep(tokio::time::Duration::from_millis(500)).await;

        // Pancarkan status completed saat card selesai
        emit_planning_progress(
            &app,
            "playback",
            card_num,
            total_cards,
            &step.step_name,
            "completed",
            &summary_msg,
        );
        tokio::time::sleep(tokio::time::Duration::from_millis(500)).await;
    }

    Ok(planned_steps)
}

#[cfg(test)]
mod tests {
    use super::*;

    use crate::ai::dataset_access::DatasetAccessMode;
    use crate::models::ColumnAdvisorResult;

    fn profile() -> DatasetProfile {
        serde_json::from_value(serde_json::json!({
            "shape": [10, 2], "columns": ["x", "target"], "dtypes": {}, "missing_values": {}, "missing_ratio": {},
            "numeric_cols": ["x"], "categorical_cols": [], "unique_counts": {}, "sample": [],
            "problem_type": "classification", "target_candidates": ["target"]
        })).expect("profile")
    }

    fn prompt_context<'a>(
        profile: &'a DatasetProfile,
        targets: &'a [String],
        objective: &'a str,
        strategy: &'a PlanningStrategy<'a>,
        mode: DatasetAccessMode,
        index: &'a str,
        instruction: &'a str,
    ) -> PlanningPromptContext<'a> {
        PlanningPromptContext {
            profile,
            resolved_targets: targets,
            user_objective: objective,
            strategy,
            dataset_access_mode: mode,
            label_transform_instruction: instruction,
            step_catalog_index: index,
            step_list: &[],
            column_advisor: &[],
            available_libraries: "",
        }
    }

    #[test]
    fn planner_prompts_receive_latest_strategy_even_when_objective_mentions_the_old_one() {
        let objective = "Interview recommended XGBoost multi-model";
        for mode in ["single", "multi"] {
            let strategy = PlanningStrategy { algorithm: "Random Forest", mode, candidates: "Random Forest, Logistic Regression" };
            let index = format_catalog_index(&builtin_catalog_entries(), step_catalog::CatalogMode::Interactive);
            let (_, structure) = build_step_a_prompts(&prompt_context(
                &profile(), &["target".into()], objective, &strategy, DatasetAccessMode::SampleData, &index, "",
            )).expect("structure");
            let (_, methods) = build_step_b_prompts(&prompt_context(
                &profile(), &["target".into()], objective, &strategy, DatasetAccessMode::SampleData, "", "",
            )).expect("methods");
            for prompt in [structure, methods] {
                assert!(prompt.contains("Algoritma single: Random Forest"));
                assert!(prompt.contains("Kandidat multi: Random Forest, Logistic Regression"));
                assert!(prompt.contains(mode));
                assert!(!prompt.contains("{{algorithm}}"));
            }
        }
    }

    #[test]
    fn label_transform_instruction_reaches_both_planner_prompts() {
        let transform = crate::models::LabelTransform {
            transform_type: "keyword_rules".into(),
            column: "review".into(),
            threshold: None,
            operator: None,
            label_true: None,
            label_false: None,
            classes: Some(vec!["positif".into(), "negatif".into()]),
            rule_summary: Some("kata 'bagus' -> positif".into()),
            source_kind: Some("text".into()),
            fallback_label: None,
            weak_label: Some(true),
        };
        let instruction =
            build_label_transform_instruction(&profile(), &["sentiment".into()], Some(&transform));
        assert!(instruction.contains("keyword_rules"));
        assert!(instruction.contains("positif, negatif"));
        assert!(instruction.contains("target_column_exists: false"));

        let strategy = PlanningStrategy { algorithm: "Random Forest", mode: "single", candidates: "" };
        let index = format_catalog_index(&builtin_catalog_entries(), step_catalog::CatalogMode::Interactive);
        let (_, structure) = build_step_a_prompts(&prompt_context(
            &profile(), &["sentiment".into()], "Analisis sentimen", &strategy,
            DatasetAccessMode::SampleData, &index, &instruction,
        ))
        .expect("structure");
        let (_, methods) = build_step_b_prompts(&prompt_context(
            &profile(), &["sentiment".into()], "Analisis sentimen", &strategy,
            DatasetAccessMode::SampleData, "", &instruction,
        ))
        .expect("methods");
        for prompt in [structure, methods] {
            assert!(prompt.contains("keyword_rules"));
            assert!(prompt.contains("positif, negatif"));
            assert!(!prompt.contains("{{label_transform_instruction}}"));
        }

        let none = build_label_transform_instruction(&profile(), &["target".into()], None);
        assert!(none.contains("Tidak ada transformasi label target aktif"));
        assert!(none.contains("target_column_exists: true"));

        let threshold_only = crate::models::LabelTransform {
            transform_type: "binary_threshold".into(),
            column: "rating".into(),
            threshold: Some(4.0),
            operator: Some(">=".into()),
            label_true: None,
            label_false: None,
            classes: None,
            rule_summary: None,
            source_kind: None,
            fallback_label: None,
            weak_label: None,
        };
        let threshold_instruction = build_label_transform_instruction(
            &profile(),
            &["sentiment".into()],
            Some(&threshold_only),
        );
        assert!(threshold_instruction.contains("operator perbandingan: >="));
        assert!(threshold_instruction.contains("threshold: 4"));
    }

    #[test]
    fn planning_prompts_hide_advisor_top_values_in_structure_only_mode() {
        let advisor = vec![ColumnAdvisorResult {
            column: "b".into(),
            dtype: "categorical".into(),
            null_count: 0,
            missing_ratio: 0.0,
            mean: None,
            median: None,
            std: None,
            min: None,
            max: None,
            range: None,
            skewness: None,
            outlier_ratio: None,
            distribution: None,
            recommended_scaler: None,
            scaler_reason: None,
            needs_outlier_removal: None,
            outlier_reason: None,
            cardinality: Some(2),
            top_values: Some(vec![serde_json::json!("TOP_VALUE_SENTINEL_932")]),
            has_high_cardinality: Some(false),
            recommended_encoder: Some("OneHotEncoder".into()),
            encoder_reason: None,
            avg_chars: None,
            avg_words: None,
            unique_ratio: None,
            empty_ratio: None,
            recommended_imputer: None,
            imputer_reason: None,
        }];
        let strategy = PlanningStrategy { algorithm: "Random Forest", mode: "single", candidates: "" };
        let advisor_profile = profile();
        let advisor_targets = vec!["target".to_string()];
        let mut context = prompt_context(
            &advisor_profile, &advisor_targets, "Prediksi", &strategy, DatasetAccessMode::StructureOnly, "", "",
        );
        context.column_advisor = &advisor;
        let (_, structure) = build_step_b_prompts(&context).expect("structure");
        let mut sample_context = context;
        sample_context.dataset_access_mode = DatasetAccessMode::SampleData;
        let (_, sample) = build_step_b_prompts(&sample_context).expect("sample");
        assert!(!structure.contains("TOP_VALUE_SENTINEL_932"));
        assert!(sample.contains("TOP_VALUE_SENTINEL_932"));
    }

    #[test]
    fn preview_uses_requested_single_algorithm_or_multi_candidates_without_running_training() {
        let wrong_training: PlannedStep = serde_json::from_value(serde_json::json!({
            "id": "ai", "step_type": "training", "step_name": "Train XGBoost", "step_order": 1,
            "reason": "Old model", "recommended_technique": "XGBoost"
        })).expect("step");
        let old_comparison: PlannedStep = serde_json::from_value(serde_json::json!({
            "id": "old-comparison", "step_type": "model_comparison", "step_name": "Compare", "step_order": 2,
            "reason": "Compare XGBoost and SVM", "parameters": [
                {"key": "candidates", "label": "Candidates", "description": "Old candidates", "param_type": "list", "value": ["XGBoost", "SVM"], "default": ["XGBoost", "SVM"]},
                {"key": "cv_folds", "label": "Folds", "description": "CV folds", "param_type": "number", "value": 5, "default": 5}
            ]
        })).expect("comparison");
        for mode in ["single", "multi"] {
            let mut steps = vec![wrong_training.clone(), old_comparison.clone()];
            let candidates = vec!["Random Forest".into(), "Logistic Regression".into()];
            ensure_required_pipeline_steps(&mut steps, &profile(), "Random Forest", String::new(), mode, &candidates);
            enforce_training_strategy(&mut steps, mode, "Random Forest");
            if mode == "single" {
                let training = steps.iter().find(|s| s.step_type == "training").expect("training");
                assert_eq!(training.recommended_technique.as_deref(), Some("Random Forest"));
                assert_eq!(training.step_name, "Pelatihan Model Random Forest");
                assert!(steps.iter().all(|s| s.step_type != "model_comparison"));
            } else {
                assert!(steps.iter().all(|s| s.step_type != "training"));
                let comparison = steps.iter().find(|s| s.step_type == "model_comparison").expect("comparison");
                let params = comparison.parameters.as_ref().expect("params");
                let candidates = params.iter().find(|p| p.key == "candidates").expect("candidates");
                assert_eq!(candidates.value, serde_json::json!(["Random Forest", "Logistic Regression"]));
                assert_eq!(candidates.default, candidates.value);
                assert_eq!(params.iter().filter(|p| p.key == "candidates").count(), 1);
                assert!(params.iter().any(|p| p.key == "cv_folds"));
                assert!(!comparison.reason.contains("XGBoost"));
            }
            assert!(steps.iter().all(|s| s.user_decision.is_none()));
            assert!(steps.iter().filter(|s| s.step_type != "load_data").all(|s| s.generated_script.is_none()));
        }
    }

    #[test]
    fn planning_keeps_training_and_evaluation_without_model_download() {
        let profile = DatasetProfile {
            shape: vec![10, 2], columns: vec![], dtypes: serde_json::json!({}),
            missing_values: serde_json::json!({}), missing_ratio: serde_json::json!({}),
            numeric_cols: vec![], categorical_cols: vec![], text_cols: vec![],
            unique_counts: serde_json::json!({}),
            sample: serde_json::json!([]), problem_type: Some("classification".into()),
            target_candidates: vec![],
        };
        let mut steps = Vec::new();
        ensure_required_pipeline_steps(&mut steps, &profile, "random_forest", String::new(), "single", &[]);
        assert!(steps.iter().any(|step| step.step_type == "training"));
        assert!(steps.iter().any(|step| step.step_type == "evaluation"));
        assert!(steps.iter().all(|step| is_supported_pipeline_step(&step.step_type)));
        assert!(!is_supported_pipeline_step(" DOWNLOAD_MODEL "));
        assert!(!is_supported_pipeline_step(" MERGE_DATA "));
        assert!(is_supported_pipeline_step("custom"));
    }

    #[test]
    fn text_cols_are_visible_to_both_planning_prompts_and_do_not_force_text_steps() {
        let text_profile = serde_json::from_value(serde_json::json!({
            "shape": [200, 3], "columns": ["review", "x", "target"],
            "dtypes": {"review": "text"},
            "missing_values": {}, "missing_ratio": {},
            "numeric_cols": ["x"], "categorical_cols": [], "unique_counts": {}, "sample": [],
            "text_cols": ["review"], "problem_type": "classification", "target_candidates": ["target"]
        }))
        .expect("profile with text");
        let strategy = PlanningStrategy { algorithm: "Random Forest", mode: "single", candidates: "" };
        let index = format_catalog_index(&builtin_catalog_entries(), step_catalog::CatalogMode::Interactive);

        let (system_a, user_a) = build_step_a_prompts(&prompt_context(
            &text_profile, &["target".into()], "Analisis sentimen ulasan", &strategy,
            DatasetAccessMode::SampleData, &index, "",
        ))
        .expect("step a prompts");
        assert!(user_a.contains("text_cols"));
        assert!(user_a.contains("\"review\""));
        assert!(user_a.contains("text_cleaning | pre_split |"));
        assert!(user_a.contains("text_vectorization | post_split_feature |"));
        assert!(system_a.contains("text_cleaning") && system_a.contains("text_vectorization"));

        let text_targets = vec!["target".to_string()];
        let mut text_context = prompt_context(
            &text_profile, &text_targets, "Analisis sentimen ulasan", &strategy,
            DatasetAccessMode::SampleData, "", "",
        );
        text_context.available_libraries = "core (selalu tersedia): pandas\n- imblearn [steps: class_balancing]";
        let (system_b, user_b) = build_step_b_prompts(&text_context)
        .expect("step b prompts");
        assert!(system_b.contains("imblearn [steps: class_balancing]"));
        assert!(!system_b.contains("{{available_libraries}}"));
        assert!(user_b.contains("text_cols"));
        assert!(user_b.contains("\"review\""));
        assert!(system_b.contains("text_cleaning") && system_b.contains("text_vectorization"));

        // Pemilihan langkah teks tetap milik planner, bukan pemaksaan deterministik.
        let mut steps = Vec::new();
        ensure_required_pipeline_steps(&mut steps, &text_profile, "Random Forest", String::new(), "single", &[]);
        assert!(steps.iter().all(|s| s.step_type != "text_cleaning" && s.step_type != "text_vectorization"));

        let mut steps_without_text = Vec::new();
        ensure_required_pipeline_steps(&mut steps_without_text, &profile(), "Random Forest", String::new(), "single", &[]);
        assert!(steps_without_text
            .iter()
            .all(|s| s.step_type != "text_cleaning" && s.step_type != "text_vectorization"));
    }

    #[test]
    fn step_a_prompt_injects_catalog_index_and_example_places_imputation_after_split() {
        let strategy = PlanningStrategy { algorithm: "Random Forest", mode: "single", candidates: "" };
        let mut entries = builtin_catalog_entries();
        entries.push(StepCatalogEntry {
            step_type: "currency_parse".into(),
            display_name: "Parse Mata Uang".into(),
            phase: StepPhase::PreSplit,
            description: "Bersihkan simbol mata uang menjadi float.".into(),
            default_technique: None,
            origin: step_catalog::CatalogOrigin::Custom,
            status: "active".into(),
            usage_count: 2,
        });
        let index = format_catalog_index(&entries, step_catalog::CatalogMode::Interactive);
        let (system, user) = build_step_a_prompts(&prompt_context(
            &profile(),
            &["target".into()],
            "Prediksi target",
            &strategy,
            DatasetAccessMode::SampleData,
            &index,
            "",
        ))
        .expect("step a prompts");

        assert!(user.contains("imputation | post_split_feature |"));
        assert!(user.contains("currency_parse | pre_split | Bersihkan simbol mata uang menjadi float."));
        assert!(!user.contains("{{step_catalog_index}}"));
        assert!(system.contains("Reuse-First"));

        let split_pos = system.find("\"step_type\": \"split_data\"").expect("split_data in example");
        let imp_pos = system.find("\"step_type\": \"imputation\"").expect("imputation in example");
        assert!(split_pos < imp_pos, "contoh JSON wajib menaruh imputation setelah split_data");
    }

    #[test]
    fn finalize_planned_steps_canonicalizes_aliases_and_enforces_anchors_and_phases() {
        let catalog = builtin_catalog_entries();
        let mut raw = vec![
            RawPlannedStep {
                step_type: "missing_values".into(),
                step_name: "Imputasi".into(),
                reason: "Isi null".into(),
                recommended_technique: None,
                technique_reason: None,
                columns_affected: None,
                phase: None,
                catalog_description: None,
            },
            RawPlannedStep {
                step_type: "currency_normalize".into(),
                step_name: "Normalisasi Mata Uang".into(),
                reason: "Bersihkan simbol Rp".into(),
                recommended_technique: Some("regex strip".into()),
                technique_reason: None,
                columns_affected: None,
                phase: None, // hilang -> wajib fallback aman ke post_split_feature
                catalog_description: Some("Konversi string mata uang ke numerik.".into()),
            },
            RawPlannedStep {
                step_type: "drop_irrelevant".into(),
                step_name: "Drop ID".into(),
                reason: "Hapus kolom ID".into(),
                recommended_technique: None,
                technique_reason: None,
                columns_affected: None,
                phase: None,
                catalog_description: None,
            },
            RawPlannedStep {
                step_type: "split_data".into(),
                step_name: "Split".into(),
                reason: "Bagi 80/20".into(),
                recommended_technique: None,
                technique_reason: None,
                columns_affected: None,
                phase: None,
                catalog_description: None,
            },
        ];

        let mut declared = HashMap::new();
        let mut candidates = Vec::new();
        normalize_and_collect_candidates(&mut raw, &catalog, &mut declared, &mut candidates);
        assert_eq!(candidates.len(), 1);
        assert_eq!(candidates[0].step_type, "currency_normalize");
        assert_eq!(candidates[0].phase, StepPhase::PostSplitFeature);
        assert_eq!(candidates[0].origin, "candidate");

        let mut planned: Vec<PlannedStep> = raw
            .into_iter()
            .enumerate()
            .map(|(idx, s)| PlannedStep {
                id: format!("s-{idx}"),
                step_type: s.step_type,
                step_name: s.step_name,
                step_order: idx as i32,
                reason: s.reason,
                user_decision: None,
                recommended_technique: s.recommended_technique,
                technique_reason: s.technique_reason,
                generated_script: None,
                parameters: None,
                memory_used: None,
                columns_affected: s.columns_affected,
            })
            .collect();

        let warnings = finalize_planned_steps(
            &mut planned,
            &profile(),
            "Random Forest",
            "df = pd.read_csv('data.csv')".into(),
            "single",
            &[],
            &declared,
            &catalog,
        );

        let types: Vec<&str> = planned.iter().map(|s| s.step_type.as_str()).collect();
        assert_eq!(types[0], "load_data");
        let drop_idx = types.iter().position(|t| *t == "drop_columns").expect("drop_columns");
        let split_idx = types.iter().position(|t| *t == "split_data").expect("split_data");
        let imp_idx = types.iter().position(|t| *t == "imputation").expect("imputation");
        let curr_idx = types.iter().position(|t| *t == "currency_normalize").expect("currency_normalize");
        let tt_idx = types.iter().position(|t| *t == "train_test_data").expect("train_test_data");
        let train_idx = types.iter().position(|t| *t == "training").expect("training");
        let eval_idx = types.iter().position(|t| *t == "evaluation").expect("evaluation");

        assert!(drop_idx < split_idx);
        assert!(split_idx < imp_idx && imp_idx < tt_idx);
        assert!(split_idx < curr_idx && curr_idx < tt_idx);
        assert!(tt_idx < train_idx && train_idx < eval_idx);
        assert!(warnings.iter().any(|w| w.contains("imputation")));
        assert!(warnings.iter().any(|w| w.contains("currency_normalize")));
    }

    #[test]
    fn finalize_planned_steps_orders_text_steps_around_split_and_warns_on_leakage() {
        let catalog = builtin_catalog_entries();
        let mut declared = HashMap::new();
        let mut raw = vec![
            RawPlannedStep {
                step_type: "load_data".into(),
                step_name: "Load".into(),
                reason: "Muat CSV".into(),
                recommended_technique: None,
                technique_reason: None,
                columns_affected: None,
                phase: None,
                catalog_description: None,
            },
            RawPlannedStep {
                step_type: "split_data".into(),
                step_name: "Split".into(),
                reason: "Bagi 80/20".into(),
                recommended_technique: None,
                technique_reason: None,
                columns_affected: None,
                phase: None,
                catalog_description: None,
            },
            RawPlannedStep {
                step_type: "text_cleaning".into(),
                step_name: "Bersihkan Teks".into(),
                reason: "Lowercase dan normalisasi".into(),
                recommended_technique: None,
                technique_reason: None,
                columns_affected: None,
                phase: None,
                catalog_description: None,
            },
            RawPlannedStep {
                step_type: "text_vectorization".into(),
                step_name: "TF-IDF".into(),
                reason: "Vektorisasi teks".into(),
                recommended_technique: Some("TF-IDF vectorization".into()),
                technique_reason: None,
                columns_affected: None,
                phase: None,
                catalog_description: None,
            },
            RawPlannedStep {
                step_type: "train_test_data".into(),
                step_name: "Subset".into(),
                reason: "Ekstrak X/y".into(),
                recommended_technique: None,
                technique_reason: None,
                columns_affected: None,
                phase: None,
                catalog_description: None,
            },
            RawPlannedStep {
                step_type: "training".into(),
                step_name: "Latih".into(),
                reason: "Latih model".into(),
                recommended_technique: None,
                technique_reason: None,
                columns_affected: None,
                phase: None,
                catalog_description: None,
            },
        ];
        let mut candidates = Vec::new();
        normalize_and_collect_candidates(&mut raw, &catalog, &mut declared, &mut candidates);
        let mut planned: Vec<PlannedStep> = raw
            .into_iter()
            .enumerate()
            .map(|(idx, s)| PlannedStep {
                id: format!("s-{idx}"),
                step_type: s.step_type,
                step_name: s.step_name,
                step_order: idx as i32,
                reason: s.reason,
                user_decision: None,
                recommended_technique: s.recommended_technique,
                technique_reason: s.technique_reason,
                generated_script: None,
                parameters: None,
                memory_used: None,
                columns_affected: s.columns_affected,
            })
            .collect();

        let warnings = finalize_planned_steps(
            &mut planned,
            &profile(),
            "Random Forest",
            "df = pd.read_csv('data.csv')".into(),
            "single",
            &[],
            &declared,
            &catalog,
        );

        let types: Vec<&str> = planned.iter().map(|s| s.step_type.as_str()).collect();
        let position = |target: &str| types.iter().position(|t| *t == target).expect(target);
        assert!(position("text_cleaning") < position("split_data"));
        assert!(position("text_vectorization") > position("split_data"));
        assert!(position("text_vectorization") < position("train_test_data"));
        assert!(position("training") < position("evaluation"));
        assert!(warnings.iter().any(|w| w.contains("text_cleaning")));
    }

    fn candidate_step() -> SessionCatalogStep {
        SessionCatalogStep {
            step_type: "currency_normalize".into(),
            display_name: "Normalisasi Mata Uang".into(),
            phase: StepPhase::PostSplitFeature,
            description: "Konversi string mata uang ke numerik.".into(),
            default_technique: None,
            origin: "candidate".into(),
        }
    }

    fn test_state() -> AppState {
        let db = crate::db::Database::open(std::path::Path::new(":memory:")).expect("db");
        db.create_session("sess-preview", "data.csv").expect("session");
        AppState::test_state(db).expect("state")
    }

    #[test]
    fn planner_prompts_include_actual_columns_excluded_targets_and_no_hardcoded_id() {
        let strategy = PlanningStrategy { algorithm: "Random Forest", mode: "single", candidates: "" };
        let index = format_catalog_index(&builtin_catalog_entries(), step_catalog::CatalogMode::Interactive);
        let targets = vec!["target".to_string()];
        let profile = profile();
        let context = prompt_context(
            &profile,
            &targets,
            "Prediksi target",
            &strategy,
            DatasetAccessMode::ReviewedColumns,
            &index,
            "",
        );
        let (system_a, user_a) = build_step_a_prompts(&context).expect("step a");
        let (system_b, user_b) = build_step_b_prompts(&context).expect("step b");
        for prompt in [&user_a, &user_b] {
            assert!(prompt.contains("\"column_names\""));
            assert!(prompt.contains("\"x\""));
            assert!(prompt.contains("\"excluded_target_columns\""));
            assert!(prompt.contains("\"target\""));
        }
        assert!(user_b.contains("tidak menyertakan kolom target"));
        assert!(!system_a.contains("student_id"));
        assert!(!system_b.contains("student_id"));
    }

    #[test]
    fn step_b_columns_are_filtered_to_actual_non_target_profile_columns() {
        let make_step = |step_type: &str, columns: Option<Vec<&str>>| PlannedStep {
            id: step_type.to_string(),
            step_type: step_type.to_string(),
            step_name: step_type.to_string(),
            step_order: 0,
            reason: String::new(),
            user_decision: None,
            recommended_technique: None,
            technique_reason: None,
            generated_script: None,
            parameters: None,
            memory_used: None,
            columns_affected: columns
                .map(|cols| cols.into_iter().map(str::to_string).collect()),
        };
        let mut steps = vec![
            make_step("drop_columns", Some(vec!["student_id"])),
            make_step("imputation", Some(vec!["x", "student_id", "target"])),
            make_step("drop_columns", Some(vec!["x", "target"])),
            make_step("scaling", None),
        ];
        let targets = vec!["target".to_string()];
        let warnings = sanitize_step_columns_against_profile(&mut steps, &profile(), &targets);
        let types: Vec<&str> = steps.iter().map(|step| step.step_type.as_str()).collect();
        assert_eq!(types, vec!["imputation", "drop_columns", "scaling"]);
        assert_eq!(steps[0].columns_affected, Some(vec!["x".to_string()]));
        assert_eq!(steps[1].columns_affected, Some(vec!["x".to_string()]));
        assert_eq!(steps[0].step_order, 1);
        assert!(warnings.iter().any(|warning| warning.contains("student_id")));
        assert!(warnings.iter().any(|warning| warning.contains("dibuang")));
    }

    #[test]
    fn preview_and_frozen_benchmark_never_persist_session_candidates() {
        let candidates = vec![candidate_step()];

        let preview_state = test_state();
        persist_session_candidates(&preview_state, Some("sess-preview"), &candidates, false);
        assert!(preview_state
            .db()
            .expect("db")
            .list_session_catalog_steps("sess-preview")
            .expect("list")
            .is_empty());

        let frozen_state = test_state().with_catalog_mode(CatalogMode::FrozenBenchmark);
        persist_session_candidates(&frozen_state, Some("sess-preview"), &candidates, true);
        assert!(frozen_state
            .db()
            .expect("db")
            .list_session_catalog_steps("sess-preview")
            .expect("list")
            .is_empty());

        let persist_state = test_state();
        persist_session_candidates(&persist_state, Some("sess-preview"), &candidates, true);
        assert_eq!(
            persist_state
                .db()
                .expect("db")
                .list_session_catalog_steps("sess-preview")
                .expect("list")
                .len(),
            1
        );
    }
}
