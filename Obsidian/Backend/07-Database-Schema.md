# 🗄️ Database Schema — SQLite

> **Lokasi File:** `/mnt/D/Obsidian/Project1/SkripsiML/Backend/07-Database-Schema.md`  
> **Source of Truth:** `src-tauri/src/db/schema.rs`, `src-tauri/src/db/connection.rs`, `src-tauri/src/security/encryption.rs`

## Init Script (`src-tauri/src/db/schema.rs`)

```sql
PRAGMA journal_mode=WAL;

-- ════════════════════════════════════════
-- CORE: SESSIONS & PIPELINE
-- ════════════════════════════════════════

CREATE TABLE IF NOT EXISTS sessions (
    id              TEXT PRIMARY KEY,  -- UUID
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    dataset_name    TEXT NOT NULL,
    dataset_path    TEXT,
    problem_type    TEXT,              -- classification / regression / clustering
    algorithm       TEXT,
    algorithm_mode  TEXT,              -- auto / manual
    status          TEXT DEFAULT 'active', -- active / completed / abandoned
    final_accuracy  REAL,
    export_path     TEXT
);

CREATE TABLE IF NOT EXISTS pipeline_steps (
    id               TEXT PRIMARY KEY,  -- UUID
    session_id       TEXT REFERENCES sessions(id),
    step_order       INTEGER,
    step_type        TEXT,              -- missing_values / encoding / scaling / train / eval / custom
    step_name        TEXT,
    status           TEXT DEFAULT 'pending', -- pending / running / success / failed / skipped
    generated_script TEXT,
    execution_output TEXT,             -- JSON: stdout, stderr, artifacts
    user_decision    TEXT,             -- approved / skipped / rejected
    decided_at       DATETIME,
    memory_used      TEXT              -- JSON: memory IDs yang digunakan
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

-- ════════════════════════════════════════
-- CORE: CHAT HISTORY
-- ════════════════════════════════════════

CREATE TABLE IF NOT EXISTS chat_history (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id      TEXT REFERENCES sessions(id),
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    role            TEXT NOT NULL,     -- user / assistant
    content         TEXT NOT NULL,
    related_step_id TEXT,              -- UUID relasi ke pipeline_steps
    provider_used   TEXT               -- 9router / gemini / claude / openai
);

-- ════════════════════════════════════════
-- CORE: AI CONFIG (MULTI-PROVIDER)
-- ════════════════════════════════════════

CREATE TABLE IF NOT EXISTS ai_config (
    id              INTEGER PRIMARY KEY,
    provider        TEXT UNIQUE,       -- 9router / gemini / claude / openai
    is_active       BOOLEAN DEFAULT 0,
    api_key_hint    TEXT,              -- 4 karakter terakhir untuk UI
    api_key         TEXT,              -- Ciphertext AES-256-GCM (enc:v1:<base64>)
    selected_model  TEXT,              -- Model pilihan per provider
    base_url        TEXT,              -- Custom endpoint URL (e.g. http://localhost:20128/v1)
    last_used       DATETIME,
    total_calls     INTEGER DEFAULT 0
);

-- Seed default rows
INSERT OR IGNORE INTO ai_config (provider, is_active) VALUES ('gemini', 0);
INSERT OR IGNORE INTO ai_config (provider, is_active) VALUES ('9router', 1);  -- default aktif
INSERT OR IGNORE INTO ai_config (provider, is_active) VALUES ('claude', 0);
INSERT OR IGNORE INTO ai_config (provider, is_active) VALUES ('openai', 0);

-- ════════════════════════════════════════
-- PHASE 5: AI MEMORY LAYER
-- ════════════════════════════════════════

-- 1. Episodic Memory: Ringkasan sesi eksperimen ML lengkap lintas sesi
CREATE TABLE IF NOT EXISTS episodic_memory (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at         DATETIME DEFAULT CURRENT_TIMESTAMP,
    session_id         TEXT REFERENCES sessions(id) ON DELETE CASCADE,
    dataset_name       TEXT NOT NULL,
    dataset_hash       TEXT,           -- SHA256 profil kolom & tipe
    dataset_profile    TEXT NOT NULL,  -- JSON: shape, dtypes, missing_values
    problem_type       TEXT NOT NULL,  -- classification / regression
    algorithm          TEXT,
    steps_taken        TEXT NOT NULL,  -- JSON array ringkasan steps
    final_accuracy     REAL,
    final_score_metric TEXT,           -- accuracy / r2 / f1_score / roc_auc
    user_feedback      TEXT,
    notes              TEXT
);

-- 2. Procedural Memory: Resep script Python yang terbukti sukses
CREATE TABLE IF NOT EXISTS procedural_memory (
    id                   INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at           DATETIME DEFAULT CURRENT_TIMESTAMP,
    step_type            TEXT NOT NULL,
    step_name            TEXT,
    trigger_condition    TEXT NOT NULL,
    dataset_pattern      TEXT,
    python_script        TEXT NOT NULL,
    success_count        INTEGER DEFAULT 1,
    avg_improvement      REAL,
    last_used            DATETIME DEFAULT CURRENT_TIMESTAMP,
    is_user_created      INTEGER DEFAULT 0,
    source_session_id    TEXT,
    is_library_validated INTEGER DEFAULT 0,  -- 1 jika divalidasi masuk Procedural Library
    validation_reasoning TEXT
);

-- 3. Failure Memory: Jejak eror runtime Python sidecar untuk pencegahan eror berulang
CREATE TABLE IF NOT EXISTS failure_memory (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at       DATETIME DEFAULT CURRENT_TIMESTAMP,
    session_id       TEXT REFERENCES sessions(id) ON DELETE SET NULL,
    step_type        TEXT NOT NULL,
    trigger_condition TEXT,
    failed_script    TEXT NOT NULL,
    error_type       TEXT NOT NULL,    -- MemoryError / ValueError / KeyError / dll
    error_message    TEXT NOT NULL,
    resolution       TEXT,
    dataset_profile  TEXT,
    occurrence_count INTEGER DEFAULT 1
);

-- 4. Prompt Patches: Usulan optimasi system prompt mandiri (Human-in-the-Loop)
CREATE TABLE IF NOT EXISTS prompt_patches (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at       DATETIME DEFAULT CURRENT_TIMESTAMP,
    target_file      TEXT NOT NULL,
    patch_type       TEXT NOT NULL,    -- rule_addition / rule_modification / few_shot_addition
    reasoning        TEXT NOT NULL,
    original_snippet TEXT,
    proposed_snippet TEXT NOT NULL,
    status           TEXT DEFAULT 'pending', -- pending / approved / rejected
    reviewed_at      DATETIME
);

-- 5. Chat Context Memory: Konsep Mem0 untuk preferensi & konteks pengguna lintas sesi
CREATE TABLE IF NOT EXISTS chat_context_memory (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    context_type    TEXT NOT NULL,     -- user_preference / dataset_context / conversation_snippet
    context_key     TEXT NOT NULL UNIQUE,
    context_value   TEXT NOT NULL,
    relevance_score REAL DEFAULT 1.0,  -- Decay score seiring waktu
    session_id      TEXT
);

-- ════════════════════════════════════════
-- INDEXES
-- ════════════════════════════════════════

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
```

