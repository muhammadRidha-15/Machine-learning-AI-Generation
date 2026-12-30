# Architecture Refactoring & Deepening Opportunities Plan (Phase 2)

> **Architectural Audit Plan**
> Target: SkripsiML (MLFlow Studio)
> Goal: Deepen shallow modules into high-leverage, testable modules using `codebase-design` principles.

---

## Summary of Candidates

| Candidate | Domain / Subsystem | Shallow Modules | Proposed Deep Module | Priority |
|---|---|---|---|---|
| **Candidate 1** | Rust AI Subsystem | `ai/prompts.rs`, `ai/prompt_loader.rs`, `ai/skill.rs`, `ai/preprocessing.rs` | `AIPromptEngine` (`src-tauri/src/ai/prompt_engine.rs`) | ✅ **Selesai** |
| **Candidate 2** | Python Execution | `jupyter_kernel_adapter.py`, `utils/executor.py`, `routers/executor.py` | `ExecutionEngine` (`python-engine/core/engine.py`) | ✅ **Selesai** |
| **Candidate 3** | Frontend Store Orchestration | `src/stores/pipeline/stepSlice.ts` | `PipelineOrchestrator` (`src/services/pipelineOrchestrator.ts`) | ✅ **Selesai** |
| **Candidate 4** | React StepCard UI Component | `StepCard.tsx` | `useStepCardPresenter` (`src/features/pipeline/hooks/useStepCardPresenter.ts`) | ✅ **Selesai** |
| **Candidate 5** | Python ML Trainer Domain | Monolithic `core/trainer.py` (1076 baris) | 4 Domain Modules (`trainer_cv`, `trainer_tuning`, `trainer_export`, `trainer_diagnostics`) + facade tipis 241 baris | ✅ **Selesai** |
| **Candidate 6** | Rust SQLite Memory Layer | Monolithic `src-tauri/src/db/memory.rs` (1095 baris) | `src-tauri/src/db/memory/` (`episodic`, `procedural`, `failures`, `patches`, `chat`, `stats`, `mod.rs`) | ✅ **Selesai** |
| **Candidate 7** | Rust Security Credential Store | Plaintext `api_key TEXT` di SQLite | `src-tauri/src/security/encryption.rs` (AES-256-GCM + `enc:v1:<base64>` prefix) | ✅ **Selesai** |
| **Candidate 8** | Frontend Shared UI Primitives | Inline style helpers (`helpers.ts`) & god modal `LibraryManagerModal.tsx` | `src/shared/components/ui/` (`Button`, `Card`, `Badge`, `Input`, `Select`, `Modal`) & dekomposisi 3 sub-komponen | ✅ **Selesai** |

---

## Detailed Candidate Specs

### Candidate 1: Deepening Prompt & Skill Loading into `AIPromptEngine` (Rust) (✅ Selesai)
- **Shallow Interface Problem**: 4 single-function files requiring command handlers to manually read skills, load preprocessing guides, concatenate markdown separators, and render variables.
- **Deep Module Solution**: Created `src-tauri/src/ai/prompt_engine.rs` providing `render_prompt`, `render_step_prompt`, `read_skill`, `read_preprocessing_guide`. Hides template caching, guide fallbacks, skill injection, and formatting.
- **Deletion Test**: Deleted 4 shallow files (`prompt_loader.rs`, `skill.rs`, `preprocessing.rs`, `prompts.rs`).

### Candidate 2: Deepening Python Engine Execution Kernel & State Seam (Python) (✅ Selesai)
- **Shallow Interface Problem**: `routers/executor.py` and `routers/session.py` directly called `session_manager`, `validate_script`, `run_in_sandbox`, and `profile_from_csv`.
- **Deep Module Solution**: Created `python-engine/core/engine.py` providing `ExecutionEngine` facade (`create_session`, `execute_session_step`, `execute_sandbox_step`, `get_session_metadata`, `export_session_dataset`, `end_session`).
- **Deletion Test**: Reduced `routers/executor.py` from 46 lines to 20 lines. Added 8 unit tests in `tests/test_engine.py`.

