// filepath: src-tauri/src/db/memory/tests.rs

use crate::db::connection::Database;
use crate::models::memory::{
    CreatePromptPatchInput, SaveCustomStepInput, SaveFailureInput, UpsertChatContextInput,
};
use rusqlite::params;
use std::path::Path;

fn open_test_db() -> Database {
    let db = Database::open(Path::new(":memory:")).expect("Failed to open in-memory DB");
    db.conn.execute_batch("PRAGMA foreign_keys = OFF;").unwrap();
    db
}

// ── Episodic Memory ──────────────────────────────────────────────────────

#[test]
fn episodic_save_and_retrieve() {
    let db = open_test_db();
    let session_id = "sess-001";

    db.conn
        .execute(
            "INSERT INTO sessions (id, dataset_name) VALUES (?1, ?2)",
            params![session_id, "test.csv"],
        )
        .unwrap();

    let id = db
        .save_episodic_memory(
            session_id,
            "test.csv",
            Some("abc123"),
            "{}",
            "classification",
            Some("RandomForest"),
            "[{\"step\":\"imputation\"}]",
            Some(0.91),
            Some("f1_score"),
        )
        .unwrap();
    assert!(id > 0);

    let records = db.get_episodic_memories(10).unwrap();
    assert_eq!(records.len(), 1);
    assert_eq!(records[0].dataset_name, "test.csv");
    assert_eq!(records[0].problem_type, "classification");
    assert_eq!(records[0].final_accuracy, Some(0.91));
}

#[test]
fn episodic_find_similar_by_problem_type() {
    let db = open_test_db();
    db.save_episodic_memory(
        "s1",
        "a.csv",
        None,
        "{}",
        "regression",
        Some("LinearRegression"),
        "[]",
        Some(0.85),
        Some("rmse"),
    )
    .unwrap();
    db.save_episodic_memory(
        "s2",
        "b.csv",
        None,
        "{}",
        "classification",
        Some("SVM"),
        "[]",
        Some(0.78),
        Some("f1_score"),
    )
    .unwrap();

    let similar = db.find_similar_experiments("regression", None, 5).unwrap();
    assert_eq!(similar.len(), 1);
    assert_eq!(similar[0].algorithm, Some("LinearRegression".into()));
}

// ── Procedural Memory ────────────────────────────────────────────────────

#[test]
fn procedural_upsert_saves_new_entry() {
    let db = open_test_db();
    let input = SaveCustomStepInput {
        step_type: "encoding".into(),
        step_name: "label_encode".into(),
        python_script: "df['col'] = df['col'].astype('category').cat.codes".into(),
        trigger_condition: "high_cardinality == true".into(),
        dataset_pattern: None,
        score_improvement: 0.03,
        session_id: "sess-002".into(),
        is_user_created: true,
        is_library_validated: false,
        validation_reasoning: None,
    };
    db.upsert_procedural_memory(&input).unwrap();

    let snippets = db.get_procedural_snippets("encoding", 5).unwrap();
    assert_eq!(snippets.len(), 1);
    assert!(snippets[0].is_user_created);
    assert_eq!(snippets[0].avg_improvement, Some(0.03));
}

#[test]
fn procedural_user_created_sorted_first() {
    let db = open_test_db();

    let ai_step = SaveCustomStepInput {
        step_type: "scaling".into(),
        step_name: "standard_scale".into(),
        python_script: "from sklearn.preprocessing import StandardScaler".into(),
        trigger_condition: "numeric_cols > 0".into(),
        dataset_pattern: None,
        score_improvement: 0.01,
        session_id: "s1".into(),
        is_user_created: false,
        is_library_validated: false,
        validation_reasoning: None,
    };
    db.upsert_procedural_memory(&ai_step).unwrap();

    let user_step = SaveCustomStepInput {
        step_type: "scaling".into(),
        step_name: "robust_scale_user".into(),
        python_script: "from sklearn.preprocessing import RobustScaler".into(),
        trigger_condition: "has_outliers == true".into(),
        dataset_pattern: None,
        score_improvement: 0.05,
        session_id: "s2".into(),
        is_user_created: true,
        is_library_validated: false,
        validation_reasoning: None,
    };
    db.upsert_procedural_memory(&user_step).unwrap();

    let snippets = db.get_procedural_snippets("scaling", 5).unwrap();
    assert_eq!(snippets.len(), 2);
    assert!(
        snippets[0].is_user_created,
        "User-created harus urutan pertama"
    );
}

