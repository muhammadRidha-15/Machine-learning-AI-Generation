// filepath: src/workspace/evaluation_service.rs
//!
//! Finalisasi evaluasi sesi (`TICK-939`): rekaman `experience_evaluations`,
//! gerbang kualitas `DEC-051`, dan penulisan memori turunan (`episodic_memory`,
//! `procedural_memory`, promosi katalog step).
//!
//! Fungsi di modul ini **tidak** mengunci `state.workspace_operation()`:
//! `cmd_run_step` sudah memegang lock tersebut saat finalisasi otomatis, sedangkan
//! `cmd_finalize_session` menguncinya di boundary command.

use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};

use crate::ai::memory::template_retrieval::FEATURE_VERSION;
use crate::db::memory::evaluations::{classify_status, EvaluationRecord, EvaluationStatus};
use crate::db::pipeline_steps::provenance::{ParameterReviewUsage, TemplateUsage};
use crate::models::{SaveCustomStepInput, SessionInfo};
use crate::state::AppState;
use crate::workspace::quality_gate::{
    is_constant_prediction, resolve_baseline_score, resolve_test_metric, TestMetric,
};
use crate::workspace::step_catalog::CatalogMode;

/// Metrik uji terukur: jenis, skor uji, baseline dummy (bila ada), dan status prediksi konstan.
type Gate = Option<(TestMetric, f64, Option<f64>, bool)>;

/// Hasil finalisasi satu evaluasi sesi.
pub(crate) struct Finalization {
    pub(crate) episodic_id: Option<i64>,
    /// Selisih nyata `test_score - baseline_score`; `None` bila tidak lolos gerbang.
    pub(crate) score_improvement: Option<f64>,
    /// `false` bila evaluasi dengan isi identik sudah tercatat lebih dulu.
    pub(crate) recorded: bool,
}

/// Mencatat evaluasi sesi aktif dan menulis memori turunannya sekali saja.
pub(crate) async fn finalize_current_session(state: &AppState) -> Result<Finalization, String> {
    let session = state
        .session
        .get_current_session()?
        .ok_or_else(|| "Tidak ada sesi aktif untuk difinalisasi".to_string())?;
    finalize_session(state, &session).await
}

/// Id `episodic_memory` terakhir milik sesi (dipakai saat finalisasi diulang).
pub(crate) fn latest_episodic_id(state: &AppState, session_id: &str) -> Option<i64> {
    state
        .db()
        .ok()?
        .conn
        .query_row(
            "SELECT MAX(id) FROM episodic_memory WHERE session_id = ?1",
            [session_id],
            |row| row.get::<_, Option<i64>>(0),
        )
        .ok()?
}

