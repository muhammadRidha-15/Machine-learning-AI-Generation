// filepath: src/commands/pipeline/execution/parameter_review.rs

use std::collections::BTreeMap;
use std::time::Instant;

use serde::Serialize;
use serde_json::Value;

use crate::ai::dataset_access::DatasetAccessMode;
use crate::ai::router::{FailedProviderCalls, TaskType};
use crate::models::step_parameters::{tracked_step_kind, validate_parameters, ParameterSource};
use crate::models::token::ProviderUsage;
use crate::models::StepParameter;
use crate::state::AppState;

// Only application-defined names from the tracked parameter contract cross the provider boundary.
type ContractFields = &'static [(&'static str, &'static str)];

fn fields(canonical: &str) -> ContractFields {
    match canonical {
        "training" => &[
            ("max_depth", "number"),
            ("n_estimators", "number"),
            ("learning_rate", "number"),
            ("max_features", "number"),
        ],
        "split_data" => &[("test_size", "number")],
        "imputation" | "missing_values" => &[("strategy", "select")],
        "scaling" => &[("feature_range", "list")],
        "encoding" => &[("handle_unknown", "select")],
        "feature_selection" => &[("k", "number"), ("threshold", "number")],
        "feature_engineering" => &[("max_features", "number")],
        "dimensionality_reduction" => &[("n_components", "number")],
        "drop_columns" | "drop_irrelevant" => &[("columns", "list")],
        "class_balancing" => &[("replace", "boolean"), ("n_samples", "number")],
        "text_cleaning" => &[
            ("lowercase", "boolean"),
            ("remove_stopwords", "boolean"),
            ("stopword_language", "select"),
            ("deduplicate", "boolean"),
        ],
        "text_vectorization" => &[
            ("max_features", "number"),
            ("ngram_min", "number"),
            ("ngram_max", "number"),
            ("min_df", "number"),
            ("lowercase", "boolean"),
            ("stop_words", "select"),
        ],
        "data_labeling" => &[
            ("source_column", "string"),
            ("threshold", "number"),
            ("operator", "select"),
            ("label_true", "string"),
            ("label_false", "string"),
            ("classes", "list"),
            ("source_kind", "select"),
            ("fallback_label", "string"),
            ("weak_label", "boolean"),
        ],
        // No reliable binding for script-defined outlier cutoffs.
        _ => &[],
    }
}

fn eligible(mode: Option<DatasetAccessMode>, render_mode: Option<&str>) -> bool {
    matches!(
        mode,
        Some(DatasetAccessMode::StructureOnly | DatasetAccessMode::SampleData)
    ) && render_mode == Some("ai")
}

#[derive(Serialize)]
struct CandidateMetadata {
    id: usize,
    name: &'static str,
    #[serde(rename = "type")]
    kind: &'static str,
}

fn candidates(
    fields: ContractFields,
    literals: &BTreeMap<String, Value>,
    stored: &[StepParameter],
) -> Vec<(CandidateMetadata, StepParameter)> {
    fields
        .iter()
        .enumerate()
        .filter_map(|(id, &(name, kind))| {
            let value = literals.get(name)?;
            let previous = stored.iter().find(|param| param.key == name);
            if previous.is_some_and(|param| param.ignored || param.source == ParameterSource::User)
            {
                return None;
            }
            let mut param = previous.cloned().unwrap_or_else(|| StepParameter {
                key: name.into(),
                label: name.into(),
                description: String::new(),
                param_type: kind.into(),
                value: value.clone(),
                default: value.clone(),
                options: match name {
                    "strategy" => Some(
                        ["mean", "median", "most_frequent", "constant"]
                            .map(str::to_owned)
                            .into(),
                    ),
                    "handle_unknown" => Some(
                        [
                            "error",
                            "ignore",
                            "use_encoded_value",
                            "infrequent_if_exist",
                        ]
                        .map(str::to_owned)
                        .into(),
                    ),
                    "how" => Some(
                        ["left", "right", "outer", "inner", "cross"]
                            .map(str::to_owned)
                            .into(),
                    ),
                    "stopword_language" | "stop_words" => {
                        Some(["none", "english", "indonesian"].map(str::to_owned).into())
                    }
                    "operator" => {
                        Some([">=", ">", "<=", "<"].map(str::to_owned).into())
                    }
                    "source_kind" => {
                        Some(["numeric", "category", "text"].map(str::to_owned).into())
                    }
                    _ => None,
                },
                min: None,
                max: None,
                step: None,
                unit: None,
                source: ParameterSource::Script,
                ignored: false,
            });
            if param.param_type != kind {
                return None;
            }
            if name == "classes"
                && !param
                    .value
                    .as_array()
                    .is_some_and(|values| values.len() >= 2)
            {
                return None;
            }
            param.value = value.clone();
            param.source = ParameterSource::Script;
            validate_parameters(std::slice::from_ref(&param)).ok()?;
            Some((
                CandidateMetadata {
                    id: id + 1,
                    name,
                    kind,
                },
                param,
            ))
        })
        .collect()
}

