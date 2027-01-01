# Phase 5 — Spesifikasi Sistem AI Memory & Self-Learning (Bahasa Indonesia)

> **Domain:** Episodic Memory Jangka Panjang, Procedural Memory, Failure Analysis, Chat Context Memory (Mem0-like), dan Engine Optimasi Prompt Mandiri (Self-Learning).
> **Status:** ✅ Selesai
> **Target Versi:** MLFlow Studio v0.6.0
> **Last Updated:** 2026-08-31

---

## 1. Ringkasan Eksekutif & Arsitektur Sistem

MLFlow Studio adalah aplikasi desktop No-Code Machine Learning berprinsip *local-first* yang dibangun dengan Tauri v2 (Rust), React/TypeScript, dan Python FastAPI sidecar. Pada Phase 1–4, AI memproses dan mengeksekusi tahapan pipeline secara efemeral (sementara per sesi). Phase 5 memperkenalkan **sistem ingatan jangka panjang dan loop pembelajaran mandiri lokal**, sehingga aplikasi dapat:

1. **Belajar dari riwayat eksperimen sebelumnya** (episodic memory)
2. **Menggunakan kembali pola kode Python yang sukses** (procedural memory)
3. **Belajar dari custom step yang dibuat user** (user-created step → auto-save ke procedural memory)
4. **Mencegah eror runtime yang berulang** (failure memory)
5. **Memperbaiki system prompt secara bertahap** dengan persetujuan pengguna (*Human-in-the-Loop*)
6. **Mengingat konteks chat & preferensi user** (chat context memory — konsep Mem0)

```
┌───────────────────────────────────────────────────────────────────────────────────┐
│                                   FRONTEND UI                                     │
│  - Dashboard Memory & Modal Insight    - Modal Review Optimasi Prompt             │
│  - Chat Context Indicator              - Pengaturan Privasi & Hapus Memori        │
└────────────────                         ▲                                         ┘
                                          │ Tauri Commands (IPC)
┌─────────────────────────────────────────┴─────────────────────────────────────────┐
│                                TAURI BACKEND (RUST)                               │
│                                                                                   │
│  ┌───────────────────────┐   ┌─────────────────────────┐   ┌───────────────────┐  │
│  │ Memory Retrieval      │   │ Chat Context Memory     │   │ Self-Learning     │  │
│  │ Engine (RAG-like)     │   │ (Mem0-like)             │   │ Prompt Optimizer  │  │
│  └───────────────────────┘   └─────────────────────────┘   └───────────────────┘  │
│                                                                                   │
│  ┌───────────────────────┐   ┌─────────────────────────┐   ┌───────────────────┐  │
│  │ Engine Memori         │   │ Engine Pencarian (RAG)  │   │ Learning Engine   │  │
│  │ - Perekam Episodik    │   │ - Kesamaan Vektor/Cosine│   │ - Analisis Gagal  │  │
│  │ - Penyimpan Prosedural│   │ - Profiling & Leksikal  │   │ - Optimizer Prompt│  │
│  │ - Log Kegagalan       │   │                         │   │ - Generator Diff  │  │
│  └───────────┬───────────┘   └────────────┬────────────┘   └─────────┬─────────┘  │
│              │                            │                          │            │
│              ▼                            ▼                          ▼            │
│  ┌─────────────────────────────────────────────────────────────────────────────┐  │
│  │                       Database Lokal SQLite (`app.db`)                      │  │
│  │  - episodic_memory  - procedural_memory  - failure_memory  - prompt_patches   │  │
│  └─────────────────────────────────────────────────────────────────────────────┘  │
│                                           ▲                                       │
│                                           │ Injeksi Memori Relevan                │
│                              ┌────────────┴────────────┐                          │
│                              │ Dynamic Prompt Engine   │                          │
│                              │ - System Prompts + RAG  │                          │
│                              └────────────┬────────────┘                          │
└───────────────────────────────────────────┼───────────────────────────────────────┘
                                            ▼ Panggilan API
┌───────────────────────────────────────────────────────────────────────────────────┐
│                              AI ROUTER (9Router / Gemini)                         │
└───────────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Skema Database & Model Data

### 2.1 Skema Tabel SQLite (`src-tauri/src/db/schema.rs`)
Struktur database SQLite memperluas tabel `episodic_memory`, `procedural_memory`, dan `failure_memory` serta menambahkan tabel baru `prompt_patches` untuk mengelola usulan perbaikan prompt.

```sql
-- 1. Episodic Memory (Perekaman eksperimen & hasil akhir sesi)
CREATE TABLE IF NOT EXISTS episodic_memory (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at        DATETIME DEFAULT CURRENT_TIMESTAMP,
    session_id        TEXT REFERENCES sessions(id) ON DELETE CASCADE,
    dataset_name      TEXT NOT NULL,
    dataset_profile   TEXT NOT NULL, -- Blob JSON metadata & profil dataset
    dataset_hash      TEXT,          -- Structural SHA256 dari kolom & tipe data
    problem_type      TEXT NOT NULL, -- classification, regression, clustering
    algorithm         TEXT,          -- Algoritma ML akhir yang digunakan
    steps_taken       TEXT NOT NULL, -- Blob JSON ringkasan langkah pipeline
    final_accuracy    REAL,
    final_score_metric TEXT,        -- Contoh: "f1_score", "rmse", "r2"
    user_feedback     TEXT,          -- "positive", "negative", "neutral"
    notes             TEXT
);

