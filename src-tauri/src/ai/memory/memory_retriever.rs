// filepath: src/ai/memory/memory_retriever.rs
//
// Memory Retrieval Engine (RAG-like, Lightweight & Local-First).
//
// Mengambil ingatan paling relevan dari SQLite sebelum prompt dikirim ke AI Router:
// 1. Procedural Memory: Script Python sukses (custom step user mendapat priority boost)
// 2. Failure Memory: Peringatan eror yang harus dihindari
// 3. Similar Experiments: Ringkasan hasil eksperimen masa lalu
// 4. Chat Context: Preferensi & fakta user dari chat memory (Mem0-like)
//
// Zero AI Call Overhead — seluruh proses retrieval menggunakan query SQLite + cosine similarity.

use crate::db::Database;
use crate::models::{DatasetProfile, RelevantMemories};

/// Budget token maksimal untuk seluruh blok memori yang diinjeksikan ke prompt.
const MAX_MEMORY_TOKENS: usize = 1000;

/// Mengambil seluruh ingatan yang relevan berdasarkan konteks sesi saat ini.
pub(crate) fn retrieve_relevant_memories(
    db: &Database,
    problem_type: &str,
    step_type: Option<&str>,
    profile: Option<&DatasetProfile>,
    query_keywords: &[String],
) -> RelevantMemories {
    let mut result = RelevantMemories::default();

    // 1. Procedural Memory (Script Python sukses)
    if let Some(st) = step_type {
        if st == "overview" {
            if let Ok(user_snippets) = db.get_user_created_procedural_snippets(3) {
                result.procedural_snippets.extend(user_snippets);
            }
        } else if let Ok(snippets) = db.get_procedural_snippets(st, 2) {
            result.procedural_snippets = snippets;
        }
    }

    // 2. Failure Memory (Peringatan eror)
    if let Some(st) = step_type {
        if let Ok(warnings) = db.get_failure_warnings(st, 2) {
            result.failure_warnings = warnings;
        }
    }

    // 3. Similar Experiments (Eksperimen masa lalu)
    let dataset_hash = profile.map(|p| calculate_dataset_structural_hash(p));
    if let Ok(experiments) = db.find_similar_experiments(problem_type, dataset_hash.as_deref(), 2) {
        result.similar_experiments = experiments;
    }

    // 4. Chat Context Memory (Mem0-like)
    if let Ok(contexts) = db.get_relevant_chat_contexts(query_keywords, 3) {
        result.chat_contexts = contexts;
    }

    result
}

/// Merender seluruh memori relevan menjadi String terformat untuk diinjeksikan ke system prompt.
/// Memastikan total token terestimasi tidak melebihi `MAX_MEMORY_TOKENS` (1000 token).
pub(crate) fn format_memories_for_prompt(memories: &RelevantMemories) -> String {
    if is_empty(memories) {
        return String::new();
    }

    let mut section = String::from("\n\n## RIWAYAT MEMORI & PENGALAMAN SEBELUMNYA\n");

    // ── Procedural Memory ───────────────────────────────────────────────────
    if !memories.procedural_snippets.is_empty() {
        section.push_str("\n### Script Python Sukses Terkait (Procedural Memory):\n");
        for snippet in &memories.procedural_snippets {
            let user_tag = if snippet.is_user_created {
                " [USER-CREATED STEP]"
            } else {
                ""
            };
            let impl_text = snippet
                .avg_improvement
                .map(|imp| format!(", Avg Imp: +{:.1}%", imp * 100.0))
                .unwrap_or_default();

            section.push_str(&format!(
                "```python\n# Step: {}{} (Used {}x{})\n{}\n```\n",
                snippet.step_name.as_deref().unwrap_or(&snippet.step_type),
                user_tag,
                snippet.success_count,
                impl_text,
                truncate_script(&snippet.python_script, 300)
            ));
        }
    }

    // ── Failure Memory ───────────────────────────────────────────────────────
    if !memories.failure_warnings.is_empty() {
        section.push_str("\n### Peringatan & Eror yang Harus Dihindari (Failure Memory):\n");
        for warning in &memories.failure_warnings {
            let res_text = warning
                .resolution
                .as_deref()
                .map(|r| format!("\n  **Pencegahan:** {}", r))
                .unwrap_or_default();

            section.push_str(&format!(
                "- **Eror [{}]:** {} (Terjadi {}x){}\n",
                warning.error_type, warning.error_message, warning.occurrence_count, res_text
            ));
        }
    }

    // ── Chat Context ─────────────────────────────────────────────────────────
    if !memories.chat_contexts.is_empty() {
        section.push_str("\n### Preferensi & Konteks User (Chat Memory):\n");
        for ctx in &memories.chat_contexts {
            section.push_str(&format!(
                "- **{}:** {}\n",
                ctx.context_key, ctx.context_value
            ));
        }
    }

    // Truncate jika melebihi budget ~1000 token (~4000 karakter)
    if section.len() > MAX_MEMORY_TOKENS * 4 {
        section.truncate(MAX_MEMORY_TOKENS * 4);
        section.push_str("\n...[memori dipotong untuk menghemat token]");
    }

    section
}