fn selected_candidates(
    ids: &[usize],
    candidates: Vec<(CandidateMetadata, StepParameter)>,
) -> Vec<StepParameter> {
    candidates
        .into_iter()
        .filter_map(|(metadata, parameter)| {
            (ids.iter().filter(|&&id| id == metadata.id).count() == 1).then_some(parameter)
        })
        .collect()
}

pub(super) enum PendingParameters {
    Direct(Vec<StepParameter>),
    Reviewed {
        canonical: &'static str,
        ids: Vec<usize>,
    },
}

async fn local_candidates(
    state: &AppState,
    id: &str,
    canonical: &str,
    script: &str,
) -> Option<Vec<(CandidateMetadata, StepParameter)>> {
    let fields = fields(canonical);
    if fields.is_empty() {
        return Some(vec![]);
    }
    let names: Vec<_> = fields.iter().map(|(name, _)| *name).collect();
    let literals = state
        .python_client
        .parameter_literals(script, canonical, &names)
        .await
        .ok()?;
    let stored = state.db().ok()?.get_step_parameters(id).ok()?;
    Some(candidates(fields, &literals, &stored))
}

impl PendingParameters {
    pub(super) async fn verified(
        self,
        state: &AppState,
        id: &str,
        script: &str,
    ) -> Option<Vec<StepParameter>> {
        match self {
            Self::Direct(parameters) => Some(parameters),
            Self::Reviewed { canonical, ids } if !ids.is_empty() => Some(selected_candidates(
                &ids,
                local_candidates(state, id, canonical, script).await?,
            )),
            Self::Reviewed { .. } => None,
        }
    }
}