---

## Migrasi Aditif & Inisialisasi Database (`src-tauri/src/db/connection.rs`)

Database dibuka via `Database::open(path)`. Alur eksekusi:
1. `conn.execute_batch(CREATE_TABLES)`: Eksekusi DDL baseline dan seed data. Seed hanya mengisi kolom baseline (`provider`, `is_active`) untuk mencegah eror kolom hilang sebelum migrasi berjalan.
2. **Additive Migrations (`ALTER TABLE ADD COLUMN`)**:
   - Kolom `ai_config`: `api_key`, `selected_model`, `base_url`. Default base_url `http://localhost:20128/v1` diisi otomatis untuk provider 9router.
   - Kolom `episodic_memory`: `dataset_name`, `dataset_hash`, `final_score_metric`.
   - Kolom `procedural_memory`: `trigger_condition`, `dataset_pattern`, `avg_improvement`, `is_user_created`, `source_session_id`, `is_library_validated`, `validation_reasoning`.
   - Kolom `failure_memory`: `occurrence_count`, `failed_script`, `error_type`, `error_message`.
3. `conn.execute_batch(CREATE_INDEXES)`: Dijalankan setelah semua kolom dipastikan ada.

---

## Keamanan Kredensial AI (`src-tauri/src/security/encryption.rs`)

- Kredensial API key disimpan di kolom `ai_config.api_key` menggunakan enkripsi terisolasi mesin **AES-256-GCM**.
- Format ciphertext: `enc:v1:<base64>` (12-byte random nonce + ciphertext + 16-byte authentication tag).
- Key diturunkan dari hardware seed (`COMPUTERNAME`, `USERNAME`, `PROCESSOR_IDENTIFIER` di Windows; `/etc/machine-id` di Unix) di-hash bersama salt aplikasi `mlflow-studio-secret-salt-v1-sqlite-storage`.
- **Backward Compatibility**: Plaintext API key lama didekripsi transparan tanpa eror dan dimigrasikan otomatis menjadi ciphertext saat penyimpanan berikutnya. Ciphertext gagal autentikasi bila dipindah ke mesin lain.