/// Menghitung SHA256 struktural dari profil dataset (kolom + tipe data).
/// Digunakan untuk pencarian eksperimen serupa yang menggunakan skema data persis sama.
pub(crate) fn calculate_dataset_structural_hash(profile: &DatasetProfile) -> String {
    use std::collections::hash_map::DefaultHasher;
    use std::hash::{Hash, Hasher};

    let mut hasher = DefaultHasher::new();
    profile.shape.hash(&mut hasher);

    for col in &profile.columns {
        col.hash(&mut hasher);
    }

    format!("{:x}", hasher.finish())
}

/// Menghitung kesamaan kosinus antara dua profil dataset sederhana.
/// Profil diwakili oleh vektor 5 dimensi:
/// `[rows_log, cols, numeric_ratio, cat_ratio, missing_sum]`
#[allow(dead_code)]
pub(crate) fn dataset_profile_cosine_similarity(a: &DatasetProfile, b: &DatasetProfile) -> f64 {
    let vec_a = extract_profile_features(a);
    let vec_b = extract_profile_features(b);

    let dot_product: f64 = vec_a.iter().zip(&vec_b).map(|(x, y)| x * y).sum();
    let norm_a: f64 = vec_a.iter().map(|x| x * x).sum::<f64>().sqrt();
    let norm_b: f64 = vec_b.iter().map(|x| x * x).sum::<f64>().sqrt();

    if norm_a == 0.0 || norm_b == 0.0 {
        0.0
    } else {
        dot_product / (norm_a * norm_b)
    }
}

#[allow(dead_code)]
fn extract_profile_features(p: &DatasetProfile) -> [f64; 5] {
    let rows = p.shape.first().copied().unwrap_or(0) as f64;
    let cols = p.shape.get(1).copied().unwrap_or(p.columns.len() as i64) as f64;

    let rows_log = (rows + 1.0).ln();
    let total_cols = cols.max(1.0);
    let num_ratio = p.numeric_cols.len() as f64 / total_cols;
    let cat_ratio = p.categorical_cols.len() as f64 / total_cols;

    let missing_sum: f64 = match &p.missing_values {
        serde_json::Value::Object(map) => map.values().filter_map(|v| v.as_f64()).sum(),
        _ => 0.0,
    };

    [rows_log, cols, num_ratio, cat_ratio, missing_sum]
}

fn is_empty(m: &RelevantMemories) -> bool {
    m.procedural_snippets.is_empty()
        && m.failure_warnings.is_empty()
        && m.similar_experiments.is_empty()
        && m.chat_contexts.is_empty()
}

fn truncate_script(script: &str, max_chars: usize) -> String {
    if script.len() <= max_chars {
        script.to_string()
    } else {
        format!("{}...", &script[..max_chars])
    }
}

// ─── Unit Tests ───────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_format_memories_for_prompt_empty() {
        let memories = RelevantMemories::default();
        let formatted = format_memories_for_prompt(&memories);
        assert!(formatted.is_empty());
    }

    #[test]
    fn test_format_memories_with_procedural_and_chat() {
        use crate::models::memory::{ChatContextSnippet, ProceduralSnippet};

        let memories = RelevantMemories {
            procedural_snippets: vec![ProceduralSnippet {
                id: 1,
                step_type: "encoding".into(),
                step_name: Some("onehot".into()),
                trigger_condition: "".into(),
                python_script: "import pandas as pd".into(),
                success_count: 3,
                avg_improvement: Some(0.05),
                is_user_created: true,
                is_library_validated: false,
                validation_reasoning: None,
            }],
            chat_contexts: vec![ChatContextSnippet {
                id: 1,
                context_type: "user_preference".into(),
                context_key: "preferred_algorithm".into(),
                context_value: "Random Forest".into(),
                relevance_score: 1.0,
                updated_at: "".into(),
            }],
            ..Default::default()
        };

        let formatted = format_memories_for_prompt(&memories);
        assert!(formatted.contains("[USER-CREATED STEP]"));
        assert!(formatted.contains("preferred_algorithm"));
        assert!(formatted.contains("Random Forest"));
    }

    #[test]
    fn test_cosine_similarity_identical_profiles() {
        let p1 = DatasetProfile {
            shape: vec![1000, 10],
            columns: vec!["c1".into(), "c2".into()],
            dtypes: serde_json::Value::Null,
            missing_values: serde_json::Value::Null,
            missing_ratio: serde_json::Value::Null,
            numeric_cols: vec!["c1".into()],
            categorical_cols: vec!["c2".into()],
            unique_counts: serde_json::Value::Null,
            sample: serde_json::Value::Null,
            problem_type: Some("classification".into()),
            target_candidates: vec![],
            secondary_profiles: None,
        };

        let sim = dataset_profile_cosine_similarity(&p1, &p1);
        assert!((sim - 1.0).abs() < 1e-6);
    }
}
