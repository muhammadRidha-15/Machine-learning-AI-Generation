pub const CREATE_TABLES: &str = "
PRAGMA journal_mode=WAL;

-- ─── Core: Sessions ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS sessions (
    id              TEXT PRIMARY KEY,
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    dataset_name    TEXT NOT NULL,
    dataset_path    TEXT,
    problem_type    TEXT,
    algorithm       TEXT,
    algorithm_mode  TEXT,
    status          TEXT DEFAULT 'active',
    final_accuracy  REAL,
    export_path     TEXT
);

-- ─── Core: Pipeline ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS pipeline_steps (
    id               TEXT PRIMARY KEY,
    session_id       TEXT REFERENCES sessions(id),
    step_order       INTEGER,
    step_type        TEXT,
    step_name        TEXT,
    status           TEXT DEFAULT 'pending',
    generated_script TEXT,
    execution_output TEXT,
    user_decision    TEXT,
    decided_at       DATETIME,
    memory_used      TEXT
);

CREATE TABLE IF NOT EXISTS step_parameters (
    step_id           TEXT NOT NULL REFERENCES pipeline_steps(id) ON DELETE CASCADE,
    param_key         TEXT NOT NULL,
    param_label       TEXT NOT NULL,
    param_description TEXT NOT NULL,
    param_type        TEXT NOT NULL,
    value             TEXT NOT NULL,
    default_value     TEXT NOT NULL,
    options           TEXT,
    min_value         REAL,
    max_value         REAL,
    step_value        REAL,
    unit              TEXT,
    PRIMARY KEY (step_id, param_key)
);

-- ─── Core: Chat ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS chat_history (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id      TEXT REFERENCES sessions(id),
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    role            TEXT NOT NULL,
    content         TEXT NOT NULL,
    related_step_id TEXT,
    provider_used   TEXT
);

-- ─── Core: AI Config ─────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS ai_config (
    id           INTEGER PRIMARY KEY,
    provider     TEXT UNIQUE,
    is_active    BOOLEAN DEFAULT 0,
    api_key_hint TEXT,
    api_key      TEXT,
    selected_model TEXT,
    last_used    DATETIME,
    total_calls  INTEGER DEFAULT 0
);

-- ─── Phase 5: Memory Layer ────────────────────────────────────────────────────
--
-- Episodic Memory: Merekam ringkasan eksperimen ML lengkap per sesi.
-- Digunakan untuk menemukan pola keberhasilan lintas sesi dan dataset serupa.
--
CREATE TABLE IF NOT EXISTS episodic_memory (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at         DATETIME DEFAULT CURRENT_TIMESTAMP,
    session_id         TEXT REFERENCES sessions(id) ON DELETE CASCADE,
    dataset_name       TEXT NOT NULL,
    dataset_hash       TEXT,
    dataset_profile    TEXT NOT NULL,
    problem_type       TEXT NOT NULL,
    algorithm          TEXT,
    steps_taken        TEXT NOT NULL,
    final_accuracy     REAL,
    final_score_metric TEXT,
    user_feedback      TEXT,
    notes              TEXT
);

--
-- Procedural Memory: Menyimpan script Python yang terbukti berhasil.
-- is_user_created = 1 berarti step ini dibuat/dimodifikasi langsung oleh user
-- dan diprioritaskan saat retrieval pada dataset serupa.
--
CREATE TABLE IF NOT EXISTS procedural_memory (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at        DATETIME DEFAULT CURRENT_TIMESTAMP,
    step_type         TEXT NOT NULL,
    step_name         TEXT,
    trigger_condition TEXT NOT NULL,
    dataset_pattern   TEXT,
    python_script     TEXT NOT NULL,
    success_count     INTEGER DEFAULT 1,
    avg_improvement   REAL,
    last_used         DATETIME DEFAULT CURRENT_TIMESTAMP,
    is_user_created   INTEGER DEFAULT 0,
    source_session_id TEXT,
    is_library_validated INTEGER DEFAULT 0,
    validation_reasoning TEXT
);

