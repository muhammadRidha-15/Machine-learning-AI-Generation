// filepath: src/ai/memory/template_retrieval.rs

use crate::db::Database;

/// Baseline feature contract used by verified evaluations. Bump when feature semantics change.
pub(crate) const FEATURE_VERSION: &str = "v1";

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum TemplateRetrieval {
    Match { id: i64, version: i64 },
    NoMatch,
    Incompatible,
}

/// NoMatch means no active template for this step; Incompatible means one exists
/// but its verified evidence or required capabilities do not match.
pub(crate) fn retrieve_step_template(
    db: &Database,
    step_type: &str,
    problem_type: &str,
    feature_version: &str,
    available_capabilities: &[&str],
) -> rusqlite::Result<TemplateRetrieval> {
    let capabilities = serde_json::to_string(available_capabilities)
        .map_err(|error| rusqlite::Error::ToSqlConversionFailure(Box::new(error)))?;
    let (selected, has_active) =
        db.find_step_template(step_type, problem_type, feature_version, &capabilities)?;
    Ok(match (selected, has_active) {
        (Some((id, version)), _) => TemplateRetrieval::Match { id, version },
        (None, true) => TemplateRetrieval::Incompatible,
        (None, false) => TemplateRetrieval::NoMatch,
    })
}
