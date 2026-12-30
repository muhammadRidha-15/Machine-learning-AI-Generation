# Phase 3 — Architecture & Code Quality

> **Domain:** Restrukturisasi backend Rust, pemisahan concern modular, Dynamic Markdown Prompt System, & Deep Domain Modules.
> **Status:** ✅ Selesai

---

## 1. Overview
Restrukturisasi arsitektur backend Rust agar modular, maintainable, memindahkan seluruh prompt AI dari hardcoded Rust string ke file Markdown, serta pendalaman arsitektur (Architecture Refactor Candidates 1–4 Phase 1 & Candidates 1–2 Phase 2) untuk testability dan locality.

---

## 2. Fitur & Komponen Selesai

### Backend Rust & State Refactor
- **Models Module (`src-tauri/src/models/`)**: Memisahkan struct `DatasetProfile`, `SessionInfo`, `PlannedStep`, `StepResult`, `ObjectiveResult`, `ChatResult`.
- **Commands Module (`src-tauri/src/commands/`)**: Pecah command per domain (`pipeline/`, `chat/`, `settings.rs`).
- **Central Command Registry (`src-tauri/src/commands/registry.rs`)**: `lib.rs` menjadi thin entry point.
- **DB Queries Module (`src-tauri/src/db/`)**: Queries dipecah per domain (`connection.rs`, `sessions.rs`, `pipeline_steps.rs`, `ai_config.rs`, `memory.rs`).
- **WorkspaceSession Kernel**: `src-tauri/src/workspace/session.rs` mengisolasi 5 Mutex session state belakang 1 domain module dengan composite operations (`store_upload`, `update_after_step`, `get_or_create_session`).
- **AI Response Parser**: `src-tauri/src/ai/parser.rs` mengonsolidasi parsing markdown code block, JSON extraction (`extract_json`), dan `parse_code_response`. Menghapus folder `src-tauri/src/utils/`.
- **AI Prompt Engine (Phase 2 Candidate 1)**: `src-tauri/src/ai/prompt_engine.rs` mengonsolidasi prompt loading, frontmatter stripping, variable interpolation (`render_prompt`), skill resolution (`read_skill`), guide lookup (`read_preprocessing_guide`), dan `render_step_prompt`. Menghapus shallow files (`prompt_loader.rs`, `skill.rs`, `preprocessing.rs`, `prompts.rs`).

### Python Sidecar Engine Refactor
- **Core Profiling Module**: `python-engine/core/profiling.py` menjadi single source of truth untuk profiling DataFrame. Router profiler, executor stateless, trainer, dan sesi Jupyter berbagi fungsi profiling tanpa duplikasi.
- **ExecutionEngine Module (Phase 2 Candidate 2)**: `python-engine/core/engine.py` mengonsolidasi AST safety validation (`validate_script`), stateful session execution (`execute_session_step`), dan stateless sandbox execution (`execute_sandbox_step`). Endpoint `routers/executor.py` berkurang dari 46 ke 20 baris.

### Frontend IPC Seam & UI Orchestration Refactor
- **BackendBridge IPC Seam**: `src/shared/utils/tauri.ts` memverifikasi `BackendBridge` dan `tauriInvoke`. Seluruh store slices dan UI components menggunakan `tauriInvoke`, mengeliminasi import langsung `@tauri-apps/api/core` dari UI components.
- **PipelineOrchestrator Service (Phase 2 Candidate 3)**: `src/services/pipelineOrchestrator.ts` mengisolasi seluruh alur eksekusi pipeline, IPC calls, cascade reruns, dan custom step analysis dari Zustand state mutators. Mengurangi `stepSlice.ts` dari 319 baris ke 60 baris.
- **StepCard Presenter Hook (Phase 2 Candidate 4)**: `src/features/pipeline/hooks/useStepCardPresenter.ts` mengonsolidasi 14 useState hooks, event listeners, kalkulasi teknik, update parameter, IPC download, dan state script editing. Mengurangi `StepCard.tsx` dari 367 baris ke 125 baris menjadi thin rendering layer.

### Dynamic Markdown Prompt System
- Prompt Engine (`src-tauri/src/ai/prompt_engine.rs`).
- Folder prompt Markdown (`ai-reference/prompts/pipeline/`, `algorithm/`, `chat/`).
- Modular Skills Reference (`ai-reference/skills/`).

---

## 3. Test Suites
- **Rust Unit Tests**: 27 unit tests pass clean (`workspace/session.rs`, `ai/parser.rs`, `ai/prompt_engine.rs`).
- **Python Pytest Suite**: 32 pytest tests pass clean (`test_profiling.py`, `test_engine.py`).