pub(super) async fn review(
    track_usage: impl FnOnce(u64, u64),
    state: &AppState,
    id: &str,
    step: &str,
    script: &str,
    proposed: Option<Vec<StepParameter>>,
) -> Option<PendingParameters> {
    let Some(canonical) = tracked_step_kind(step) else {
        return proposed.map(PendingParameters::Direct);
    };
    let finish = |ids| PendingParameters::Reviewed { canonical, ids };
    {
        let db = state.db().ok()?;
        let mode = state.session.get_dataset_access_mode().ok().flatten();
        if !eligible(mode, db.step_render_mode(id).ok()?.as_deref())
            || db.get_step_script(id).ok()?.as_deref() != Some(script)
        {
            return None;
        }
        if let Some(ids) = db.completed_parameter_review(id, script).ok()? {
            return Some(finish(ids));
        }
    }
    let start = Instant::now();
    let candidates = local_candidates(state, id, canonical, script).await?;
    let trusted = proposed
        .filter(|items| !items.is_empty())
        .and_then(|items| {
            let ids: Vec<_> = candidates
                .iter()
                .filter(|(_, local)| {
                    items.iter().any(|p| {
                        p.key == local.key
                            && p.param_type == local.param_type
                            && p.value == local.value
                    })
                })
                .map(|(metadata, _)| metadata.id)
                .collect();
            (ids.len() == items.len() && ids.len() == candidates.len()).then_some(ids)
        });
    let (result, usage) = if candidates.is_empty() || trusted.is_some() {
        (Some(trusted.unwrap_or_default()), ProviderUsage::default())
    } else {
        let prompt = serde_json::json!({"step_type": canonical, "candidates": candidates.iter().map(|(metadata, _)| metadata).collect::<Vec<_>>()}).to_string();
        let router = state.ai_router().ok()?.clone();
        match router.route(TaskType::DataAnalysis, &prompt,
            "Identify relevant parameter candidates for this step type. Return only a JSON array of candidate IDs, or [].").await {
            Ok(response) => {
                // Session meter may use estimates; persisted usage never does.
                track_usage(response.prompt_tokens, response.completion_tokens);
                let result = serde_json::from_str::<Vec<usize>>(&response.content).ok().map(|ids|
                    candidates.iter().filter_map(|(metadata, _)| {
                        let id = metadata.id;
                        (ids.iter().filter(|&&candidate| candidate == id).count() == 1).then_some(id)
                    }).collect());
                (result, response.usage)
            }
            Err(error) => (None, ProviderUsage {
                calls: error.downcast_ref::<FailedProviderCalls>().map_or(0, |error| error.0),
                ..ProviderUsage::default()
            }),
        }
    };
    let elapsed = i64::try_from(start.elapsed().as_millis()).unwrap_or(i64::MAX);
    state
        .db()
        .ok()?
        .record_parameter_review(id, script, result.as_deref(), usage, elapsed)
        .ok()?;
    result.map(finish)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn review_eligibility_is_tracked_ai_with_project_policy_only() {
        let mode = Some(DatasetAccessMode::StructureOnly);
        assert!(eligible(mode, Some("ai")));
        assert!(!eligible(None, Some("ai")));
        for kind in ["plot_roc", "custom"] {
            assert!(!tracked_step_kind(kind).is_some());
        }
        for source in [None, Some("template"), Some("user_edit")] {
            assert!(!eligible(mode, source));
        }
    }

    #[test]
    fn metadata_has_no_values_and_unknown_or_duplicate_ids_do_not_match() {
        let canonical = tracked_step_kind("model_training").unwrap();
        let fields = fields(canonical);
        assert_eq!(canonical, "training");
        let literals = BTreeMap::from([
            ("max_depth".into(), serde_json::json!(987654)),
            ("n_estimators".into(), serde_json::json!(3210)),
            ("learning_rate".into(), serde_json::json!("not numeric")),
            ("secret_column".into(), serde_json::json!("secret value")),
        ]);
        let items = candidates(fields, &literals, &[]);
        assert_eq!(items.len(), 2);
        assert_eq!(
            serde_json::to_value(&items[0].0).unwrap(),
            serde_json::json!({"id":1,"name":"max_depth","type":"number"})
        );
        let selected = selected_candidates(&[1, 1, 2, 999], items);
        assert_eq!(selected.len(), 1);
        assert_eq!(selected[0].key, "n_estimators");
        assert_eq!(selected[0].source, ParameterSource::Script);
    }

    #[test]
    fn text_steps_expose_reviewable_parameter_fields() {
        assert_eq!(
            tracked_step_kind("text_cleaning"),
            Some("text_cleaning"),
            "text_cleaning wajib tracked"
        );
        assert_eq!(fields("text_cleaning").len(), 4);

        let literals = BTreeMap::from([
            ("max_features".into(), serde_json::json!(2000)),
            ("ngram_min".into(), serde_json::json!(1)),
            ("ngram_max".into(), serde_json::json!(2)),
            ("min_df".into(), serde_json::json!(2)),
            ("lowercase".into(), serde_json::json!(true)),
            ("stop_words".into(), serde_json::json!("indonesian")),
        ]);
        let items = candidates(fields("text_vectorization"), &literals, &[]);
        assert_eq!(items.len(), 6);
        assert!(items
            .iter()
            .any(|(metadata, parameter)| metadata.name == "max_features"
                && parameter.value == serde_json::json!(2000)));
    }

    #[test]
    fn data_labeling_contract_fields_are_validated_for_review() {
        assert_eq!(tracked_step_kind("data_labeling"), Some("data_labeling"));
        assert_eq!(tracked_step_kind("auto_labeling"), Some("data_labeling"));
        let contract = fields("data_labeling");
        let names: Vec<&str> = contract.iter().map(|(name, _)| *name).collect();
        assert_eq!(
            names,
            vec![
                "source_column",
                "threshold",
                "operator",
                "label_true",
                "label_false",
                "classes",
                "source_kind",
                "fallback_label",
                "weak_label",
            ]
        );

        let literals = BTreeMap::from([
            ("source_column".into(), serde_json::json!("Perceived_Stress_Score")),
            ("threshold".into(), serde_json::json!(27)),
            ("operator".into(), serde_json::json!(">=")),
            ("label_true".into(), serde_json::json!("high")),
            ("label_false".into(), serde_json::json!("normal")),
            ("classes".into(), serde_json::json!(["high", "normal"])),
            ("source_kind".into(), serde_json::json!("numeric")),
            ("fallback_label".into(), serde_json::json!("normal")),
            ("weak_label".into(), serde_json::json!(false)),
        ]);
        let items = candidates(contract, &literals, &[]);
        assert_eq!(items.len(), 9);
        let operator = items
            .iter()
            .find(|(metadata, _)| metadata.name == "operator")
            .expect("operator candidate");
        assert!(operator
            .1
            .options
            .as_ref()
            .is_some_and(|options| options.contains(&">=".to_string())));
        let source_kind = items
            .iter()
            .find(|(metadata, _)| metadata.name == "source_kind")
            .expect("source_kind candidate");
        assert!(source_kind
            .1
            .options
            .as_ref()
            .is_some_and(|options| options.contains(&"numeric".to_string())));

        let invalid = BTreeMap::from([
            ("operator".into(), serde_json::json!("==")),
            ("threshold".into(), serde_json::json!("27")),
            ("source_kind".into(), serde_json::json!("float")),
            ("fallback_label".into(), serde_json::json!(" ")),
            ("classes".into(), serde_json::json!(["high"])),
        ]);
        assert!(candidates(contract, &invalid, &[]).is_empty());
    }

    #[tokio::test]
    async fn zero_candidate_review_is_recorded_separately_from_generation_cost() {
        use crate::db::Database;
        use crate::models::pipeline::StepProvenance;
        use std::path::Path;

        let db = Database::open(Path::new(":memory:")).expect("open in-memory db");
        db.conn
            .execute(
                "INSERT INTO pipeline_steps (id, step_type) VALUES ('st', 'outlier_removal')",
                [],
            )
            .expect("insert step");
        let state = AppState::test_state(db).expect("test state");
        state
            .session
            .set_dataset_access_mode(Some(DatasetAccessMode::StructureOnly))
            .expect("set dataset access mode");
        let script = "df = df";
        state
            .db()
            .expect("db")
            .save_generated_step(
                "st",
                Some(script),
                &StepProvenance {
                    mode: Some("ai"),
                    ..Default::default()
                },
            )
            .expect("save ai step");

        let pending = review(|_, _| {}, &state, "st", "outlier_removal", script, None).await;
        assert!(
            matches!(&pending, Some(PendingParameters::Reviewed { ids, .. }) if ids.is_empty()),
            "tracked step without contract fields still records a completed review"
        );
        assert!(pending
            .expect("review recorded")
            .verified(&state, "st", script)
            .await
            .is_none());

        let (ids, calls, input, output): (Option<String>, i64, Option<i64>, Option<i64>) = state
            .db()
            .expect("db")
            .conn
            .query_row(
                "SELECT selected_ids_json, llm_calls, token_input, token_output
                 FROM step_parameter_review_selections",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )
            .expect("recorded review");
        assert_eq!((ids.as_deref(), calls, input, output), (Some("[]"), 0, None, None));

        let generation: (i64, Option<i64>, Option<i64>) = state
            .db()
            .expect("db")
            .conn
            .query_row(
                "SELECT llm_calls, token_input, token_output FROM pipeline_steps WHERE id = 'st'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .expect("generation provenance");
        assert!(generation.1.is_none(), "review cost stays separate from generation provenance");
    }
}
