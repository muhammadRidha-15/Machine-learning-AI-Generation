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
    export_path     TEXT,
    dataset_access_mode TEXT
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
    memory_used      TEXT,
    render_mode      TEXT,
    template_id      INTEGER,
    template_version INTEGER,
    fallback_used    INTEGER,
    fallback_reason  TEXT,
    token_input      INTEGER,
    token_output     INTEGER,
    llm_calls        INTEGER,
    ast_retry_count  INTEGER NOT NULL DEFAULT 0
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
    source            TEXT NOT NULL DEFAULT 'ai' CHECK (source IN ('ai', 'user', 'script', 'template')),
    ignored           INTEGER NOT NULL DEFAULT 0 CHECK (ignored IN (0, 1)),
    PRIMARY KEY (step_id, param_key)
);

-- A completed review may have an empty parameter list. NULL means retryable.
CREATE TABLE IF NOT EXISTS step_parameter_review_selections (
    step_id TEXT NOT NULL REFERENCES pipeline_steps(id) ON DELETE CASCADE,
    script_hash TEXT NOT NULL,
    selected_ids_json TEXT,
    llm_calls INTEGER NOT NULL,
    token_input INTEGER,
    token_output INTEGER,
    duration_ms INTEGER NOT NULL,
    PRIMARY KEY (step_id, script_hash)
);

CREATE TABLE IF NOT EXISTS custom_step_catalog (
    step_type         TEXT PRIMARY KEY,
    display_name      TEXT NOT NULL,
    phase             TEXT NOT NULL CHECK (phase IN ('pre_split', 'post_split_feature', 'post_training')),
    description       TEXT NOT NULL,
    default_technique TEXT,
    status            TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
    usage_count       INTEGER NOT NULL DEFAULT 1,
    created_at        TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at        TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS session_step_catalog (
    session_id        TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    step_type         TEXT NOT NULL,
    display_name      TEXT NOT NULL,
    phase             TEXT NOT NULL CHECK (phase IN ('pre_split', 'post_split_feature', 'post_training')),
    description       TEXT NOT NULL,
    default_technique TEXT,
    origin            TEXT NOT NULL DEFAULT 'candidate' CHECK (origin IN ('candidate', 'promoted_snapshot')),
    PRIMARY KEY (session_id, step_type)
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
    base_url     TEXT,
    last_used    DATETIME,
    total_calls  INTEGER DEFAULT 0
);

-- Experience memory is separate from the legacy episodic and procedural stores.
CREATE TABLE IF NOT EXISTS pipeline_templates (
    id INTEGER PRIMARY KEY,
    step_type TEXT NOT NULL,
    version INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('draft', 'active', 'superseded')),
    code_template TEXT NOT NULL,
    params_schema TEXT NOT NULL,
    capabilities TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    activated_at DATETIME,
    UNIQUE (step_type, version)
);

CREATE TABLE IF NOT EXISTS experience_evaluations (
    id INTEGER PRIMARY KEY,
    origin TEXT NOT NULL CHECK (origin IN ('interactive', 'seed', 'benchmark')),
    arm TEXT CHECK (arm IN ('ai_only', 'memory_fallback')),
    dataset_fp TEXT,
    dataset_name TEXT,
    problem_type TEXT,
    candidate_id TEXT,
    template_id INTEGER,
    template_version INTEGER,
    render_mode TEXT,
    fallback_used INTEGER,
    fallback_reason TEXT,
    feature_version TEXT,
    split_kind TEXT,
    test_size_bucket TEXT,
    cv_folds INTEGER,
    seed INTEGER,
    metric_name TEXT,
    metric_direction TEXT,
    cv_score REAL,
    test_score REAL,
    baseline_score REAL,
    status TEXT,
    token_input INTEGER,
    token_output INTEGER,
    llm_calls INTEGER,
    ast_retry_count INTEGER NOT NULL DEFAULT 0,
    token_explain_input INTEGER,
    token_explain_output INTEGER,
    explain_calls INTEGER,
    review_calls INTEGER,
    review_token_input INTEGER,
    review_token_output INTEGER,
    review_duration_ms INTEGER,
    review_candidates INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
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
INSERT OR IGNORE INTO ai_config (provider, is_active) VALUES ('9router', 1);
INSERT OR IGNORE INTO ai_config (provider, is_active) VALUES ('deepseek', 0);
INSERT OR IGNORE INTO ai_config (provider, is_active) VALUES ('openai', 0);
";

pub const CREATE_INDEXES: &str = "
CREATE INDEX IF NOT EXISTS idx_templates_step_status
    ON pipeline_templates(step_type, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_templates_one_active
    ON pipeline_templates(step_type) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_experience_dataset_arm
    ON experience_evaluations(dataset_fp, arm);
CREATE INDEX IF NOT EXISTS idx_experience_template_version
    ON experience_evaluations(template_id, template_version);

-- Append-only evaluation log (`DEC-042`): rows are execution facts, never rewritten.
CREATE TRIGGER IF NOT EXISTS experience_evaluations_append_only_update
    BEFORE UPDATE ON experience_evaluations
BEGIN
    SELECT RAISE(ABORT, 'experience_evaluations is append-only');
END;
CREATE TRIGGER IF NOT EXISTS experience_evaluations_append_only_delete
    BEFORE DELETE ON experience_evaluations
BEGIN
    SELECT RAISE(ABORT, 'experience_evaluations is append-only');
END;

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
CREATE INDEX IF NOT EXISTS idx_custom_step_catalog_status
    ON custom_step_catalog(status);
CREATE INDEX IF NOT EXISTS idx_session_step_catalog_session
    ON session_step_catalog(session_id);
";