-- 2. Procedural Memory (Templat script Python & panduan sukses)
CREATE TABLE IF NOT EXISTS procedural_memory (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at        DATETIME DEFAULT CURRENT_TIMESTAMP,
    step_type         TEXT NOT NULL, -- Contoh: "imputation", "encoding", "scaling", "custom_transformation"
    step_name         TEXT,
    trigger_condition TEXT NOT NULL, -- Kondisi pemicu ketika langkah ini cocok
    dataset_pattern   TEXT,          -- Matcher JSON: e.g. {"has_missing": true, "high_cardinality": true}
    python_script     TEXT NOT NULL, -- Kode Python yang telah terbukti berhasil
    success_count     INTEGER DEFAULT 1,
    avg_improvement   REAL,          -- Peningkatan rata-rata score setelah step ini
    last_used         DATETIME DEFAULT CURRENT_TIMESTAMP,
    is_user_created   BOOLEAN DEFAULT 0, -- TRUE jika step dibuat/dimodifikasi manual oleh user
    source_session_id TEXT            -- Session ID asal step ini pertama kali dibuat/digunakan
);

-- 3. Failure Memory (Perekaman eror runtime & pola perbaikan)
CREATE TABLE IF NOT EXISTS failure_memory (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at        DATETIME DEFAULT CURRENT_TIMESTAMP,
    session_id        TEXT REFERENCES sessions(id) ON DELETE SET NULL,
    step_type         TEXT NOT NULL,
    trigger_condition TEXT,
    failed_script     TEXT NOT NULL,
    error_type        TEXT NOT NULL, -- Contoh: "ValueError", "KeyError", "MemoryError"
    error_message     TEXT NOT NULL,
    resolution        TEXT,          -- Strategi atau kode perbaikan yang diterapkan
    dataset_profile   TEXT,          -- Profiling dataset saat eror terjadi
    occurrence_count  INTEGER DEFAULT 1
);

-- 4. Prompt Patches (Usulan optimasi prompt dengan Human-in-the-Loop)
CREATE TABLE IF NOT EXISTS prompt_patches (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at        DATETIME DEFAULT CURRENT_TIMESTAMP,
    target_file       TEXT NOT NULL, -- Contoh: "ai-reference/prompts/plan-pipeline.system.md"
    patch_type        TEXT NOT NULL, -- "rule_addition", "rule_modification", "few_shot_addition"
    reasoning         TEXT NOT NULL, -- Alasan AI mengapa prompt perlu diubah
    original_snippet  TEXT,
    proposed_snippet  TEXT NOT NULL,
    status            TEXT DEFAULT 'pending', -- 'pending', 'approved', 'rejected'
    reviewed_at       DATETIME
);

-- 5. Chat Context Memory (Mem0-like: user preferences, context, chat history)
CREATE TABLE IF NOT EXISTS chat_context_memory (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at        DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at        DATETIME DEFAULT CURRENT_TIMESTAMP,
    context_type      TEXT NOT NULL, -- 'user_preference', 'dataset_context', 'conversation_snippet'
    context_key       TEXT NOT NULL, -- Contoh: 'preferred_algorithm', 'last_discussed_column', 'user_goal'
    context_value     TEXT NOT NULL, -- Blob JSON atau teks bebas
    relevance_score   REAL DEFAULT 1.0, -- Decay score: makin lama makin turun
    session_id        TEXT,          -- Opsional: link ke session tertentu
    embedding_vector  BLOB           -- Opsional: vector embedding untuk semantic search (future)
);

