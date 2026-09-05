// filepath: src/models/memory.rs
//
// Domain models untuk Phase 5 — AI Memory & Self-Learning System.
//
// Setiap struct di file ini merepresentasikan satu bentuk "ingatan" yang
// disimpan di SQLite dan dikembalikan ke frontend melalui Tauri IPC.

use serde::{Deserialize, Serialize};

// ─── Aggregated Stats ─────────────────────────────────────────────────────────

/// Ringkasan jumlah entri di seluruh tabel memori.
/// Digunakan oleh dashboard Settings untuk menampilkan status memori.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct MemoryStats {
    pub procedural_count: i64,
    pub user_created_steps_count: i64,
    pub library_validated_count: i64,
    pub episodic_count: i64,
    pub failure_count: i64,
    pub pending_patches_count: i64,
    pub chat_context_count: i64,
}

// ─── Retrieval Bundle ─────────────────────────────────────────────────────────

/// Kumpulan memori relevan yang diambil sebelum AI Router dipanggil.
/// Isi struct ini diinjeksikan ke dalam system prompt sebagai konteks tambahan.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct RelevantMemories {
    /// Script Python yang terbukti berhasil untuk step serupa.
    pub procedural_snippets: Vec<ProceduralSnippet>,
    /// Peringatan eror yang pernah terjadi pada step/dataset serupa.
    pub failure_warnings: Vec<FailureWarning>,
    /// Eksperimen episodik dengan dataset/problem type serupa.
    pub similar_experiments: Vec<SimilarExperiment>,
    /// Preferensi dan konteks user yang diekstrak dari chat (Mem0-like).
    pub chat_contexts: Vec<ChatContextSnippet>,
}

// ─── Episodic Memory ─────────────────────────────────────────────────────────

/// Rekaman satu eksperimen ML yang sudah selesai.
/// Disimpan ke `episodic_memory` saat `cmd_finalize_session` dipanggil.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EpisodicMemoryRecord {
    pub id: i64,
    pub created_at: String,
    pub session_id: Option<String>,
    pub dataset_name: String,
    pub dataset_hash: Option<String>,
    pub problem_type: String,
    pub algorithm: Option<String>,
    /// JSON array ringkasan step yang telah dieksekusi.
    pub steps_taken: String,
    pub final_accuracy: Option<f64>,
    /// Nama metrik yang digunakan (contoh: "f1_score", "rmse", "silhouette").
    pub final_score_metric: Option<String>,
    pub user_feedback: Option<String>,
}

/// Potongan eksperimen serupa untuk ditampilkan sebagai konteks ke AI.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SimilarExperiment {
    pub session_id: Option<String>,
    pub dataset_name: String,
    pub problem_type: String,
    pub algorithm: Option<String>,
    pub final_accuracy: Option<f64>,
    pub final_score_metric: Option<String>,
}

// ─── Procedural Memory ───────────────────────────────────────────────────────

/// Script Python terbukti sukses untuk satu jenis step pipeline.
/// `is_user_created = true` berarti user yang membuat/mengubah step ini
/// dan mendapat prioritas lebih tinggi saat retrieval.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProceduralSnippet {
    pub id: i64,
    pub step_type: String,
    pub step_name: Option<String>,
    pub trigger_condition: String,
    pub python_script: String,
    pub success_count: i32,
    /// Rata-rata peningkatan skor akibat step ini (dibanding baseline).
    pub avg_improvement: Option<f64>,
    /// True jika step ini dibuat atau dimodifikasi langsung oleh user.
    pub is_user_created: bool,
    /// True jika step ini divalidasi oleh AI untuk bisa dipakai di dataset lain.
    pub is_library_validated: bool,
    /// Alasan AI mengapa step ini generalizable atau tidak.
    pub validation_reasoning: Option<String>,
}

/// Input untuk menyimpan custom step user ke procedural memory.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SaveCustomStepInput {
    pub step_type: String,
    pub step_name: String,
    pub python_script: String,
    pub trigger_condition: String,
    pub dataset_pattern: Option<String>,
    pub score_improvement: f64,
    pub session_id: String,
    pub is_user_created: bool,
    pub is_library_validated: bool,
    pub validation_reasoning: Option<String>,
}

// ─── Failure Memory ───────────────────────────────────────────────────────────

/// Peringatan eror dari eksekusi Python yang pernah gagal.
/// Diinjeksikan ke prompt sebagai peringatan agar AI menghindari pola yang sama.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FailureWarning {
    pub id: i64,
    pub step_type: String,
    pub error_type: String,
    pub error_message: String,
    /// Strategi perbaikan yang telah diterapkan (jika ada).
    pub resolution: Option<String>,
    /// Berapa kali eror ini terulang.
    pub occurrence_count: i32,
}

/// Input untuk menyimpan eror eksekusi Python ke failure memory.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SaveFailureInput {
    pub session_id: Option<String>,
    pub step_type: String,
    pub trigger_condition: Option<String>,
    pub failed_script: String,
    pub error_type: String,
    pub error_message: String,
    pub resolution: Option<String>,
    pub dataset_profile: Option<String>,
}

// ─── Prompt Patches ───────────────────────────────────────────────────────────

/// Draf usulan perubahan system prompt oleh AI.
/// Tidak diterapkan sampai user menyetujui (Human-in-the-Loop).
/// Status: "pending" | "approved" | "rejected"
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PromptPatch {
    pub id: i64,
    pub created_at: String,
    /// Path file prompt yang diusulkan untuk diubah.
    pub target_file: String,
    /// Tipe perubahan: "rule_addition" | "rule_modification" | "few_shot_addition"
    pub patch_type: String,
    /// Penjelasan AI mengapa perubahan ini diperlukan.
    pub reasoning: String,
    pub original_snippet: Option<String>,
    pub proposed_snippet: String,
    pub status: String,
    pub reviewed_at: Option<String>,
}

/// Input untuk membuat draf prompt patch baru.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreatePromptPatchInput {
    pub target_file: String,
    pub patch_type: String,
    pub reasoning: String,
    pub original_snippet: Option<String>,
    pub proposed_snippet: String,
}

// ─── Chat Context Memory (Mem0-like) ─────────────────────────────────────────

/// Satu fakta atau preferensi yang diekstrak dari percakapan chat user.
/// Disimpan di `chat_context_memory` dan diambil kembali saat AI Chat menjawab
/// agar respons tetap kontekstual lintas sesi.
///
/// Tipe context yang umum:
/// - "user_preference": preferensi algoritma, metrik, dll
/// - "dataset_context": kolom target, tipe masalah yang dibahas
/// - "conversation_snippet": tujuan user, constraint yang diketahui
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatContextSnippet {
    pub id: i64,
    pub context_type: String,
    /// Kunci unik untuk context ini (contoh: "preferred_algorithm").
    pub context_key: String,
    /// Nilai context (contoh: "Random Forest").
    pub context_value: String,
    /// Skor relevansi 0.0–1.0. Berkurang seiring waktu (relevance decay).
    pub relevance_score: f64,
    pub updated_at: String,
}

/// Input untuk menyimpan atau memperbarui satu entri chat context.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpsertChatContextInput {
    pub context_type: String,
    pub context_key: String,
    pub context_value: String,
    pub session_id: Option<String>,
}
