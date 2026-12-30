# Architecture — System Design

## Diagram Arsitektur

```
┌─────────────────────────────────────────────────────────────────┐
│                        TAURI DESKTOP APP                        │
│                                                                 │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │                   FRONTEND (React 19 + TS)                │  │
│  │                                                           │  │
│  │   [CSV Upload]  [Pipeline Steps]  [Result View]  [Chat]  │  │
│  │   [Settings]    [Session History] [Library Manager]      │  │
│  └──────────────────────┬────────────────────────────────────┘  │
│                         │ Tauri Commands (invoke)               │
│  ┌──────────────────────▼────────────────────────────────────┐  │
│  │                    RUST BACKEND (Tauri v2)                │  │
│  │                                                           │  │
│  │  • File Manager    • Session State    • SQLite Access     │  │
│  │  • Sidecar Manager • Script Validator • Modular Memory    │  │
│  │  • AI Router (9Router/Gemini/Claude/OpenAI)               │  │
│  │  • AES-256-GCM Encryption (ai_config key storage)         │  │
│  │                                                           │  │
│  └──────────┬─────────────────────────────┬─────────────────┘  │
│             │ HTTP localhost:47821         │ rusqlite (WAL)      │
│  ┌──────────▼──────────┐      ┌───────────▼──────────────────┐  │
│  │   PYTHON SIDECAR    │      │  SQLite DB (AppData user)    │  │
│  │   (FastAPI)         │      │                              │  │
│  │                     │      │  • episodic_memory           │  │
│  │  • ExecutionEngine  │      │  • procedural_memory         │  │
│  │  • Jupyter session  │      │  • failure_memory            │  │
│  │  • AST Validator    │      │  • prompt_patches            │  │
│  │  • Data Profiler    │      │  • sessions & pipeline_steps │  │
│  │  • Modular Trainer  │      │  • chat_messages             │  │
│  │    (cv, tune, exp)  │      │  • ai_config (AES-GCM key)   │  │
│  └──────────┬──────────┘      └──────────────────────────────┘  │
│             │ HTTPS                                              │
└─────────────┼───────────────────────────────────────────────────┘
              │
┌─────────────▼───────────────────────────────────────────────────┐
│                       AI PROVIDERS                              │
│                                                                 │
│   [9Router API]       [Gemini API]      [Claude API]            │
│   [OpenAI API]        (Custom Base URL) (Fallback Cascade)      │
│   Kredensial disimpan terenkripsi AES-256-GCM di SQLite local   │
└─────────────────────────────────────────────────────────────────┘
```

---

## Komunikasi Antar Layer

### Frontend → Rust (Tauri invoke)
```typescript
const result = await invoke('cmd_upload_csv', { path: '/path/to/file.csv' })
const step = await invoke('cmd_run_step', { stepType: 'missing_values' })
const chat = await invoke('cmd_send_chat', { message: 'Kenapa pakai median?', sessionId })
```

### Rust → Python Sidecar (HTTP Port 47821)
```rust
let response = client
    .post("http://127.0.0.1:47821/profile/dataset")
    .json(&payload)
    .send()
    .await?;

let response = client
    .post("http://127.0.0.1:47821/execute/step")
    .json(&ExecuteRequest { script, csv_path, step_type })
    .send()
    .await?;
```

### Rust → AI Provider
```rust
match provider {
    Provider::Router9 => call_router9(prompt, api_key, base_url).await,
    Provider::Gemini  => call_gemini(prompt, api_key).await,
    Provider::Claude  => call_claude(prompt, api_key).await,
    Provider::OpenAI  => call_openai(prompt, api_key).await,
}
// API key dibaca dari SQLite ai_config dan didekripsi via AES-256-GCM (security/encryption.rs)
```

### Rust → SQLite
```rust
// Semua DB access lewat rusqlite, WAL mode untuk performa
let db_path = app.path_resolver()
    .app_data_dir()      // AppData/Roaming/MLFlow Studio/
    .unwrap()
    .join("app.db");
```

---

## State Management

```
Session State (Rust in-memory, WorkspaceSession)
├── current_csv_path: Option<String>
├── dataset_profile: Option<DatasetProfile>   -- JSON dari Python profiler
├── selected_algorithm: Option<String>
├── pipeline_steps: Vec<Step>
│   ├── step_id: String (UUID)
│   ├── step_type: StepType
│   ├── status: pending | running | success | failed | skipped
│   ├── generated_script: Option<String>
│   ├── execution_result: Option<StepResult>
│   └── user_decision: Option<Decision>
├── chat_history: Vec<Message>             -- per sesi, tersimpan di SQLite
├── current_session_id: Option<String>
└── ai_provider: Provider                  -- 9router | gemini | claude | openai
```

---

## Keputusan Desain Penting

| Keputusan | Pilihan | Alasan |
|-----------|---------|--------|
| Shell | Tauri v2 | Lebih ringan dari Electron (~5MB vs ~150MB), Rust native |
| Python Engine | FastAPI Sidecar via HTTP | Isolasi proses, restart tanpa crash app utama |
| Komunikasi Rust↔Python | HTTP localhost:47821 | Mudah debug, request berbasis RESTful schemas Pydantic |
| DB | SQLite (WAL mode) | Embedded, tidak perlu server, WAL lebih cepat untuk concurrent read |
| DB Lokasi | AppData user | Tidak hilang saat update/reinstall app |
| AI Call | Dari Rust (`src-tauri/src/ai/`) | Centralized auth, fallback cascade otomatis, proteksi key |
| API Key Storage | SQLite `ai_config` (AES-256-GCM) | Format `enc:v1:<base64>` dienkripsi dengan kunci hardware lokal |
| Script Exec | Sandboxed in-memory + AST check | Keamanan: whitelist builtins, forbidden imports terblokir |
| Distribusi Python | PyInstaller sidecar | User tidak perlu install Python — embedded di bundle Tauri |
| Memory Retrieval | SQLite `db/memory/` modular | 6 sub-modul domain terisolasi, retrieval cepat tanpa external vector DB |
