// filepath: src-tauri/src/workspace/pipeline_preview.rs
use super::algorithm_change::{context, normalize_strategy, strategy_matches};
use crate::{
    commands::pipeline::planning::{prepare_pipeline, PipelinePlanRequest},
    models::{algorithm_change::PipelinePreviewResult, ObjectiveSpec, PlannedStep},
    state::AppState,
};
use tauri::AppHandle;

pub(crate) async fn prepare(
    session_id: String,
    fingerprint: String,
    spec: ObjectiveSpec,
    secondary_files: Vec<String>,
    user_overrode_warning: bool,
    app: AppHandle,
    state: &AppState,
) -> Result<PipelinePreviewResult, String> {
    let current = context(state)?;
    if current.session_id != session_id || current.fingerprint != fingerprint {
        return Err("STALE_WORKSPACE: Workspace berubah. Rancang ulang pipeline.".into());
    }
    let active = state
        .session
        .get_objective_spec()?
        .ok_or("Objective Spec belum tersedia.")?;
    let mut spec = normalize_strategy(&active, spec)?;
    // A committed pipeline can only be changed through the existing Ubah flow.
    let has_pipeline = !state
        .db()?
        .get_session_steps(&session_id)
        .map_err(|e| e.to_string())?
        .is_empty();
    let changed = !strategy_matches(&active, &spec);
    if changed && (has_pipeline || current.training_started != Some(false)) {
        return Err("Pipeline sudah aktif atau riwayat training belum dapat dibuktikan. Gunakan Ubah pada Objective Spec.".into());
    }
    if has_pipeline || current.training_started != Some(false) {
        spec = active;
    }
    let mut staged = state.clone();
    staged.session = state.session.detached()?;
    staged.session.set_objective_spec(spec.clone())?;
    let steps = prepare_pipeline(
        app,
        PipelinePlanRequest {
            target_columns: vec![spec.target_column.clone()],
            objective: spec.objective_text.clone(),
            algorithm: spec
                .algorithm
                .clone()
                .ok_or("Pilih algoritma terlebih dahulu.")?,
            training_mode: spec.training_mode.clone(),
            multi_model_candidates: spec.multi_model_candidates.clone(),
            user_overrode_warning,
            secondary_files: Some(secondary_files),
        },
        &staged,
        false,
    )
    .await?;
    publish(state, &staged, &session_id, &fingerprint, spec, steps)
}

fn publish(
    state: &AppState,
    staged: &AppState,
    session_id: &str,
    fingerprint: &str,
    spec: ObjectiveSpec,
    steps: Vec<PlannedStep>,
) -> Result<PipelinePreviewResult, String> {
    if steps.is_empty() {
        return Err("Rencana pipeline kosong. Rancang ulang pipeline.".into());
    }
    let current = context(state)?;
    if current.session_id != session_id || current.fingerprint != fingerprint {
        return Err("STALE_WORKSPACE: Workspace berubah. Rancang ulang pipeline.".into());
    }
    if serde_json::to_value(state.session.get_objective_spec()?).map_err(|e| e.to_string())?
        == serde_json::to_value(&spec).map_err(|e| e.to_string())?
    {
        return Ok(PipelinePreviewResult {
            spec,
            steps,
            context: current,
        });
    }
    // Compute the receipt before persistence; no fallible work after publication.
    let next_context = context(staged)?;
    state.session.commit_prepared(&staged.session, || {
        state.db()?.save_preview_objective(session_id, &spec)
    })?;
    Ok(PipelinePreviewResult {
        spec,
        steps,
        context: next_context,
    })
}

#[cfg(test)]
#[path = "pipeline_preview_tests.rs"]
mod tests;
