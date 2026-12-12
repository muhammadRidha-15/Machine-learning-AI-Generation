// filepath: src/db/memory/templates/tests/retrieval.rs

use super::db;
use crate::ai::memory::template_retrieval::{retrieve_step_template, TemplateRetrieval};
use crate::db::memory::templates::PipelineTemplate;
use crate::db::schema::CREATE_INDEXES;
use crate::db::Database;
use rusqlite::{params, Result};

fn database() -> Result<Database> {
    let db = db();
    db.conn.execute_batch(CREATE_INDEXES)?;
    Ok(db)
}

fn active(db: &Database, step: &str, capabilities: &str) -> Result<PipelineTemplate> {
    let template = db.insert_template(step, "pass", "{}", capabilities)?;
    db.activate_template(template.id, template.version)?;
    Ok(template)
}

fn verified(
    db: &Database,
    template: &PipelineTemplate,
    problem: &str,
    feature: &str,
    score: Option<f64>,
) -> Result<()> {
    db.conn.execute(
        "INSERT INTO experience_evaluations
            (origin, template_id, template_version, problem_type, feature_version, test_score, status)
         VALUES ('seed', ?1, ?2, ?3, ?4, ?5, 'verified')",
        params![template.id, template.version, problem, feature, score],
    )?;
    Ok(())
}

fn retrieve(db: &Database, available: &[&str]) -> Result<TemplateRetrieval> {
    retrieve_step_template(db, "scaling", "classification", "v1", available)
}

fn matched(template: &PipelineTemplate) -> TemplateRetrieval {
    TemplateRetrieval::Match {
        id: template.id,
        version: template.version,
    }
}

#[test]
fn only_active_verified_template_for_requested_step_matches() -> Result<()> {
    let db = database()?;
    let other = active(&db, "encoding", "[]")?;
    verified(&db, &other, "classification", "v1", Some(0.99))?;
    let draft = db.insert_template("scaling", "pass", "{}", "[]")?;
    verified(&db, &draft, "classification", "v1", Some(0.90))?;
    assert_eq!(retrieve(&db, &[])?, TemplateRetrieval::NoMatch);

    let current = active(&db, "scaling", "[]")?;
    assert_eq!(retrieve(&db, &[])?, TemplateRetrieval::Incompatible);
    db.activate_template(draft.id, draft.version)?;
    assert_eq!(retrieve(&db, &[])?, matched(&draft));
    db.activate_template(current.id, current.version)?;
    assert_eq!(retrieve(&db, &[])?, TemplateRetrieval::Incompatible);
    Ok(())
}

#[test]
fn requires_exact_context_and_a_finite_verified_score() -> Result<()> {
    let db = database()?;
    let template = active(&db, "scaling", "[]")?;
    verified(&db, &template, "regression", "v1", Some(0.99))?;
    verified(&db, &template, "classification", "v2", Some(0.98))?;
    verified(&db, &template, "classification", "v1", None)?;
    verified(&db, &template, "classification", "v1", Some(f64::INFINITY))?;
    assert_eq!(retrieve(&db, &[])?, TemplateRetrieval::Incompatible);
    verified(&db, &template, "classification", "v1", Some(0.80))?;
    assert_eq!(retrieve(&db, &[])?, matched(&template));
    Ok(())
}

