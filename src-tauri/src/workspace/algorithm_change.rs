// filepath: src-tauri/src/workspace/algorithm_change.rs
use crate::commands::pipeline::planning::{prepare_pipeline, PipelinePlanRequest};
use crate::{
    models::{
        algorithm_change::{AlgorithmChangeContext, AlgorithmChangeResult},
        DatasetProfile, ObjectiveSpec,
    },
    state::AppState,
    workspace::task_registry,
};
use sha2::{Digest, Sha256};
use tauri::AppHandle;

pub(crate) fn context(state: &AppState) -> Result<AlgorithmChangeContext, String> {
    let session = state
        .session
        .get_current_session()?
        .ok_or("Tidak ada sesi aktif.")?;
    let objective = state.session.get_objective_spec()?;
    let python_session = state.session.get_python_session_id()?;
    let db = state.db()?;
    let training_started = db.training_started(&session.id)?;
    let snapshot = serde_json::to_vec(&(
        objective,
        db.get_project_steps(&session.id)
            .map_err(|e| e.to_string())?,
        python_session,
        training_started,
    ))
    .map_err(|e| e.to_string())?;
    Ok(AlgorithmChangeContext {
        session_id: session.id,
        fingerprint: format!("{:x}", Sha256::digest(snapshot)),
        training_started,
    })
}

pub(crate) fn normalize_strategy(
    active: &ObjectiveSpec,
    mut spec: ObjectiveSpec,
) -> Result<ObjectiveSpec, String> {
    // Only algorithm strategy is writable through this operation.
    let algorithm = spec
        .algorithm
        .take()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or("Pilih algoritma terlebih dahulu.")?;
    let supported = task_registry::default_candidates(None).join(", ");
    if !task_registry::is_supported_algorithm(&algorithm) {
        return Err(format!(
            "Algoritma '{}' tidak lagi didukung. Pilih salah satu dari 5 model inti: {}.",
            algorithm, supported
        ));
    }
    let mode = spec.training_mode.take().unwrap_or_else(|| "single".into());
    let mut candidates = spec.multi_model_candidates.take().unwrap_or_default();
    if mode != "single" && mode != "multi" {
        return Err("Strategi training tidak valid.".into());
    }
    candidates = candidates
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    if let Some(invalid) = candidates
        .iter()
        .find(|candidate| !task_registry::is_supported_algorithm(candidate))
    {
        return Err(format!(
            "Kandidat algoritma '{}' tidak lagi didukung. Pilih salah satu dari 5 model inti: {}.",
            invalid, supported
        ));
    }
    candidates.sort();
    candidates.dedup();
    if mode == "multi" && candidates.len() < 2 {
        return Err("Pilih minimal 2 kandidat model.".into());
    }
    Ok(ObjectiveSpec {
        algorithm: Some(algorithm),
        training_mode: Some(mode),
        multi_model_candidates: Some(candidates),
        ..active.clone()
    })
}

pub(crate) fn strategy_matches(active: &ObjectiveSpec, spec: &ObjectiveSpec) -> bool {
    let mut active_candidates = active.multi_model_candidates.clone().unwrap_or_default();
    active_candidates.sort();
    active_candidates.dedup();
    active.algorithm == spec.algorithm
        && active.training_mode.as_deref().unwrap_or("single")
            == spec.training_mode.as_deref().unwrap_or("single")
        && (spec.training_mode.as_deref() != Some("multi")
            || Some(active_candidates) == spec.multi_model_candidates)
}

