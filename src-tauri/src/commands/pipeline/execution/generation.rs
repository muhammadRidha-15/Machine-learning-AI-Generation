// filepath: src/commands/pipeline/execution/generation.rs

use std::collections::BTreeMap;

use crate::ai::memory::template_render::{render_template, RenderStatus};
use crate::ai::memory::template_retrieval::{retrieve_step_template, TemplateRetrieval};
use crate::models::pipeline::StepProvenance;
use crate::models::step_parameters::validate_parameters;
use crate::models::token::ProviderUsage;
use crate::models::PackageListResponse;
use crate::state::AppState;

// Baseline feature contract used by verified evaluations. Bump when feature semantics change.
const FEATURE_VERSION: &str = "v1";

pub(super) async fn try_template(
    state: &AppState,
    id: &str,
    step_type: &str,
    problem_type: Option<&str>,
) -> Result<(Option<String>, StepProvenance), String> {
    let packages = state
        .python_client
        .list_packages::<PackageListResponse>()
        .await
        .ok();
    let mut capabilities: Vec<String> = packages
        .as_ref()
        .into_iter()
        .flat_map(|list| &list.packages)
        .filter(|package| package.status == "installed")
        .map(|package| package.name.to_ascii_lowercase())
        .collect();
    if capabilities.iter().any(|name| name == "scikit-learn") {
        capabilities.push("sklearn".into());
    }
    let available: Vec<_> = capabilities.iter().map(String::as_str).collect();
    let canonical_step = crate::workspace::step_catalog::canonicalize_step_type(step_type);
    let (template, params) = {
        let db = state.db()?;
        let selected = retrieve_step_template(
            &db,
            &canonical_step,
            problem_type.unwrap_or_default(),
            FEATURE_VERSION,
            &available,
        )
        .map_err(|error| error.to_string())?;
        match selected {
            TemplateRetrieval::NoMatch => return Ok(rejected(None, "no_match")),
            TemplateRetrieval::Incompatible => return Ok(rejected(None, "incompatible")),
            TemplateRetrieval::Match {
                id: template_id,
                version,
            } => {
                let pair = Some((template_id, version));
                if packages.is_none() {
                    return Ok(rejected(pair, "incompatible"));
                }
                let Some(template) = db
                    .get_template(template_id, version)
                    .map_err(|error| error.to_string())?
                else {
                    return Ok(rejected(pair, "render_failed"));
                };
                let params: Vec<_> = db
                    .get_step_parameters(id)
                    .map_err(|error| error.to_string())?
                    .into_iter()
                    .filter(|parameter| !parameter.ignored)
                    .collect();
                if validate_parameters(&params).is_err() {
                    return Ok(rejected(pair, "render_failed"));
                }
                let values = params
                    .into_iter()
                    .map(|parameter| (parameter.key, parameter.value))
                    .collect::<BTreeMap<_, _>>();
                (template, values)
            }
        }
    };
    let pair = Some((template.id, template.version));
    let result = render_template(&template, &state.python_client, &params).await;
    if result.status == RenderStatus::ValidationFailed {
        return Ok(rejected(pair, "validation_failed"));
    }
    let Some(code) = result.code else {
        return Ok(rejected(pair, "render_failed"));
    };
    Ok((
        Some(code),
        StepProvenance {
            mode: Some("template"),
            template: pair,
            usage: ProviderUsage {
                input: Some(0),
                output: Some(0),
                calls: 0,
            },
            ..Default::default()
        },
    ))
}

fn rejected(
    template: Option<(i64, i64)>,
    reason: &'static str,
) -> (Option<String>, StepProvenance) {
    (
        None,
        StepProvenance {
            mode: Some("ai"),
            template,
            fallback: Some(reason),
            ..Default::default()
        },
    )
}
