// filepath: src/commands/pipeline/execution/rerun.rs

use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use crate::{models::ProjectStep, sidecar::client::SidecarContext, state::AppState};

fn replay_prefix_hashes(steps: &[ProjectStep], order: i32) -> Result<Vec<String>, String> {
    steps
        .iter()
        .take_while(|step| step.step_order < order)
        .filter(|step| step.status != "skipped" && step.user_decision.as_deref() != Some("skipped"))
        .map(|step| {
            let code = step
                .generated_script
                .as_deref()
                .filter(|code| !code.trim().is_empty())
                .filter(|_| step.status == "success")
                .ok_or_else(|| format!("Jalankan step '{}' terlebih dahulu.", step.step_name))?;
            Ok(format!("{:x}", Sha256::digest(code.as_bytes())))
        })
        .collect()
}

pub(super) async fn execute(
    state: &AppState,
    cancel_guard: &crate::state::StepCancelGuard,
    session_id: &str,
    steps: &[ProjectStep],
    order: i32,
    step_type: &str,
    script: &str,
    context: &SidecarContext,
) -> Result<Value, String> {
    if cancel_guard.is_cancelled() {
        return Err(super::STEP_CANCELLED_MESSAGE.to_string());
    }
    let old = state
        .session
        .get_python_session_id()?
        .ok_or("Kernel tidak tersedia. Jalankan ulang semua step.")?;
    let prefix = replay_prefix_hashes(steps, order)?;
    let mut manifest = state
        .python_client
        .get_session_replay_manifest(&old)
        .await
        .map_err(|_| "Riwayat kernel tidak tersedia. Jalankan ulang semua step.")?;
    if !manifest["dataset"]["sha256"]
        .as_str()
        .is_some_and(|hash| !hash.is_empty())
    {
        return Err("Identitas dataset tidak tersedia. Jalankan ulang semua step.".into());
    }
    // Do not replay edited or otherwise unproven predecessor scripts.
    let history = manifest["steps"]
        .as_array()
        .ok_or("Riwayat kernel tidak valid.")?;
    if prefix.len() > history.len()
        || !prefix.iter().zip(history).all(|(hash, actual)| {
            actual["code_sha256"].as_str() == Some(hash.as_str())
                && actual["status"] == "success"
                && actual["validated"] == true
                && actual["replayable"] == true
        })
    {
        return Err("Riwayat step tidak cocok. Jalankan ulang semua step.".into());
    }
    // Retain the verified prefix positions; replay appends subsequent successes.
    manifest["steps"] = json!(&history[..prefix.len()]);
    manifest["artifacts"] = json!([]);
    let target = state.session.get_target_column()?;
    let source = state.session.require_source_csv()?;
    let (temporary, _) = state
        .python_client
        .create_session(&source, target.as_deref())
        .await
        .map_err(|_| "Gagal menyiapkan kernel untuk menjalankan ulang step.")?;
    cancel_guard.set_active_session_id(Some(&temporary));
    let mut promoted = false;
    let outcome = async {
        if cancel_guard.is_cancelled() {
            return Err(super::STEP_CANCELLED_MESSAGE.to_string());
        }
        let restored = state
            .python_client
            .replay_session_manifest(&temporary, &manifest)
            .await
            .map_err(|_| "Gagal memulihkan input step. Jalankan ulang semua step.")?;
        if cancel_guard.is_cancelled() {
            return Err(super::STEP_CANCELLED_MESSAGE.to_string());
        }
        if restored["success"].as_bool() != Some(true) {
            return Err("Gagal memulihkan input step. Jalankan ulang semua step.".into());
        }
        if cancel_guard.is_cancelled() {
            return Err(super::STEP_CANCELLED_MESSAGE.to_string());
        }
        let result = state
            .python_client
            .execute_in_session(&temporary, script, Some(step_type), Some(context))
            .await
            .map_err(|error| error.to_string())?;
        if super::step_execution_succeeded(&result) {
            if cancel_guard.is_cancelled() {
                return Err(super::STEP_CANCELLED_MESSAGE.to_string());
            }
            state
                .db()?
                .invalidate_steps_after(session_id, order)
                .map_err(|error| error.to_string())?;
            state.session.replace_rerun_kernel(temporary.clone())?;
            promoted = true;
        }
        Ok(result)
    }
    .await;
    cancel_guard.set_active_session_id(None);
    let obsolete = if promoted { &old } else { &temporary };
    if let Err(error) = state.python_client.end_session(obsolete).await {
        eprintln!("[execution] Failed to close obsolete kernel: {error}");
    }
    outcome
}