async fn finalize_session(
    state: &AppState,
    session: &SessionInfo,
) -> Result<Finalization, String> {
    let profile = state.session.require_dataset_profile()?;
    let profile_json = serde_json::to_string(&profile).unwrap_or_default();
    let dataset_hash = crate::ai::memory_retriever::calculate_dataset_structural_hash(&profile);
    // `ObjectiveSpec` menang atas profil: dataset tanpa label awal hanya punya tipe
    // masalah setelah step `data_labeling`.
    let problem_type = state
        .session
        .get_objective_spec()?
        .map(|spec| spec.problem_type)
        .or_else(|| profile.problem_type.clone());
    let live_metrics = state
        .session
        .get_last_training_result()
        .ok()
        .flatten()
        .and_then(|result| result.get("metrics").cloned());

    let (steps_json, metrics, stored_score, algorithm, approved_steps, generation, ast_retry_count, review, templates) = {
        let db = state.db()?;
        let steps = db
            .get_session_steps(&session.id)
            .map_err(|error| error.to_string())?;
        let steps_json = serde_json::to_string(&steps).unwrap_or_default();

        let details = db.get_session_details(&session.id).ok().flatten();
        let algorithm = details.as_ref().and_then(|detail| detail.2.clone());
        let stored_score = details.as_ref().and_then(|detail| detail.3);

        // Metrik uji nyata: keluaran step `evaluation` lebih dulu, lalu cache eksekusi terakhir.
        let metrics = db
            .get_step_execution_summary_by_type(&session.id, "evaluation")
            .ok()
            .flatten()
            .filter(|summary| summary.status == "success")
            .and_then(|summary| summary.execution_output)
            .and_then(|output| output.get("metrics").cloned())
            .or(live_metrics);

        let approved_steps: Vec<_> = steps
            .into_iter()
            .filter(|step| {
                let is_excluded = matches!(
                    step.step_type.as_str(),
                    "load_data" | "training" | "evaluation"
                );
                !is_excluded
                    && step.user_decision.as_deref() == Some("approved")
                    && step
                        .generated_script
                        .as_ref()
                        .map(|script| !script.trim().is_empty())
                        .unwrap_or(false)
            })
            .collect();

        let generation = db
            .session_generation_usage(&session.id)
            .map_err(|error| format!("Gagal membaca token sesi: {error}"))?;
        let ast_retry_count = db
            .session_ast_retry_count(&session.id)
            .map_err(|error| format!("Gagal membaca jumlah retry AST: {error}"))?;
        let review = db
            .session_parameter_review_usage(&session.id)
            .map_err(|error| format!("Gagal membaca biaya pemeriksaan parameter: {error}"))?;
        let templates = db
            .session_template_usage(&session.id)
            .map_err(|error| format!("Gagal membaca provenance template: {error}"))?;

        (
            steps_json,
            metrics,
            stored_score,
            algorithm,
            approved_steps,
            generation,
            ast_retry_count,
            review,
            templates,
        )
    };

    // Satu pengukuran final memakai `f1_macro` (`TICK-966`) terhadap baseline dummy
    // dari artifact evaluasi (`TICK-967`); metrik lain pelengkap.
    let gate: Gate = metrics.as_ref().and_then(|metrics| {
        let (metric, test_score) = resolve_test_metric(metrics)?;
        let baseline_score = resolve_baseline_score(metrics, metric);
        let constant_prediction = is_constant_prediction(metrics);
        Some((metric, test_score, baseline_score, constant_prediction))
    });
    let test_score = gate.map(|(_, test_score, _, _)| test_score);
    let baseline_score = gate.and_then(|(_, _, baseline, _)| baseline);
    let metric_name = gate.map(|(metric, _, _, _)| metric);
    let status = if gate.is_some_and(|(_, _, _, constant)| constant) {
        EvaluationStatus::LowQuality
    } else {
        classify_status(test_score, baseline_score)
    };

    let fingerprint = evaluation_fingerprint(
        session,
        problem_type.as_deref(),
        gate,
        generation,
        ast_retry_count,
        review,
        &templates,
    );
    if state
        .session
        .is_evaluation_recorded(&session.id, fingerprint)?
    {
        return Ok(Finalization {
            episodic_id: latest_episodic_id(state, &session.id),
            score_improvement: verified_improvement(status, test_score, baseline_score),
            recorded: false,
        });
    }

    // `sessions.final_accuracy` sengaja tidak ditimpa di sini: nilainya sudah
    // ditulis accuracy-first oleh `process_execution_metrics` saat step selesai,
    // sedangkan `test_score` di sini adalah `f1_macro`.

    // Append-only, ditulis sebelum memori lain agar status gerbang menjadi sumber kebenaran.
    // Token generasi hanya diatribusikan ke baris pertama; baris template lain memakai
    // `NULL` supaya agregasi token level sesi (H1) tidak terlipat ganda.
    {
        let db = state.db()?;
        db.record_experience_evaluation(&evaluation_record(
            session,
            &dataset_hash,
            problem_type.as_deref(),
            templates.first(),
            metric_name,
            test_score,
            baseline_score,
            gate.is_some_and(|(_, _, _, constant)| constant),
            Some(generation),
            ast_retry_count,
            Some(review),
        ))
        .map_err(|error| format!("Gagal menyimpan record evaluasi: {error}"))?;
        for template in templates.iter().skip(1) {
            db.record_experience_evaluation(&evaluation_record(
                session,
                &dataset_hash,
                problem_type.as_deref(),
                Some(template),
                metric_name,
                test_score,
                baseline_score,
                gate.is_some_and(|(_, _, _, constant)| constant),
                None,
                0,
                None,
            ))
            .map_err(|error| format!("Gagal menyimpan record evaluasi template: {error}"))?;
        }
    }

    // Skrip kandidat hanya masuk procedural memory bila quality gate menghasilkan
    // `verified`; selisih nyata terhadap baseline dipakai sebagai skor perbaikan.
    let score_improvement = verified_improvement(status, test_score, baseline_score);
    let id = {
        let db = state.db()?;
        let episode_score = test_score.or(stored_score);
        let id = db
            .save_episodic_memory(
                &session.id,
                &session.dataset_name,
                Some(&dataset_hash),
                &profile_json,
                problem_type.as_deref().unwrap_or("classification"),
                algorithm.as_deref(),
                &steps_json,
                episode_score,
                metric_name.map(TestMetric::as_str),
            )
            .map_err(|error| format!("Gagal menyimpan episodic memory: {error}"))?;

        if let Some(score_improvement) = score_improvement {
            for step in approved_steps {
                if let Some(script) = step.generated_script {
                    if !script.trim().is_empty() {
                        let is_user_created = step.step_type == "custom"
                            || step.step_type == "custom_transformation";

                        let input = SaveCustomStepInput {
                            step_type: step.step_type.clone(),
                            step_name: step.step_name.clone(),
                            python_script: script,
                            trigger_condition: step.reason.clone(),
                            dataset_pattern: None,
                            score_improvement,
                            session_id: session.id.clone(),
                            is_user_created,
                            is_library_validated: false,
                            validation_reasoning: None,
                        };
                        if let Err(save_err) =
                            crate::ai::self_learning::save_user_step_on_improvement(&db, &input)
                        {
                            eprintln!(
                                "[evaluation] Warning: Failed to save user step to library on improvement: {}",
                                save_err
                            );
                        }
                    }
                }
            }
        }

        id
    };

    // Latch baru dipasang setelah `experience_evaluations` dan `episodic_memory`
    // sukses ditulis, sehingga kegagalan write tetap dapat dicoba ulang.
    state
        .session
        .mark_evaluation_recorded(&session.id, fingerprint)?;

    // Promosi otomatis fail-closed kandidat sesi yang lolos seluruh gerbang kualitas.
    // Kegagalan promosi hanya dicatat sebagai warning dan tidak menggagalkan finalisasi.
    if state.catalog_mode == CatalogMode::Interactive {
        let promoted =
            crate::workspace::step_catalog_service::promote_eligible_session_candidates(
                state,
                &session.id,
            )
            .await;
        if promoted > 0 {
            eprintln!(
                "[evaluation] {promoted} kandidat step sesi dipromosikan ke katalog global saat finalisasi."
            );
        }
    }

    Ok(Finalization {
        episodic_id: Some(id),
        score_improvement,
        recorded: true,
    })
}