#[test]
fn requires_all_capabilities_and_rejects_invalid_metadata() -> Result<()> {
    let db = database()?;
    let template = active(&db, "scaling", r#"["numeric","sklearn"]"#)?;
    verified(&db, &template, "classification", "v1", Some(0.9))?;
    assert_eq!(
        retrieve(&db, &["numeric", "Scikit-learn"])?,
        TemplateRetrieval::Incompatible
    );
    assert_eq!(
        retrieve(&db, &["sklearn", "numeric", "extra"])?,
        matched(&template)
    );
    for invalid in ["not json", "{}", "null", "[1]", r#"[""]"#] {
        let template = active(&db, "scaling", invalid)?;
        verified(&db, &template, "classification", "v1", Some(0.9))?;
        assert_eq!(retrieve(&db, &["1", ""])?, TemplateRetrieval::Incompatible);
    }
    Ok(())
}

#[test]
fn evaluation_in_a_separate_database_is_not_visible() -> Result<()> {
    let benchmark = database()?;
    let seeded = active(&benchmark, "scaling", "[]")?;
    verified(&benchmark, &seeded, "classification", "v1", Some(0.9))?;
    let desktop = database()?;
    active(&desktop, "scaling", "[]")?;
    assert_eq!(retrieve(&desktop, &[])?, TemplateRetrieval::Incompatible);
    Ok(())
}

#[test]
fn legacy_pipeline_template_alias_is_found_for_canonical_and_alias_lookup() -> Result<()> {
    let db = database()?;
    let legacy = active(&db, "missing_values", "[]")?;
    verified(&db, &legacy, "classification", "v1", Some(0.9))?;

    let by_canonical =
        retrieve_step_template(&db, "imputation", "classification", "v1", &[])?;
    assert_eq!(by_canonical, matched(&legacy));

    let by_alias =
        retrieve_step_template(&db, "missing_values", "classification", "v1", &[])?;
    assert_eq!(by_alias, matched(&legacy));
    Ok(())
}

#[test]
fn ranks_distinct_candidates_by_score_then_version() -> Result<()> {
    let db = database()?;
    let older = db.insert_template("scaling", "pass", "{}", "[]")?;
    let best = db.insert_template("scaling", "pass", "{}", "[]")?;
    let newest = db.insert_template("scaling", "pass", "{}", "[]")?;
    // Allow multiple active versions only in this fixture. Make neither scan end
    // the winner: older ties on score, newest loses on score.
    db.conn.execute_batch(
        "DROP INDEX idx_templates_one_active;
         UPDATE pipeline_templates SET status = 'active';",
    )?;
    verified(&db, &older, "classification", "v1", Some(0.9))?;
    verified(&db, &best, "classification", "v1", Some(0.9))?;
    verified(&db, &newest, "classification", "v1", Some(0.8))?;
    for reverse in [false, true] {
        db.conn
            .pragma_update(None, "reverse_unordered_selects", reverse)?;
        assert_eq!(retrieve(&db, &[])?, matched(&best));
    }
    Ok(())
}

fn scored(
    db: &Database,
    template: &PipelineTemplate,
    score: Option<f64>,
    status: &str,
) -> Result<()> {
    db.conn.execute(
        "INSERT INTO experience_evaluations
            (origin, template_id, template_version, problem_type, feature_version, test_score, status)
         VALUES ('seed', ?1, ?2, 'classification', 'v1', ?3, ?4)",
        params![template.id, template.version, score, status],
    )?;
    Ok(())
}

#[test]
fn ranks_by_average_verified_score_not_a_single_peak() -> Result<()> {
    let db = database()?;
    let peak = db.insert_template("scaling", "pass", "{}", "[]")?;
    let steady = db.insert_template("scaling", "pass", "{}", "[]")?;
    db.conn.execute_batch(
        "DROP INDEX idx_templates_one_active;
         UPDATE pipeline_templates SET status = 'active';",
    )?;
    // `peak` has one lucky run (0.95) but a bad second run (0.50): average 0.725.
    scored(&db, &peak, Some(0.95), "verified")?;
    scored(&db, &peak, Some(0.50), "verified")?;
    // `steady` is consistently better on average (0.74).
    scored(&db, &steady, Some(0.74), "verified")?;

    assert_eq!(retrieve(&db, &[])?, matched(&steady));
    Ok(())
}

#[test]
fn template_with_only_low_quality_records_is_never_selected() -> Result<()> {
    let db = database()?;
    let template = active(&db, "scaling", "[]")?;
    scored(&db, &template, Some(0.90), "low_quality")?;
    scored(&db, &template, Some(0.40), "low_quality")?;

    assert_eq!(retrieve(&db, &[])?, TemplateRetrieval::Incompatible);
    Ok(())
}

#[test]
fn mixed_verified_and_low_quality_rows_average_over_verified_only() -> Result<()> {
    let db = database()?;
    let mixed = db.insert_template("scaling", "pass", "{}", "[]")?;
    let clean = db.insert_template("scaling", "pass", "{}", "[]")?;
    db.conn.execute_batch(
        "DROP INDEX idx_templates_one_active;
         UPDATE pipeline_templates SET status = 'active';",
    )?;
    // `mixed` averages only its verified rows: (0.90 + 0.70) / 2 = 0.80.
    scored(&db, &mixed, Some(0.90), "verified")?;
    scored(&db, &mixed, Some(0.70), "verified")?;
    scored(&db, &mixed, Some(1.00), "low_quality")?;
    // `clean` has one verified row below the mixed average.
    scored(&db, &clean, Some(0.78), "verified")?;

    assert_eq!(retrieve(&db, &[])?, matched(&mixed));
    Ok(())
}