### Candidate 3: Deepening Frontend Pipeline Store Slices into Service Hooks (React/TS) (✅ Selesai)
- **Shallow Interface Problem**: `stepSlice.ts` (319 lines) mixed raw state mutators with multi-step execution loops, optimistic UI status updates, cascade reruns, and custom step analysis.
- **Deep Module Solution**: Created `src/services/pipelineOrchestrator.ts` (`PipelineOrchestrator`) domain service module. Extracted all IPC calls, cascade reruns, and execution workflows.
- **Deletion Test**: Reduced `stepSlice.ts` from 319 lines to 60 lines.

### Candidate 4: Deepening `StepCard` Component into Presenter Hook (✅ Selesai)
- **Shallow Interface Problem**: `StepCard.tsx` (367 lines) handled 14 `useState` hooks, 3 Tauri event listeners, technique matching, and script exports inline.
- **Deep Module Solution**: Created `useStepCardPresenter(props)` hook (`src/features/pipeline/hooks/useStepCardPresenter.ts`) managing event listeners, state sync, IPC actions, technique selection, parameter updates, and script editing.
- **Deletion Test**: Reduced `StepCard.tsx` from 367 lines to 125 lines, turning it into a thin render layer.

### Candidate 5: Deepening Python ML Trainer Domain into Modular Specialists (✅ Selesai)
- **Monolithic God File Problem**: `python-engine/core/trainer.py` (1076 baris) menggabungkan validasi, multi-model CV, RandomizedSearchCV tuning, feature importance, quality warnings, dan standalone script export.
- **Deep Module Solution**: Dekomposisi domain ke 4 modul di `python-engine/core/`:
  - `trainer_cv.py`: Cross-validation & multi-model comparison.
  - `trainer_tuning.py`: Hyperparameter optimization dengan RandomizedSearchCV.
  - `trainer_export.py`: Introspeksi AST & standalone pipeline code generator.
  - `trainer_diagnostics.py`: Evaluasi metrik, quality warnings, dan feature importance inspection.
- **Facade & Deletion Test**: `core/trainer.py` dirampingkan dari 1076 baris menjadi 241 baris facade bersih yang me-reexport seluruh API publik tanpa breaking change. 127/127 pytest lulus.

### Candidate 6: Deepening Rust SQLite Memory Layer (✅ Selesai)
- **Monolithic God File Problem**: `src-tauri/src/db/memory.rs` (1095 baris) mengelola 6 domain query dan mapping data berbeda dalam satu file tunggal.
- **Deep Module Solution**: Dekomposisi ke sub-modul terenkapsulasi di `src-tauri/src/db/memory/`:
  - `episodic.rs`: Case memory & similarity lookup.
  - `procedural.rs`: Transformation rule memory.
  - `failures.rs`: Script failure tracking & repetition prevention.
  - `patches.rs`: Prompt patch persistence.
  - `chat.rs`: Contextual conversation history.
  - `stats.rs`: Aggregate memory statistics.
- **Deletion Test**: Menghapus `memory.rs` monolitik; seluruh modul diekspos melalui `mod.rs` kanonikal.

### Candidate 7: Deepening Rust Security Credential Store (✅ Selesai)
- **Security Vulnerability Problem**: API key disimpan dalam bentuk plaintext di kolom SQLite `api_key TEXT`.
- **Deep Module Solution**: Membangun modul `src-tauri/src/security/encryption.rs` berbasis cipher AES-256-GCM terisolasi dengan kunci turunan hardware lokal (`machine-uid`). Kredensial disimpan dengan format aman `enc:v1:<base64>`. Key lama termigrasi otomatis saat save.

### Candidate 8: Deepening Frontend UI Primitive & Modal Architecture (✅ Selesai)
- **Shallow Interface Problem**: Helper style inline `src/shared/styles/helpers.ts` menghasilkan style objects mentah; `LibraryManagerModal.tsx` (679 baris) membebani 5 domain logika UI.
- **Deep Module Solution**:
  - Membangun shared primitive components di `src/shared/components/ui/` (`Button`, `Card`, `Badge`, `Input`, `Select`, compound `Modal`).
  - Mengeliminasi 46 manipulasi DOM imperative (`e.currentTarget.style.*`) menjadi Tailwind hover deklaratif.
  - Merampingkan `LibraryManagerModal.tsx` menjadi 175 baris dengan ekstraksi 3 sub-komponen: `PackageListSection.tsx`, `PackageInstallSection.tsx`, dan `CustomStepLibrarySection.tsx`.