/// Mencatat kegagalan eksekusi step berbasis template sebagai evaluasi
/// `low_quality` (`AC 5`) supaya *circuit breaker* template bekerja di jalur
/// eksekusi desktop, bukan hanya pada evaluasi sesi penuh.
pub(crate) fn record_template_step_failure(
    state: &AppState,
    step_id: &str,
) -> Result<(), String> {
    let session = state
        .session
        .get_current_session()?
        .ok_or_else(|| "Tidak ada sesi aktif untuk mencatat kegagalan template".to_string())?;
    let origin = state
        .db()?
        .step_generation_origin(step_id)
        .map_err(|error| format!("Gagal membaca provenance step: {error}"))?;
    // Hanya template yang benar-benar dirender yang boleh disalahkan. Step yang
    // jatuh ke AI fallback (`render_mode = 'ai'`, `fallback_used = 1`) atau yang
    // dijalankan ulang dari skrip tersimpan bukan bukti kerusakan template.
    if origin.mode.as_deref() != Some("template") || origin.fallback.is_some() {
        return Ok(());
    }
    let Some((template_id, template_version)) = origin.template else {
        return Ok(());
    };
    let profile = state.session.get_dataset_profile()?;
    let dataset_hash = profile
        .as_ref()
        .map(crate::ai::memory_retriever::calculate_dataset_structural_hash);
    let problem_type = state
        .session
        .get_objective_spec()?
        .map(|spec| spec.problem_type)
        .or_else(|| profile.and_then(|profile| profile.problem_type));
    let template = TemplateUsage {
        template_id,
        template_version,
        render_mode: origin.mode,
        fallback_used: origin.fallback.is_some(),
        fallback_reason: origin.fallback,
    };

    let db = state.db()?;
    db.record_experience_evaluation(&EvaluationRecord {
        origin: "interactive",
        arm: None,
        dataset_fp: dataset_hash.as_deref(),
        dataset_name: Some(&session.dataset_name),
        problem_type: problem_type.as_deref(),
        candidate_id: None,
        template_id: Some(template.template_id),
        template_version: Some(template.template_version),
        render_mode: template.render_mode.as_deref(),
        fallback_used: template.fallback_used,
        fallback_reason: template.fallback_reason.as_deref(),
        feature_version: Some(FEATURE_VERSION),
        split_kind: None,
        test_size_bucket: None,
        cv_folds: None,
        seed: None,
        metric_name: None,
        metric_direction: None,
        cv_score: None,
        test_score: None,
        baseline_score: None,
        constant_prediction: false,
        token_input: None,
        token_output: None,
        llm_calls: None,
        ast_retry_count: 0,
        review_calls: None,
        review_token_input: None,
        review_token_output: None,
        review_duration_ms: None,
        review_candidates: None,
    })
    .map_err(|error| format!("Gagal menyimpan kegagalan template: {error}"))?;
    Ok(())
}