// ── Failure Memory ───────────────────────────────────────────────────────

#[test]
fn failure_save_and_increment_occurrence() {
    let db = open_test_db();
    let input = SaveFailureInput {
        session_id: None,
        step_type: "encoding".into(),
        trigger_condition: None,
        failed_script: "pd.get_dummies(df)".into(),
        error_type: "ValueError".into(),
        error_message: "Too many categories".into(),
        resolution: None,
        dataset_profile: None,
    };

    db.save_or_increment_failure(&input).unwrap();
    db.save_or_increment_failure(&input).unwrap();

    let count = db
        .get_failure_occurrence_count("encoding", "ValueError")
        .unwrap();
    assert_eq!(count, 2);
}

#[test]
fn failure_get_warnings_for_step_type() {
    let db = open_test_db();
    let input = SaveFailureInput {
        session_id: None,
        step_type: "imputation".into(),
        trigger_condition: None,
        failed_script: "df.fillna(df.mean())".into(),
        error_type: "TypeError".into(),
        error_message: "Cannot infer missing value".into(),
        resolution: Some("Use median for skewed columns".into()),
        dataset_profile: None,
    };
    db.save_or_increment_failure(&input).unwrap();

    let warnings = db.get_failure_warnings("imputation", 5).unwrap();
    assert_eq!(warnings.len(), 1);
    assert_eq!(warnings[0].error_type, "TypeError");
    assert!(warnings[0].resolution.is_some());
}

// ── Prompt Patches ───────────────────────────────────────────────────────

#[test]
fn prompt_patch_create_and_approve() {
    let db = open_test_db();
    let input = CreatePromptPatchInput {
        target_file: "ai-reference/prompts/plan-pipeline.system.md".into(),
        patch_type: "rule_addition".into(),
        reasoning: "Eror encoding berulang 2x".into(),
        original_snippet: None,
        proposed_snippet: "RULE: Periksa unique_count sebelum encoding.".into(),
    };

    let id = db.create_prompt_patch_if_not_pending(&input).unwrap();
    assert!(id.is_some());

    let patches = db.get_pending_prompt_patches().unwrap();
    assert_eq!(patches.len(), 1);
    assert_eq!(patches[0].status, "pending");

    db.review_prompt_patch(patches[0].id, true).unwrap();

    let patches_after = db.get_pending_prompt_patches().unwrap();
    assert_eq!(
        patches_after.len(),
        0,
        "Patch approved tidak muncul lagi di pending"
    );
}

#[test]
fn prompt_patch_no_duplicate_pending() {
    let db = open_test_db();
    let input = CreatePromptPatchInput {
        target_file: "prompts/plan.md".into(),
        patch_type: "rule_addition".into(),
        reasoning: "test".into(),
        original_snippet: None,
        proposed_snippet: "new rule".into(),
    };

    let first = db.create_prompt_patch_if_not_pending(&input).unwrap();
    let second = db.create_prompt_patch_if_not_pending(&input).unwrap();

    assert!(first.is_some());
    assert!(second.is_none(), "Tidak boleh ada duplikasi patch pending");
}

// ── Chat Context Memory ──────────────────────────────────────────────────

#[test]
fn chat_context_upsert_no_duplicate_key() {
    let db = open_test_db();
    let input = UpsertChatContextInput {
        context_type: "user_preference".into(),
        context_key: "preferred_algorithm".into(),
        context_value: "Random Forest".into(),
        session_id: None,
    };
    db.upsert_chat_context(&input).unwrap();

    let updated = UpsertChatContextInput {
        context_value: "Gradient Boosting".into(),
        ..input
    };
    db.upsert_chat_context(&updated).unwrap();

    let count = db.count_chat_contexts().unwrap();
    assert_eq!(count, 1, "UPSERT tidak boleh duplikasi key");

    let contexts = db.get_relevant_chat_contexts(&[], 5).unwrap();
    assert_eq!(contexts[0].context_value, "Gradient Boosting");
}

