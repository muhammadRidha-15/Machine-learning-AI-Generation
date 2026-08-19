pub const CREATE_TABLES: &str = "
PRAGMA journal_mode=WAL;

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

CREATE TABLE IF NOT EXISTS episodic_memory (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    session_id      TEXT REFERENCES sessions(id),
    dataset_profile TEXT,
    problem_type    TEXT,
    algorithm       TEXT,
    steps_taken     TEXT,
    final_accuracy  REAL,
    user_feedback   TEXT,
    notes           TEXT
);

CREATE TABLE IF NOT EXISTS procedural_memory (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at        DATETIME DEFAULT CURRENT_TIMESTAMP,
    step_type         TEXT NOT NULL,
    step_name         TEXT,
    trigger_condition TEXT,
    python_script     TEXT NOT NULL,
    guide_md          TEXT,
    success_count     INTEGER DEFAULT 1,
    last_used         DATETIME,
    avg_accuracy      REAL,
    tags              TEXT
);

CREATE TABLE IF NOT EXISTS failure_memory (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at        DATETIME DEFAULT CURRENT_TIMESTAMP,
    session_id        TEXT REFERENCES sessions(id),
    step_type         TEXT NOT NULL,
    trigger_condition TEXT,
    failed_script     TEXT,
    error_type        TEXT,
    error_message     TEXT,
    resolution        TEXT,
    dataset_profile   TEXT
);

CREATE TABLE IF NOT EXISTS chat_history (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id      TEXT REFERENCES sessions(id),
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    role            TEXT NOT NULL,
    content         TEXT NOT NULL,
    related_step_id TEXT,
    provider_used   TEXT
);

CREATE TABLE IF NOT EXISTS ai_config (
    id           INTEGER PRIMARY KEY,
    provider     TEXT UNIQUE,
    is_active    BOOLEAN DEFAULT 0,
    api_key_hint TEXT,
    api_key      TEXT,
    last_used    DATETIME,
    total_calls  INTEGER DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_steps_session
    ON pipeline_steps(session_id);
CREATE INDEX IF NOT EXISTS idx_procedural_step_type
    ON procedural_memory(step_type);
CREATE INDEX IF NOT EXISTS idx_failure_step_type
    ON failure_memory(step_type);
CREATE INDEX IF NOT EXISTS idx_chat_session
    ON chat_history(session_id);

INSERT OR IGNORE INTO ai_config (provider, is_active) VALUES ('antigravity', 0);
INSERT OR IGNORE INTO ai_config (provider, is_active) VALUES ('gemini', 0);
INSERT OR IGNORE INTO ai_config (provider, is_active) VALUES ('9router', 1);
";