/// Selisih nyata terhadap baseline hanya ada saat gerbang menyatakan `verified`.
fn verified_improvement(
    status: EvaluationStatus,
    test_score: Option<f64>,
    baseline_score: Option<f64>,
) -> Option<f64> {
    match (status, test_score, baseline_score) {
        (EvaluationStatus::Verified, Some(test_score), Some(baseline_score)) => {
            Some(test_score - baseline_score)
        }
        _ => None,
    }
}

#[allow(clippy::too_many_arguments)]
fn evaluation_record<'a>(
    session: &'a SessionInfo,
    dataset_hash: &'a str,
    problem_type: Option<&'a str>,
    template: Option<&'a TemplateUsage>,
    metric_name: Option<TestMetric>,
    test_score: Option<f64>,
    baseline_score: Option<f64>,
    constant_prediction: bool,
    generation: Option<(i64, Option<i64>, Option<i64>)>,
    ast_retry_count: i64,
    review: Option<ParameterReviewUsage>,
) -> EvaluationRecord<'a> {
    let (llm_calls, token_input, token_output) = match generation {
        Some((calls, input, output)) => (Some(calls), input, output),
        None => (None, None, None),
    };
    EvaluationRecord {
        origin: "interactive",
        arm: None,
        dataset_fp: Some(dataset_hash),
        dataset_name: Some(&session.dataset_name),
        problem_type,
        candidate_id: None,
        template_id: template.map(|template| template.template_id),
        template_version: template.map(|template| template.template_version),
        render_mode: template.and_then(|template| template.render_mode.as_deref()),
        fallback_used: template.is_some_and(|template| template.fallback_used),
        fallback_reason: template.and_then(|template| template.fallback_reason.as_deref()),
        feature_version: Some(FEATURE_VERSION),
        split_kind: None,
        test_size_bucket: None,
        cv_folds: None,
        seed: None,
        metric_name: metric_name.map(TestMetric::as_str),
        metric_direction: metric_name.map(|_| "maximize"),
        cv_score: None,
        test_score,
        baseline_score,
        constant_prediction,
        token_input,
        token_output,
        llm_calls,
        ast_retry_count,
        review_calls: review.map(|usage| usage.llm_calls),
        review_token_input: review.and_then(|usage| usage.token_input),
        review_token_output: review.and_then(|usage| usage.token_output),
        review_duration_ms: review.map(|usage| usage.duration_ms),
        review_candidates: review.map(|usage| usage.candidates),
    }
}

/// Sidik isi evaluasi untuk mencegah record ganda saat step `evaluation`
/// dicatat otomatis lalu finalisasi manual dipanggil lagi.
fn evaluation_fingerprint(
    session: &SessionInfo,
    problem_type: Option<&str>,
    gate: Gate,
    generation: (i64, Option<i64>, Option<i64>),
    ast_retry_count: i64,
    review: ParameterReviewUsage,
    templates: &[TemplateUsage],
) -> u64 {
    let mut hasher = DefaultHasher::new();
    session.id.hash(&mut hasher);
    problem_type.hash(&mut hasher);
    match gate {
        Some((metric, test_score, baseline_score, constant_prediction)) => (
            Some(metric.as_str()),
            test_score.to_bits(),
            baseline_score.map(f64::to_bits),
            constant_prediction,
        )
            .hash(&mut hasher),
        None => (None::<&str>, 0u64, None::<u64>, false).hash(&mut hasher),
    }
    generation.hash(&mut hasher);
    ast_retry_count.hash(&mut hasher);
    (review.llm_calls, review.token_input, review.token_output, review.duration_ms, review.candidates)
        .hash(&mut hasher);
    for template in templates {
        (template.template_id, template.template_version).hash(&mut hasher);
    }
    hasher.finish()
}

#[cfg(test)]
mod tests;