pub(crate) async fn apply(
    session_id: String,
    fingerprint: String,
    spec: ObjectiveSpec,
    confirmed: bool,
    app: AppHandle,
    state: &AppState,
) -> Result<AlgorithmChangeResult, String> {
    let current = context(state)?;
    if current.session_id != session_id || current.fingerprint != fingerprint {
        return Err(
            "STALE_WORKSPACE: Workspace berubah. Tinjau pilihan lalu coba Ubah lagi.".into(),
        );
    }
    let active = state
        .session
        .get_objective_spec()?
        .ok_or("Objective Spec belum tersedia.")?;
    let spec = normalize_strategy(&active, spec)?;
    let algorithm = spec
        .algorithm
        .clone()
        .ok_or("Pilih algoritma terlebih dahulu.")?;
    let mode = spec
        .training_mode
        .clone()
        .ok_or("Strategi training tidak valid.")?;
    let candidates = spec.multi_model_candidates.clone().unwrap_or_default();
    if strategy_matches(&active, &spec) {
        return Ok(AlgorithmChangeResult {
            spec: active,
            steps: state
                .db()?
                .get_session_steps(&session_id)
                .map_err(|e| e.to_string())?,
            profile: state.session.require_dataset_profile()?,
            reset_required: false,
        });
    }
    match current.training_started {
        None => return Err("TRAINING_STATE_UNKNOWN: Riwayat training proyek lama belum dapat dibuktikan. Jalankan training pada sesi ini terlebih dahulu atau mulai sesi baru.".into()),
        Some(true) if !confirmed => return Err("TRAINING_CONFIRMATION_REQUIRED: Konfirmasi pembuatan ulang training diperlukan.".into()),
        _ => {}
    }
    let source = state.session.require_source_csv()?;
    let old_sid = state.session.get_python_session_id()?;
    let mut staged = state.clone();
    staged.session = state.session.detached()?;
    let raw = state
        .python_client
        .profile_dataset(&source)
        .await
        .map_err(|e| e.to_string())?;
    let mut profile: DatasetProfile = serde_json::from_value(raw).map_err(|e| e.to_string())?;
    profile.problem_type = Some(spec.problem_type.clone());
    staged.session.set_csv_path(source.clone())?;
    staged.session.set_dataset_profile(Some(profile.clone()))?;
    staged.session.set_objective_spec(spec.clone())?;
    let mut steps = prepare_pipeline(
        app,
        PipelinePlanRequest {
            target_columns: vec![spec.target_column.clone()],
            objective: spec.objective_text.clone(),
            algorithm: algorithm.clone(),
            training_mode: Some(mode),
            multi_model_candidates: Some(candidates),
            user_overrode_warning: false,
        },
        &staged,
        false,
    )
    .await?;
    for step in &mut steps {
        step.user_decision = None;
        if step.step_type != "load_data" {
            step.generated_script = None;
        }
    }
    // Keep user-authored preprocessing in the replacement plan; all code/results
    // generated for the previous algorithm are discarded.
    for mut custom in state
        .db()?
        .get_session_steps(&session_id)
        .map_err(|e| e.to_string())?
        .into_iter()
        .filter(|s| s.step_type == "custom")
    {
        custom.id = uuid::Uuid::new_v4().to_string();
        custom.user_decision = None;
        let pos = crate::workspace::pipeline_semantics::resolve_optimal_step_position_with_context(
            &steps, "custom", None, None,
        );
        steps.insert(pos, custom);
    }
    for (index, step) in steps.iter_mut().enumerate() {
        step.step_order = index as i32;
    }
    let (new_sid, _) = state
        .python_client
        .create_session(
            &source,
            (!spec.target_column.is_empty()).then_some(spec.target_column.as_str()),
        )
        .await
        .map_err(|e| format!("Gagal menyiapkan kernel pengganti: {e}. Coba Ubah lagi."))?;
    let commit = (|| {
        staged
            .session
            .set_python_session_id(Some(new_sid.clone()))?;
        state.session.commit_prepared(&staged.session, || {
            state
                .db()?
                .apply_algorithm_change(&session_id, &spec, &steps)
        })
    })();
    if let Err(error) = commit {
        if let Err(cleanup) = state.python_client.end_session(&new_sid).await {
            eprintln!("[algorithm-change] Staged kernel cleanup: {cleanup}");
        }
        return Err(format!(
            "Perubahan belum diterapkan: {error}. Coba Ubah lagi."
        ));
    }
    if let Some(old_sid) = old_sid {
        if let Err(cleanup) = state.python_client.end_session(&old_sid).await {
            eprintln!("[algorithm-change] Retired kernel cleanup: {cleanup}");
        }
    }
    Ok(AlgorithmChangeResult {
        spec,
        steps,
        profile,
        reset_required: true,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{db::Database, models::SessionInfo};
    use std::path::Path;

    #[test]
    fn normalize_strategy_rejects_removed_algorithm_and_candidates() {
        let active: ObjectiveSpec = serde_json::from_value(serde_json::json!({
            "objective_text": "Predict target", "problem_type": "classification", "target_column": "target",
            "algorithm": "XGBoost", "training_mode": "single", "multi_model_candidates": []
        }))
        .expect("spec");

        let mut draft = active.clone();
        draft.algorithm = Some("KNN".into());
        let err = normalize_strategy(&active, draft)
            .err()
            .expect("algoritma terhapus harus ditolak");
        assert!(err.contains("tidak lagi didukung"));

        let mut draft = active.clone();
        draft.algorithm = Some("Random Forest".into());
        draft.training_mode = Some("multi".into());
        draft.multi_model_candidates = Some(vec!["KNN".into(), "Random Forest".into()]);
        let err = normalize_strategy(&active, draft)
            .err()
            .expect("kandidat terhapus harus ditolak");
        assert!(err.contains("KNN"));
        assert!(err.contains("tidak lagi didukung"));

        let mut draft = active.clone();
        draft.algorithm = Some("Random Forest".into());
        assert!(normalize_strategy(&active, draft).is_ok());
    }

    #[test]
    fn training_attempt_invalidates_preflight_even_after_status_reset() {
        let state = AppState::test_state(Database::open(Path::new(":memory:")).expect("db"))
            .expect("state");
        state
            .db()
            .expect("db")
            .create_session("s", "data.csv")
            .expect("session");
        state
            .session
            .set_current_session(Some(SessionInfo {
                id: "s".into(),
                dataset_name: "data.csv".into(),
            }))
            .expect("active session");
        let before = context(&state).expect("context");
        state
            .db()
            .expect("db")
            .mark_training_started("s")
            .expect("latch");
        state
            .db()
            .expect("db")
            .reset_session_execution("s")
            .expect("reset");
        let after = context(&state).expect("context");
        assert_ne!(before.fingerprint, after.fingerprint);
        assert_eq!(after.training_started, Some(true));
    }

    #[test]
    fn failed_persistence_keeps_active_session_memory_and_kernel_unchanged() {
        let state = AppState::test_state(Database::open(Path::new(":memory:")).expect("db"))
            .expect("state");
        state
            .session
            .set_python_session_id(Some("old-kernel".into()))
            .expect("kernel");
        state
            .session
            .set_last_training_result(serde_json::json!({"accuracy": 0.9}))
            .expect("result");
        let staged = state.session.detached().expect("stage");
        staged
            .set_python_session_id(Some("new-kernel".into()))
            .expect("kernel");
        assert!(state
            .session
            .commit_prepared(&staged, || Err("Disk penuh".into()))
            .is_err());
        assert_eq!(
            state
                .session
                .get_python_session_id()
                .expect("kernel")
                .as_deref(),
            Some("old-kernel")
        );
        assert!(state
            .session
            .get_last_training_result()
            .expect("result")
            .is_some());
        state
            .session
            .commit_prepared(&staged, || Ok(()))
            .expect("commit");
        assert!(state
            .session
            .get_last_training_result()
            .expect("result")
            .is_none());
    }
}