--
-- Failure Memory: Mencatat eror runtime Python beserta diagnosisnya.
-- Digunakan sebagai peringatan saat AI merencanakan step serupa di masa depan.
--
CREATE TABLE IF NOT EXISTS failure_memory (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at       DATETIME DEFAULT CURRENT_TIMESTAMP,
    session_id       TEXT REFERENCES sessions(id) ON DELETE SET NULL,
    step_type        TEXT NOT NULL,
    trigger_condition TEXT,
    failed_script    TEXT NOT NULL,
    error_type       TEXT NOT NULL,
    error_message    TEXT NOT NULL,
    resolution       TEXT,
    dataset_profile  TEXT,
    occurrence_count INTEGER DEFAULT 1
);

--
-- Prompt Patches: Draf usulan perubahan system prompt oleh AI.
-- Hanya diterapkan setelah persetujuan eksplisit dari user (Human-in-the-Loop).
-- Status: 'pending' | 'approved' | 'rejected'
--
CREATE TABLE IF NOT EXISTS prompt_patches (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at       DATETIME DEFAULT CURRENT_TIMESTAMP,
    target_file      TEXT NOT NULL,
    patch_type       TEXT NOT NULL,
    reasoning        TEXT NOT NULL,
    original_snippet TEXT,
    proposed_snippet TEXT NOT NULL,
    status           TEXT DEFAULT 'pending',
    reviewed_at      DATETIME
);

--
-- Chat Context Memory (Mem0-like): Menyimpan preferensi dan konteks user
-- yang diekstrak dari percakapan chat. Diambil kembali saat AI Chat menjawab
-- agar respons tetap relevan dengan konteks user lintas sesi.
-- relevance_score: skor relevansi yang berkurang seiring waktu (decay).
--
CREATE TABLE IF NOT EXISTS chat_context_memory (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    context_type    TEXT NOT NULL,
    context_key     TEXT NOT NULL UNIQUE,
    context_value   TEXT NOT NULL,
    relevance_score REAL DEFAULT 1.0,
    session_id      TEXT
);

-- ─── Seed: AI Config ─────────────────────────────────────────────────────────
INSERT OR IGNORE INTO ai_config (provider, is_active) VALUES ('antigravity', 0);
INSERT OR IGNORE INTO ai_config (provider, is_active) VALUES ('gemini', 0);
INSERT OR IGNORE INTO ai_config (provider, is_active) VALUES ('9router', 1);
INSERT OR IGNORE INTO ai_config (provider, is_active) VALUES ('claude', 0);
INSERT OR IGNORE INTO ai_config (provider, is_active) VALUES ('openai', 0);
";

pub const CREATE_INDEXES: &str = "
CREATE INDEX IF NOT EXISTS idx_steps_session
    ON pipeline_steps(session_id);
CREATE INDEX IF NOT EXISTS idx_chat_session
    ON chat_history(session_id);

CREATE INDEX IF NOT EXISTS idx_episodic_problem_type
    ON episodic_memory(problem_type);
CREATE INDEX IF NOT EXISTS idx_episodic_hash
    ON episodic_memory(dataset_hash);

CREATE INDEX IF NOT EXISTS idx_procedural_step_type
    ON procedural_memory(step_type);
CREATE INDEX IF NOT EXISTS idx_procedural_user_created
    ON procedural_memory(is_user_created);
CREATE INDEX IF NOT EXISTS idx_procedural_library
    ON procedural_memory(is_library_validated);

CREATE INDEX IF NOT EXISTS idx_failure_step_error
    ON failure_memory(step_type, error_type);

CREATE INDEX IF NOT EXISTS idx_chat_context_type
    ON chat_context_memory(context_type);
CREATE INDEX IF NOT EXISTS idx_chat_context_key
    ON chat_context_memory(context_key);
";