#[test]
fn chat_context_decay_removes_stale_entries() {
    let db = open_test_db();

    db.conn
        .execute(
            "INSERT INTO chat_context_memory
         (context_type, context_key, context_value, relevance_score, updated_at)
         VALUES ('user_preference', 'old_pref', 'SVM', 0.05,
                 datetime('now', '-30 days'))",
            [],
        )
        .unwrap();

    db.conn
        .execute(
            "INSERT INTO chat_context_memory
         (context_type, context_key, context_value, relevance_score, updated_at)
         VALUES ('user_preference', 'new_pref', 'XGBoost', 1.0, CURRENT_TIMESTAMP)",
            [],
        )
        .unwrap();

    db.apply_chat_context_decay(7).unwrap();

    let count = db.count_chat_contexts().unwrap();
    assert_eq!(count, 1, "Entry lama dengan score < 0.1 harus di-prune");
}

// ── Stats & Clear ────────────────────────────────────────────────────────

#[test]
fn memory_stats_reflects_all_tables() {
    let db = open_test_db();

    db.upsert_procedural_memory(&SaveCustomStepInput {
        step_type: "scaling".into(),
        step_name: "minmax".into(),
        python_script: "scaler.fit_transform(df)".into(),
        trigger_condition: "numeric".into(),
        dataset_pattern: None,
        score_improvement: 0.02,
        session_id: "s1".into(),
        is_user_created: false,
        is_library_validated: false,
        validation_reasoning: None,
    })
    .unwrap();

    db.upsert_chat_context(&UpsertChatContextInput {
        context_type: "user_preference".into(),
        context_key: "pref_metric".into(),
        context_value: "f1_score".into(),
        session_id: None,
    })
    .unwrap();

    let stats = db.get_memory_stats().unwrap();
    assert_eq!(stats.procedural_count, 1);
    assert_eq!(stats.chat_context_count, 1);
    assert_eq!(stats.episodic_count, 0);
    assert_eq!(stats.failure_count, 0);
}

#[test]
fn library_validated_queries_work() {
    let db = open_test_db();
    let input = SaveCustomStepInput {
        step_type: "custom".into(),
        step_name: "custom_clean".into(),
        python_script: "df = df.dropna()".into(),
        trigger_condition: "always".into(),
        dataset_pattern: None,
        score_improvement: 0.05,
        session_id: "s1".into(),
        is_user_created: true,
        is_library_validated: false,
        validation_reasoning: None,
    };
    let id = db.upsert_procedural_memory(&input).unwrap();
    assert!(!db
        .check_script_already_in_library("df = df.dropna()")
        .unwrap());

    db.mark_as_library_validated(id, "Generalizable cleaning step")
        .unwrap();
    assert!(db
        .check_script_already_in_library("df = df.dropna()")
        .unwrap());

    let validated = db.get_validated_library_steps(10).unwrap();
    assert_eq!(validated.len(), 1);
    assert_eq!(
        validated[0].validation_reasoning.as_deref(),
        Some("Generalizable cleaning step")
    );

    db.increment_library_step_usage("custom", "df = df.dropna()")
        .unwrap();
    let validated_after = db.get_validated_library_steps(10).unwrap();
    assert_eq!(validated_after[0].success_count, 2);

    let stats = db.get_memory_stats().unwrap();
    assert_eq!(stats.library_validated_count, 1);
}

#[test]
fn clear_memory_chat_context_only() {
    let db = open_test_db();

    db.upsert_chat_context(&UpsertChatContextInput {
        context_type: "user_preference".into(),
        context_key: "algo".into(),
        context_value: "XGBoost".into(),
        session_id: None,
    })
    .unwrap();

    db.upsert_procedural_memory(&SaveCustomStepInput {
        step_type: "scaling".into(),
        step_name: "mm".into(),
        python_script: "x".into(),
        trigger_condition: "y".into(),
        dataset_pattern: None,
        score_improvement: 0.0,
        session_id: "s".into(),
        is_user_created: false,
        is_library_validated: false,
        validation_reasoning: None,
    })
    .unwrap();

    db.clear_memory("chat_context").unwrap();

    let stats = db.get_memory_stats().unwrap();
    assert_eq!(stats.chat_context_count, 0, "Chat context harus bersih");
    assert_eq!(
        stats.procedural_count, 1,
        "Procedural memory harus tetap utuh"
    );
}