-- Indeks Kinerja & Pencarian
CREATE INDEX IF NOT EXISTS idx_episodic_problem ON episodic_memory(problem_type);
CREATE INDEX IF NOT EXISTS idx_episodic_hash ON episodic_memory(dataset_hash);
CREATE INDEX IF NOT EXISTS idx_procedural_step ON procedural_memory(step_type);
CREATE INDEX IF NOT EXISTS idx_procedural_user_created ON procedural_memory(is_user_created);
CREATE INDEX IF NOT EXISTS idx_failure_step_error ON failure_memory(step_type, error_type);
CREATE INDEX IF NOT EXISTS idx_chat_context_type ON chat_context_memory(context_type);
CREATE INDEX IF NOT EXISTS idx_chat_context_key ON chat_context_memory(context_key);
```

### 2.2 Model Data Rust (`src-tauri/src/models/memory.rs`)
```rust
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MemoryStats {
    pub procedural_count: i64,
    pub user_created_steps_count: i64,
    pub episodic_count: i64,
    pub failure_count: i64,
    pub pending_patches_count: i64,
    pub chat_context_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RelevantMemories {
    pub procedural_snippets: Vec<ProceduralSnippet>,
    pub failure_warnings: Vec<FailureWarning>,
    pub similar_experiments: Vec<SimilarExperiment>,
    pub chat_contexts: Vec<ChatContextSnippet>, // Konteks chat relevan untuk AI
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProceduralSnippet {
    pub id: i64,
    pub step_type: String,
    pub trigger_condition: String,
    pub python_script: String,
    pub success_count: i32,
    pub avg_improvement: Option<f64>,
    pub is_user_created: bool, // Flag custom step dari user
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatContextSnippet {
    pub id: i64,
    pub context_type: String,
    pub context_key: String,
    pub context_value: String,
    pub relevance_score: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FailureWarning {
    pub id: i64,
    pub error_type: String,
    pub error_message: String,
    pub resolution: Option<String>,
    pub failed_script_snippet: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SimilarExperiment {
    pub session_id: String,
    pub dataset_name: String,
    pub problem_type: String,
    pub algorithm: Option<String>,
    pub final_accuracy: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PromptPatch {
    pub id: i64,
    pub created_at: String,
    pub target_file: String,
    pub patch_type: String,
    pub reasoning: String,
    pub original_snippet: Option<String>,
    pub proposed_snippet: String,
    pub status: String,
}
```

---

## 3. Komponen Utama Sistem

### 3.1 Retrieval & Matching Engine (`src-tauri/src/ai/memory_retriever.rs`)
Sebelum mengirim permintaan pembuatan langkah ke AI Router (9Router/Gemini), **Memory Retriever** mencari memori yang paling relevan untuk diinjeksikan ke prompt.

- **Strategi Pencarian Hybrid:**
  1. **Penyaringan Leksikal & Struktural:** Cocokkan berdasarkan `problem_type` (klasifikasi/regresi), `step_type` (contoh: `encoding`), dan metadata data (`unique_counts > 10` atau rasio missing > 0.3).
  2. **Kesamaan Kosinus (Vektor Profil Dataset):** Menghitung derajat kemiripan antara profil data yang sedang diolah dengan eksperimen lama di `episodic_memory`.
  3. **Prioritas Custom Step:** Step yang dibuat user (`is_user_created = true`) mendapat **priority boost** karena mencerminkan keahlian domain user.
- **Batas Payload & Retrieval:**
  - Ambil maksimal **2** script `procedural_memory` yang paling relevan (prioritaskan user-created jika ada).
  - Ambil maksimal **3** chat context (`chat_context_memory`) berdasarkan relevansi keyword terhadap query.
  - Ambil maksimal **2** peringatan eror `failure_memory` yang sesuai dengan `step_type`.
  - Batas maksimal token untuk injeksi memori: **1000 token** (dari sebelumnya 750 — penambahan untuk chat context).

### 3.2 Dynamic Prompt Injection (`src-tauri/src/ai/prompt_engine.rs`)
Mengintegrasikan memori yang berhasil diambil ke dalam fungsi `render_step_prompt()` dan `render_prompt()` menggunakan variabel template `{{relevant_procedural_memories}}` dan `{{failure_warnings}}`.

```markdown
<!-- Format Injeksi ke System Prompt -->
## RIWAYAT MEMORI & PENGALAMAN SEBELUMNYA

### Kode Python Sukses Terkait (Procedural Memory):
```python
# Berhasil digunakan pada dataset serupa (Success Count: 5, User-Created: Ya)
{{procedural_memory_block}}
```

### Peringatan & Eror yang Harus Dihindari (Failure Memory):
- **Tipe Eror:** `ValueError: Cannot use OneHotEncoder on column 'City' with 150 unique categories.`
  **Aturan Pencegahan:** Periksa unique_counts sebelum memilih metode encoding.

### Preferensi & Konteks User (Chat Memory):
- User lebih suka Random Forest dibandingkan SVM
- Target kolom yang pernah dibahas: 'churn'
{{chat_context_block}}
```

### 3.3 Custom Step Auto-Save ke Procedural Memory
Ketika user membuat atau memodifikasi step secara manual (custom step) **dan sesi berhasil menghasilkan skor lebih tinggi** dari sesi sebelumnya:
1. Step type, kode Python, dan kondisi trigger disimpan ke `procedural_memory` dengan flag `is_user_created = true`.
2. Skor peningkatan (`avg_improvement`) dihitung: `new_score - previous_best_score`.
3. Pada sesi berikutnya dengan dataset serupa, retriever akan **memprioritaskan** step buatan user ini.

**Kapan disimpan:** Setelah `cmd_finalize_session` dipanggil dan skor akhir lebih tinggi dari baseline.

### 3.4 Engine Post-Mortem & Self-Learning Mandiri (`src-tauri/src/ai/self_learning.rs`)
Jika terjadi eror saat eksekusi kode Python di sidecar:
1. **Penangkapan Eror:** Sidecar mengembalikan `execution_output` dan traceback.
2. **Diagnosis Otomatis:** Rust memanggil AI Router dengan prompt diagnosis `diagnose-failure.system.md`.
3. **Token Tracking:** Setelah AI Router menjawab, panggil `state.session.track_usage_and_emit(&app, response.prompt_tokens, response.completion_tokens)` — token untuk proses diagnosis dicatat ke indikator token global.
4. **Pencatatan Kegagalan:** Eror dan perbaikannya dicatat ke dalam tabel `failure_memory`.
5. **Pemicu Usulan Optimasi Prompt:** Jika eror serupa terjadi >= 2 kali pada dataset berbeda, sistem akan membuat draf usulan di tabel `prompt_patches`.

### 3.5 Chat Context Memory Engine (`src-tauri/src/ai/chat_memory.rs`)
Engine Mem0-like untuk menyimpan dan mengambil konteks chat user:
1. **Auto-extract dari chat:** Setelah AI Chat menghasilkan respons (yang sudah tercatat token-nya via `chat/send.rs`), engine mengekstrak fakta penting menggunakan keyword matching. Tidak ada AI call tambahan di langkah ini — tidak ada token ekstra yang dihabiskan.
2. **Upsert ke SQLite:** Fakta disimpan dengan `context_key` unik — jika sudah ada, `context_value` diperbarui dan `relevance_score` direset.
3. **Relevance Decay:** Background task harian mengurangi `relevance_score` (x0.95/hari) — konteks lama yang tidak pernah diakses akan di-prune. Tidak ada AI call, tidak ada token dihabiskan.
4. **Retrieval saat chat:** Sebelum generate respons AI Chat, engine mengambil top-N konteks berdasarkan keyword overlap dengan pesan user. Konteks ini diinjeksikan ke prompt sebelum dikirim ke AI Router — token ekstra dari konteks ini **sudah otomatis tercatat** karena `track_usage_and_emit` dipanggil di `chat/send.rs` setelah AI Router menjawab.

---

## 4. Alur Optimasi Prompt (Human-in-the-Loop)

MLFlow Studio menerapkan prinsip **Human-in-the-Loop** secara ketat. AI dilarang mengubah file system prompt secara langsung tanpa persetujuan pengguna.

```
[ Langkah Pipeline Dieksekusi / Gagal ]
                  │
                  ▼
[ Analisis Post-Mortem & Evaluasi Ambang Batas ]
                  │ (Syarat terpenuhi: terjadi >= 2x eror atau pola sangat sukses)
                  ▼
[ Buat Draf Patch di Tabel `prompt_patches` ]
                  │
                  ▼
[ Tampilkan Notifikasi UI: "AI Mengusulkan Perbaikan Prompt" ]
                  │
                  ▼
[ Pengguna Membuka Modal Review Diff ]
     ├── Disetujui  ──> Rust memperbarui file Markdown di `ai-reference/prompts/`
     └── Ditolak    ──> Status patch diubah jadi 'rejected', dicatat agar tidak diusulkan lagi
```

---

## 5. Perintah Tauri IPC (`src-tauri/src/commands/memory.rs`)

```rust
// 1. Mengambil statistik memori untuk UI settings/dashboard
#[tauri::command]
pub async fn cmd_get_memory_stats(
    state: tauri::State<'_, AppState>,
) -> Result<MemoryStats, String>;

// 2. Mengambil riwayat eksperimen episodik
#[tauri::command]
pub async fn cmd_get_episodic_memories(
    state: tauri::State<'_, AppState>,
    limit: Option<usize>,
) -> Result<Vec<EpisodicMemoryRecord>, String>;

// 3. Query pencarian memori relevan (untuk pipeline AI)
#[tauri::command]
pub async fn cmd_query_relevant_memories(
    state: tauri::State<'_, AppState>,
    step_type: String,
    problem_type: String,
    dataset_profile_json: String,
) -> Result<RelevantMemories, String>;

// 4. Mengambil daftar patch prompt yang menunggu review
#[tauri::command]
pub async fn cmd_get_pending_prompt_patches(
    state: tauri::State<'_, AppState>,
) -> Result<Vec<PromptPatch>, String>;

// 5. Keputusan pengguna terhadap usulan patch
#[tauri::command]
pub async fn cmd_review_prompt_patch(
    state: tauri::State<'_, AppState>,
    patch_id: i64,
    approved: bool,
) -> Result<(), String>;

// 6. Privasi & pembersihan memori
#[tauri::command]
pub async fn cmd_clear_memory(
    state: tauri::State<'_, AppState>,
    memory_type: String, // "procedural", "episodic", "failure", "chat_context", "all"
) -> Result<(), String>;

// 7. Save custom step ke procedural memory (dipanggil saat finalize session)
#[tauri::command]
pub async fn cmd_save_custom_step_to_memory(
    state: tauri::State<'_, AppState>,
    step_type: String,
    step_name: String,
    python_script: String,
    trigger_condition: String,
    dataset_pattern_json: String,
    score_improvement: f64,
    session_id: String,
) -> Result<i64, String>;

// 8. Query chat context memory (Mem0-like)
#[tauri::command]
pub async fn cmd_get_chat_context(
    state: tauri::State<'_, AppState>,
    query_keywords: Vec<String>,
    limit: Option<usize>,
) -> Result<Vec<ChatContextSnippet>, String>;

// 9. Upsert satu entry chat context (auto-extract dari AI Chat)
#[tauri::command]
pub async fn cmd_upsert_chat_context(
    state: tauri::State<'_, AppState>,
    context_type: String,
    context_key: String,
    context_value: String,
    session_id: Option<String>,
) -> Result<(), String>;
```

---

## 6. Komponen Antarmuka Pengguna (Frontend React UI)

1. **Pengaturan Memori & Panel Statistik (`src/features/settings/MemorySettingsSection.tsx`):**
   - Kartu statistik: Jumlah Templat Prosedural, Custom Steps dari User, Eksperimen Episodik, Peringatan Eror, Chat Context tersimpan.
   - Toggle Opt-In / Opt-Out memori (Privasi data pengguna).
   - Tombol "Hapus Cache Memori" per tipe (`procedural`, `episodic`, `failure`, `chat_context`, `all`).
2. **Modal Review Optimasi Prompt (`src/features/memory/PromptPatchReviewModal.tsx`):**
   - Tampilan visual perbandingan diff (*before vs after*).
   - Penjelasan penalaran AI ("Mengapa prompt ini disarankan untuk diperbaiki").
   - Tombol aksi: `Setujui & Simpan Prompt`, `Tolak`.
3. **Badge Memori pada Langkah Pipeline (`src/features/pipeline/StepMemoryBadge.tsx`):**
   - Indikator visual ketika memori masa lalu digunakan oleh AI dalam memformulasi kode Python.
   - Badge khusus untuk custom step yang berasal dari memory user (`is_user_created = true`).
4. **Chat Context Indicator (`src/features/chat/ChatMemoryIndicator.tsx`):**
   - Indikator sederhana di header chat yang menunjukkan berapa banyak konteks memory yang sedang aktif.
   - Tooltip menampilkan daftar konteks yang sedang digunakan AI Chat.

---

## 7. Tiket Implementasi & Urutan Pengerjaan

Lihat folder `/mnt/D/Obsidian/Project1/SkripsiML/Tickets/` untuk rincian tiket tracer-bullet vertikal:

- **TICK-501:** Skema SQLite (5 tabel: episodic, procedural, failure, prompt_patches, chat_context) & Rust Domain Model
- **TICK-502:** Memory Retrieval Engine: RAG-like retrieval, custom step priority, injeksi prompt dinamis
- **TICK-503:** Custom Step Auto-Save ke Procedural Memory & Engine Post-Mortem Kegagalan
- **TICK-504:** Chat Context Memory Engine (Mem0-like): auto-extract, upsert, relevance decay, retrieval
- **TICK-505:** Tauri IPC Commands (9 command baru) & UI: Settings Dashboard, PromptPatch Modal, Memory Badges
