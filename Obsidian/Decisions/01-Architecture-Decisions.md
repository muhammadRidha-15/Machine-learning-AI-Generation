# Architecture Decisions — Detail Teknis

## Keputusan arsitektur terkini

- **DEC-033 — Two-Step Planning:** `planning.rs` membuat Step A untuk struktur pipeline, lalu Step B mengisi metode/parameter dengan hasil Column Advisor. Dua panggilan AI berurutan; sumber detail: [[00-Decision-Log]].
- **DEC-034 — Column Advisor:** statistik kolom dihitung deterministik di `python-engine/core/profiling.py`; guard skewness dan IQR mencegah nilai statistik tak valid serta outlier palsu pada kolom konstan.
- **DEC-035 — Multi-model training:** seleksi 5-fold CV pada training split, balanced RandomizedSearchCV hingga 10 iterasi pada kandidat terbaik, evaluasi akhir pada held-out test set. Preprocessor berada dalam pipeline per fold.
- **DEC-036 — AI gateway:** Rust menangani 9Router, Gemini, Claude, OpenAI; fallback berurutan. Prompt renderer dan memory retriever ada di `src-tauri/src/ai/engine/` dan `memory/`. Rincian: [[../AI/02-AI-Integration]].
- **DEC-037 — Settings save:** panel menjalankan validasi sebelum save; kontrak multi-tab memakai `SettingsPanelHandle` dan dirty tracking.

## Struktur Folder Aktual

---

## Struktur Folder Aktual (M0 selesai)

```
C:\ProjectCoding\Ai-Dekstop-ML\
├── src-tauri/src/
│   ├── lib.rs              ← Entry point, setup DB, manage AppState
│   ├── main.rs             ← Thin wrapper: memanggil lib::run()
│   ├── state.rs            ← AppState { db, python_client }
│   ├── commands/
│   │   ├── mod.rs          ← pub mod pipeline, ai, settings, memory
│   │   ├── pipeline.rs     ← STUB — M1
│   │   ├── ai.rs           ← STUB — M1
│   │   ├── settings.rs     ← STUB — M5
│   │   └── memory.rs       ← STUB — M4
│   ├── ai/
│   │   ├── mod.rs          ← pub mod antigravity, gemini, router
│   │   ├── antigravity.rs  ← STUB — M5
│   │   ├── gemini.rs       ← STUB — M1
│   │   └── router.rs       ← STUB — M5
│   ├── db/
│   │   ├── mod.rs          ← pub mod schema, queries; pub use queries::Database
│   │   ├── schema.rs       ← CREATE_TABLES const string (6 tabel)
│   │   └── queries.rs      ← Database struct, open(), get_memory_stats()
│   └── sidecar/
│       ├── mod.rs          ← pub mod client
│       └── client.rs       ← PythonSidecarClient { ping() }
│
├── src/
│   ├── App.css             ← Tailwind v4 + semua CSS tokens
│   ├── App.tsx             ← Entry React component
│   ├── main.tsx            ← Mount React ke DOM
│   ├── types/index.ts      ← Semua TS types (DatasetProfile, Step, dll)
│   ├── store/pipeline.ts   ← Zustand store (usePipelineStore)
│   └── components/
│       ├── CSVUploader.tsx     ← STUB — M1
│       ├── DatasetProfile.tsx  ← STUB — M1
│       ├── AlgorithmSelector.tsx ← STUB — M3
│       ├── PipelinePanel.tsx   ← STUB — M1
│       ├── StepCard.tsx        ← STUB — M1
│       ├── ChatPanel.tsx       ← STUB — M6
│       └── ResultView.tsx      ← STUB — M3
│
└── python-engine/
    ├── main.py             ← FastAPI app, port 8765, /health ✅
    ├── routers/
    │   ├── profiler.py     ← STUB POST /profile/dataset — M1
    │   └── executor.py     ← STUB POST /execute/step — M1
    ├── memory/
    │   └── retriever.py    ← STUB — M4
    └── utils/
        ├── validator.py    ← STUB AST validator — M1
        └── executor.py     ← STUB subprocess sandbox — M1
```

---

## Cargo.toml Dependencies Aktual

```toml
tauri = { version = "2", features = [] }
tauri-plugin-opener = "2"
serde = { version = "1", features = ["derive"] }
serde_json = "1"
tokio = { version = "1", features = ["full"] }
reqwest = { version = "0.12", features = ["json"] }
rusqlite = { version = "0.31", features = ["bundled"] }
anyhow = "1"
uuid = { version = "1", features = ["v4"] }
```

## package.json Dependencies Aktual

```json
"dependencies": {
  "react": "^19.1.0",
  "react-dom": "^19.1.0",
  "@tauri-apps/api": "^2",
  "@tauri-apps/plugin-opener": "^2",
  "zustand": "latest"
},
"devDependencies": {
  "tailwindcss": "latest",
  "@tailwindcss/vite": "latest",
  "@fontsource-variable/geist": "latest"
}
```

---

## Pattern yang Sudah Dibuktikan Bekerja

### Rust: Akses AppData path
```rust
use tauri::Manager;
let db_path = app.path()
    .app_data_dir()
    .expect("Failed to get app data dir")
    .join("app.db");
```

### Rust: Tauri command dengan state
```rust
#[tauri::command]
async fn cmd_example(
    state: tauri::State<'_, AppState>,
) -> Result<String, String> {
    state.python_client
        .ping()
        .await
        .map(|_| "ok".to_string())
        .map_err(|e| e.to_string())
}
```

### TypeScript: Invoke Tauri command
```typescript
import { invoke } from '@tauri-apps/api/core'
const result = await invoke<DatasetProfile>('cmd_upload_csv', { path })
```

### Python: FastAPI endpoint pattern
```python
from fastapi import APIRouter
router = APIRouter()

@router.post("/dataset")
async def profile_dataset(request: ProfileRequest):
    return { ... }
```
