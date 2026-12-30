# File_Structure.md — Code Structure Rules for MLFlow Studio

> Read this file before creating, editing, or moving any file in this project.
> These rules apply to every layer: Rust, TypeScript, and Python.
> When in doubt, the rule here wins over any default assumption.

---

## 0. Non-Negotiable Principles

- **One file = one responsibility.** A file may not mix concerns (e.g. UI + API call + state in one file).
- **Entry points are thin.** Any `main.*`, `App.*`, or `lib.*` file must contain only bootstrap/registration code. Zero business logic.
- **No file dumping.** No hard line limit, but when a file grows beyond its single responsibility, split it — not because of line count, but because it's doing two things.
- **New feature = new folder.** Do not append new feature code to an existing feature's files.
- **Depth over breadth.** Prefer a deeper, named folder over a flat pile of files in one directory.

---

## 1. Split Triggers (Replaces Line Limits)

Split a file when ANY of these is true — not because of line count:

| Trigger | Action |
|---|---|
| File does two distinct user-facing jobs | Split by job into two files |
| A function/component is used from 2+ places | Move to `shared/` |
| A file imports from 3+ different domains | It's a god-file — decompose |
| A page component renders 3+ non-trivial sections | Extract each section to its own component |
| A store slice holds state for 2+ unrelated features | Split into two store slices |
| A Python service handles 2+ distinct ML steps | Split by step |
| A Rust command file has 3+ unrelated commands | Group into a sub-module |

Entry points (`main.rs`, `lib.rs`, `main.py`, `App.tsx`) **must stay thin**: bootstrap/register only, no logic, no state.
`mod.rs` files: re-exports only, one line per exported item.

---

## 2. Folder Structure

### TICK-967 (2026-12-28, local/uncommitted)

Quality gate macro F1 vs `DummyClassifier(strategy="most_frequent")` (fit `y_train`, nilai `y_test`):

- `src-tauri/src/workspace/quality_gate.rs`: baseline dummy dari artifact evaluasi (`baseline_score`/`dummy_f1_macro`, `baseline_metric` wajib cocok, fail-closed tanpa fallback CSV/`class_counts`), deteksi prediksi konstan (`constant_prediction`, `unique_predictions`, confusion matrix satu kolom), `passes()` strict `>`.
- `src-tauri/src/workspace/evaluation_service.rs` + `src-tauri/src/db/memory/evaluations.rs`: finalisasi memakai gate artifact, `EvaluationRecord.constant_prediction` memaksa status DB `low_quality`; fingerprint menyertakan flag konstan.
- `src-tauri/src/commands/pipeline/execution.rs`: parser `Baseline F1-Macro`/`Dummy F1-Macro`/`Unique Predictions`, legacy `Baseline Score` tidak menimpa baseline eksplisit, `evaluation_output_payload` menyimpan artifact baseline aditif top-level.
- `src-tauri/src/workspace/step_catalog_service.rs`: promosi katalog memakai baseline artifact + menolak prediksi konstan.
- `python-engine/core/trainer_diagnostics.py`: helper `compute_dummy_majority_baseline` (fit `y_train`, skor macro F1 `y_test`).
- `ai-reference/preprocessing/evaluation-guide.md`: kontrak `Unique Predictions` + `Baseline F1-Macro` dan instruksi dummy fit train/nilai test.
- `python-engine/tests/test_quality_gate_baseline.py` (baru): tes spy fit `y_train`, multiclass, fixture stress kedua threshold, kontrak guide.

### TICK-965 (2026-12-28, local/uncommitted)

Kontrak `data_labeling` umum: NaN sumber, validasi parameter, label lemah teks, dan pengecualian fitur sumber label/`prediction_*`:

- `python-engine/core/data_labeling.py` (baru): helper kernel `apply_threshold_labeling`, `apply_mapping_labeling`, `apply_keyword_labeling`, `apply_lexicon_labeling`, `apply_existing_labels`, `evaluate_weak_labels`, `leakage_candidates`, `enforce_feature_exclusions`, registry `_EXCLUDED_FEATURES`; laporan JSON marker `__MLFLOW_DATA_LABELING_REPORT__` dan evaluasi label lemah `__MLFLOW_WEAK_LABEL_EVAL__`.
- `python-engine/core/jupyter_kernel_adapter.py`: inject helper sebagai `__mlflow_*` saat start kernel dan prelude penegakan `enforce_feature_exclusions` sebelum step fitur/pelatihan/evaluasi.
- `python-engine/utils/step_guards.py` + `python-engine/utils/parameter_literals.py`: guard operator asing/threshold non-numerik/fallback kosong pada helper `data_labeling`, ekstraksi literal kontrak parameter untuk review.
- `src-tauri/src/models/{step_parameters.rs,pipeline.rs}`, `src-tauri/src/commands/pipeline/execution/parameter_review.rs`, `src-tauri/src/commands/pipeline/objective.rs`, `src-tauri/src/commands/pipeline/planning_prompts.rs` (+ literal di `execution.rs`/`planning.rs`): kontrak parameter `data_labeling` (fields/options/validasi) dan field aditif `LabelTransform` (`source_kind`, `fallback_label`, `weak_label`).
- `ai-reference/preprocessing/data-labeling-guide.md`, `ai-reference/prompts/pipeline/run-step.system.md`, `ai-reference/preprocessing/evaluation-guide.md`: aturan NaN sumber/fallback eksplisit, label lemah + evaluasi manusia, invariant pengecualian fitur, token `tfidf_*`/`count_*` tidak diblokir leakage.
- `python-engine/tests/test_data_labeling.py` + `python-engine/tests/test_validate_route.py` + `python-engine/tests/fixtures/social_media_impact_on_life.csv`: 12 tes direct + 6 tes kernel E2E (sentimen biner, 3 kelas, tabular tanpa teks, sudah berlabel, invariant fitur, `>=`/`>` 27), guard/parameter-literals.

### TICK-964 (2026-12-28, local/uncommitted)

Encoding kategorikal train-only (target & frequency encoding anti-leakage):

- `python-engine/utils/step_guards.py`: guard `_encoding_reasons` untuk step `encoding`/`categorical_encoding` (tolak agregasi `groupby` target dan frequency `value_counts` tanpa gerbang train; terima `split_set == 'train'`, `X_train`, `is_train`).
- `python-engine/tests/test_step_guards.py`: matriks tolak/lolos target & frequency encoding, alias/route `/validate`, dan non-encoding tidak berubah.
- `python-engine/tests/test_encoding_train_only_e2e.py` (baru): cek teks panduan, `/validate`, dan kernel Jupyter nyata dengan invarian fitur train/test saat label test diubah.
- `src-tauri/src/commands/pipeline/execution/generation_tests.rs`: tes `run_step_core` mengirim `step_type: "encoding"` ke `/validate` dan `/session/{id}/execute`.
- `ai-reference/prompts/pipeline/run-step.system.md`, `ai-reference/preprocessing/categorical-encoding-guide.md`, `ai-reference/preprocessing/safe-execution-guide.md`: aturan frequency encoding train-only (default) dan target encoding train/OOF-only.

### TICK-951, TICK-962, follow-up TICK-961 & TICK-954 (2026-12-24, commit `0ebbb68`)
- `src-tauri/src/commands/pipeline/chat_code_apply.rs`: command `cmd_apply_chat_code_to_step` — validasi AST via `POST /validate`, simpan `user_edit` tanpa auto-run.
- `src-tauri/src/commands/chat/send.rs` + `context.rs`: `cmd_send_chat` menerima `target_step_id`, `resolve_related_step_id` memvalidasi step sasaran eligible; konteks chat menyuntik `last_error` step.
- `src-tauri/src/commands/pipeline/{planning.rs,planning_prompts.rs,execution.rs,step_mutation.rs}`: `sanitize_step_columns_against_profile`, `is_repairable_prepare_error`/`prepare_failure_result`, izin hapus step `pending`/`failed`.
- `src-tauri/src/ai/engine/parser.rs`: `sanitize_ai_candidates` membuang kandidat parameter AI kosong/null.
- `src-tauri/src/models/{chat.rs,project.rs,step_parameters.rs}`, `src-tauri/src/db/pipeline_steps.rs`, `src-tauri/src/workspace/{project_archive.rs,step_catalog_service/tests.rs}`, `src-tauri/src/commands/{registry.rs,pipeline/export.rs,pipeline/mod.rs}`: kontrak chat/step, validasi parameter, persistensi arsip, registrasi command.
- `src/features/chat/components/{ChatPanel.tsx,ChatPanel.test.tsx,chat/ChatMessageItem.tsx,chat/ChatMessageItem.test.tsx}` + `src/shared/components/chat/CopyableMarkdown.test.tsx`: pemilih step sasaran dan tombol **Terapkan ke StepCard** pada blok Python.
- `src/features/pipeline/components/step-manipulation/{DeleteStepButton.tsx,DeleteStepButton.test.tsx}` + `src/stores/pipeline/sessionSlice.test.tsx`: aturan hapus step `failed`/`pending` non-anchor.
- `src/features/objective/components/ObjectiveInterview.tsx`: follow-up posisi tombol Stop interview (main implementation `473c38b`).
- `src/shared/utils/executionOutput.ts` + `src/features/workspace/components/{GraphicView.tsx,GraphicView.test.tsx}` + `src/features/training/components/SidebarPlotPreview.tsx` + `src/features/pipeline/components/step-card/executionOutput.ts`: `collectStepPlotItems` bersama untuk StepCard dan galeri plot.
- `ai-reference/prompts/{chat/send-chat.system.md,pipeline/plan-pipeline-methods.system.md,pipeline/plan-pipeline-steps.system.md,pipeline/run-step.system.md}` + `ai-reference/preprocessing/{class-balancing,dimensionality-reduction,outlier-handling,scaling-normalization}-guide.md`: aturan prompt planner, chat, dan plot diagnostik read-only/train-only.
- `src-tauri/src/commands/pipeline/execution/generation_tests.rs`: penyesuaian tes generasi kode.

### TICK-952 (2026-12-19, commit `9b6e8f9`)

Bounded retry validasi AST pada generasi kode AI (maks. 5×):

- `src-tauri/src/commands/pipeline/execution/ast_retry.rs`: `MAX_AST_RETRIES`, `build_ast_retry_prompt` (allowlist dinamis dari sidecar), `validate_generated_script_outcome`, `validate_generated_script`.
- `src-tauri/src/sidecar/client.rs`: `ScriptValidation` (`Valid`/`Rejected`/`Transport`) + `validate_script_outcome` (membedakan penolakan AST dari kegagalan transport).
- `python-engine/models/validate_schemas.py` & `python-engine/routers/validate.py`: `ValidateResponse.allowed_imports` dari `ALLOWED_IMPORTS`, `ValidationReason.line` aditif.
- `src-tauri/src/db/schema.rs`, `db/connection.rs`, `db/pipeline_steps.rs`, `db/pipeline_steps/provenance.rs`, `db/memory/evaluations.rs`, `workspace/evaluation_service.rs`: kolom aditif `ast_retry_count`, migrasi idempoten, agregasi sesi/evaluasi, dan retry provenance.

### TICK-956 (2026-12-11, commit `76d23a4`)

Step `data_labeling` lokal (`pre_split`), penerusan `target_label_transform` ke planning/execution/regenerate, dan dekomposisi modul planner/ordering:

- `src-tauri/src/commands/pipeline/planning_prompts.rs`: `PlanningPromptContext`, `build_label_transform_instruction`, `build_step_a_prompts`, `build_step_b_prompts` (dipakai bersama oleh `planning.rs`, `execution.rs`, dan `step_mutation.rs`).
- `src-tauri/src/workspace/step_catalog_ordering.rs`: `enforce_pipeline_structure` dan penegakan urutan `text_cleaning` → `data_labeling` sebelum `split_data` (re-export via `step_catalog.rs`).
- `ai-reference/preprocessing/data-labeling-guide.md`: panduan 4 pola lokal (threshold, mapping, keyword/regex, lexicon `vaderSentiment` EN + polaritas/negasi ID), aturan anti-leakage, dan plot bar distribusi kelas.
- `python-engine/tests/test_data_labeling.py`: uji eksekusi nyata Jupyter kernel `ExecutionEngine` untuk `binary_threshold` (drop sumber numerik), `keyword_rules`, dan `lexicon_sentiment` (`vaderSentiment` + negasi Indonesia).

### TICK-955 (2026-12-11, commit `ef494cb`)

Katalog library Python terkurasi (core/stdlib/default/optional) dan injeksi `{{available_libraries}}` ke prompt step:

- `python-engine/utils/library_catalog.py` & `python-engine/tests/test_library_catalog.py`: sumber tunggal daftar library terkurasi (`import_name`, `pip_name`, `tier`, `steps`, `offline`) untuk `validator.py` (`ALLOWED_IMPORTS`), `routers/packages.py`, dan `requirements.txt`.
- `src-tauri/src/commands/pipeline/execution/available_libraries.rs`: resolver & formatter `{{available_libraries}}` dari paket terpasang ∩ katalog dengan cache per sesi di `WorkspaceSession` (dibersihkan saat install/uninstall; gagal sidecar tidak di-cache).

### TICK-945, TICK-954, TICK-946 (2026-12-11, commits `7e5241f`, `d6b952c`, `b961e44`)

Langkah teks first-class, cabang TF-IDF trainer/ekspor, dan grafik diagnostik inline preprocessing + galeri lintas step:

- `ai-reference/preprocessing/text-cleaning-guide.md` & `ai-reference/preprocessing/text-vectorization-guide.md`: panduan resmi `text_cleaning` (`pre_split`) dan `text_vectorization` (`post_split_feature`, fit train-only, stopword Indonesia lokal, `max_features` maks 5000, plot diagnostik opsional).
- `ai-reference/preprocessing/data-labeling-guide.md`: panduan resmi `data_labeling` (`pre_split`, setelah `text_cleaning` sebelum `split_data`) dengan 4 pola lokal (threshold/binning, value mapping, keyword/regex, lexicon sentimen EN `vaderSentiment`/ID polaritas+negasi), aturan anti-leakage kolom sumber numerik, dan plot distribusi kelas.
- `src/shared/utils/executionOutput.ts`: helper murni `getExecutionPreview`, `getRichImageSources`, `getRichTextOutputs` yang dipakai lintas fitur (`pipeline`, `training`, `workspace`); `src/features/pipeline/components/step-card/executionOutput.ts` menjadi re-export tipis.
- `src/features/workspace/components/GraphicView.test.tsx`: regresi galeri grafik lintas step (`richImages` preprocessing, plot evaluasi single & multi-plot, segmen `Teks` kondisional & fallback profil legacy, serta lightbox `Modal`).

### TICK-953 (2026-12-11, commit `d8bbe3c`)

Katalog step terpusat (`step_catalog`), 4 jangkar wajib, 3 zona fase (`pre_split`/`post_split_feature`/`post_training`), persistensi `.mlflow` aditif, promosi otomatis saat finalisasi memori, arsip di `Settings → Memory`, dan *frozen benchmark mode*:

- `src-tauri/src/workspace/step_catalog.rs`: registry built-in kanonik (`BUILTIN_STEPS`), peta alias kompatibilitas mundur (`canonicalize_step_type`, `step_type_lookup_keys`), validasi slug, `StepPhase`, `CatalogMode`, formatter `{{step_catalog_index}}`, dan `enforce_pipeline_structure`.
- `src-tauri/src/workspace/step_catalog_service.rs` & `step_catalog_service/tests.rs`: business logic listing, gerbang kualitas metrik-cocok (*majority-class baseline* + AST `/validate`), promosi fail-closed pasca-finalisasi (`promote_eligible_session_candidates`), pengarsipan, dan suite tes regresi.
- `src-tauri/src/db/step_catalog.rs`: query SQLite untuk `custom_step_catalog` global & `session_step_catalog` per sesi, snapshot ekspor/impor `.mlflow`, promosi atomik, dan arsip (query `pipeline_steps` / `StepExecutionSummary` berada di `db/pipeline_steps.rs`).
- `src-tauri/src/commands/pipeline/step_catalog.rs`: thin Tauri command wrappers (`cmd_list_step_catalog`, `cmd_promote_session_catalog_step`, `cmd_archive_step_catalog_entry`).
- `src/features/pipeline/components/step-manipulation/CustomStepModal.test.tsx`: regresi pemuatan katalog dinamis via `cmd_list_step_catalog` & fallback mode custom.
- `src/features/settings/components/memory/StepCatalogSection.tsx` & `StepCatalogSection.test.tsx`: daftar katalog step (`Kustom Aktif`, `Kandidat Sesi`, `Bawaan`) & aksi `Arsipkan` di `Settings → Memory`.

### TICK-949 (2026-12-05)

Registry jenis tugas: satu deskriptor per jenis per lapisan, kini hanya klasifikasi. Menambah jenis tugas baru berarti menambah satu entri `TASK_KINDS`/`TASK_TYPES` beserta asetnya.

- `src-tauri/src/workspace/task_registry.rs`: `TaskKind`, `TASK_KINDS`, `lookup`, `for_problem_type`, `default_candidates`, `find_plot_step`, katalog plot dan kandidat algoritma, plus tes.
- `python-engine/core/task_types.py`: `TaskType`, `TASK_TYPES`, `lookup`, `ensure_classification`, `default_candidates`.
- `src/shared/types/taskTypes.ts`: `TaskTypeDescriptor`, `TASK_TYPES`, `lookupTaskType`, `taskTypeFor`.
- `python-engine/tests/test_task_types.py`, `src/shared/types/taskTypes.test.ts`: kontrak registry.
- Dihapus: `ai-reference/algorithms/regression/`, `clustering/`, `anomaly-detection/`.

Konsumen yang kini membaca deskriptor: `algorithm_registry.py`, `trainer*.py`, `trainer_export.py`, `visualizer.py`, `planning.rs`, `algorithm_service.rs`, `execution.rs`, `prompt_engine.rs`, `algorithm_change.rs`, `useAlgorithmDraft.ts`, `getAlgorithmOptions.ts`, `TrainingStrategy.tsx`, `ModelEvaluationDashboard.tsx`, `ModelInfoSummary.tsx`, `ObjectiveInterview.tsx`, `PipelineHeaderActions.tsx`, `algorithmSlice.ts`.

### BUG-052 (commit `57a76fb`)

- `src-tauri/src/commands/pipeline/execution/rerun.rs`: verifikasi riwayat, pemulihan input sebelum step, dan pergantian kernel setelah rerun sukses.

### TICK-938 (perubahan lokal)

- `src-tauri/src/ai/memory/template_retrieval.rs`: kontrak pencarian template untuk eksekusi per step.
- `src-tauri/src/db/memory/templates/tests/retrieval.rs`: tes query kompatibilitas, ranking, dan isolasi DB.

### TICK-935 (perubahan lokal)

- `src-tauri/src/db/memory/templates.rs`: penyimpanan template versioned, aktivasi transaksional, fingerprint, dan tes.

### TICK-934 (perubahan lokal)

- `src-tauri/src/models/step_parameters.rs`: kebijakan per jenis step, validasi kandidat, dan tipe asal parameter.
- `src/features/pipeline/components/step-card/StepParameterPanel.tsx` dihapus; `StepScriptSection.tsx` tetap menyediakan editor skrip.

### Review privasi dataset (TICK-932)

| Lokasi | Tanggung jawab |
| --- | --- |
| `src/features/dataset-access/DatasetReviewModal.tsx`, `datasetReview.ts` | Tinjauan per kolom sebelum aktivasi workspace dan IPC impor. |
| `src/features/dataset-access/DatasetAccessConsentModal.tsx` | Izin arsip lama yang belum menyimpan mode akses; satu-satunya jalur pemulihan proyek lama. |
| `src-tauri/src/commands/pipeline/dataset_review.rs`, `upload.rs` | Pemeriksaan nama kolom pada provider yang disetujui dan aktivasi dataset kerja lokal. |
| `src-tauri/src/ai/dataset_access.rs` | Kebijakan konteks AI dan mode kompatibilitas arsip. |
| `python-engine/core/dataset_review.py`, `routers/profiler.py` | Header dengan fingerprint file dan proyeksi CSV kerja berdasarkan posisi kolom. |
| `ai-reference/prompts/pipeline/review-dataset-columns.system.md` | Instruksi klasifikasi privasi berbasis nama kolom. |
| `src/features/dataset-access/datasetReview.test.tsx`, `python-engine/tests/test_dataset_review.py` | Regresi alur persetujuan, isolasi nilai, dan perubahan file sumber. |

### Perubahan lokal TASK-267 (2026-11-15; belum di-merge)

- `src/features/objective/components/spec-card/ObjectiveSpecHeader.test.tsx`: 10 regresi tampilan strategi single/multi, jumlah kandidat dan baseline opsional. Tetap lokal di fitur Objective; tidak ada primitive shared baru.

### Perubahan lokal TASK-265 (2026-11-14; belum di-merge)

Worktree task-265-fix-tombol-rancang-pipeline-ai-disabled-saat-dra-2 berbasis 57dcb9b. File tambahan ini belum menyatakan ketersediaan pada main.

| Lokasi | Tanggung jawab |
| --- | --- |
| src/features/objective/algorithmStrategy.ts | Validasi strategi draft untuk hook dan store Objective; tetap lokal pada domain Objective. |
| src/features/objective/components/ObjectiveSpecCard.planning.test.tsx | Regresi klik Rancang sampai payload IPC, sinkronisasi state, retry, busy dan Ubah/Cancel. |
| src-tauri/src/commands/pipeline/plan_preview.rs | Boundary cmd_preview_pipeline dengan penguncian operasi workspace. |
| src-tauri/src/workspace/pipeline_preview.rs | Validasi snapshot, persiapan planner pada session terpisah dan publikasi spec atomik setelah sukses. |
| src-tauri/src/workspace/pipeline_preview_tests.rs | Regresi validasi, rollback, fingerprint, retry dan larangan bypass pipeline aktif. |

### Perubahan lokal TASK-263 (2026-11-12; belum di-merge)

Worktree `task-263-investigate-kegagalan-ai-interviewer-setelah-1-2` berbasis `3ad04d3`. Tambahan lokal backend untuk regresi transport provider:

- `src-tauri/src/ai/providers/router9_client/tests.rs`: tujuh regresi melalui client/router asli untuk deadline, body terpotong, fallback, keamanan pesan dan klasifikasi HTTP/JSON.
- `src-tauri/src/ai/providers/router9_client/tests/gateway.rs`: fixture HTTP deterministik dengan credential sintetis dan deadline tes satu detik; tidak dipakai runtime dan tidak menambah dependency.

### Perubahan lokal TASK-262 (2026-11-12; belum di-merge)

Daftar ini berlaku pada worktree `task-262-implement-perubahan-algoritma-transaksional-pada-2` berbasis `c41f14f`; tidak menyatakan file sudah tersedia pada main.

| Lokasi | Tanggung jawab baru |
| --- | --- |
| `src/features/objective/hooks/useAlgorithmDraft.ts` | Draft lokal, Cancel, preflight, modal dan penolakan balasan usang. |
| `src/features/objective/algorithmChange.service.ts`, `getAlgorithmOptions.ts` | Bridge transaksi dan opsi algoritma yang sebelumnya inline. |
| `src/features/objective/components/spec-card/AlgorithmChangeModal.tsx`, `TrainingStrategy.tsx` | Dialog berbasis shared Modal dan kontrol strategi/kandidat. |
| `src/stores/pipeline/algorithmChangeSlice.ts` | Sinkronisasi state frontend setelah commit backend. |
| `src-tauri/src/commands/pipeline/algorithm_change.rs`, `plan_confirmation.rs` | Command perubahan algoritma dan konfirmasi rencana awal. |
| `src-tauri/src/models/algorithm_change.rs` | DTO konteks fingerprint dan hasil transaksi. |
| `src-tauri/src/workspace/algorithm_change.rs`, `src-tauri/src/db/algorithm_change.rs` | Persiapan kernel/rencana, commit atomik, history latch dan invalidasi artifact impor. |
| `ObjectiveSpecCard.test.tsx`, `algorithmChangeSlice.test.ts`, `workspaceTransactions.test.ts` | Regresi UI draft, balasan usang dan persistensi preview/restore. Path mengikuti folder komponen/store di atas. |

### 2a. React / TypeScript (`src/`)

```
src/
├── features/               ← one folder per user-facing page/workflow
│   ├── upload/             ← CSV upload workflow
│   │   ├── components/
│   │   │   └── CSVUploader.tsx      ← upload CSV utama dan buka proyek
│   │   └── index.ts
│   ├── objective/          ← AI objective interview & spec card
│   │   ├── components/
│   │   │   ├── ObjectiveInterview.tsx
│   │   │   ├── ObjectiveSpecCard.tsx
│   │   │   └── spec-card/           ← Modularized SpecCard components
│   │   │       ├── ObjectiveSpecHeader.tsx
│   │   │       ├── AlgorithmSelectionGrid.tsx
│   │   │       ├── PipelinePlanPreview.tsx
│   │   │       ├── formatters.ts
│   │   │       └── index.ts
│   │   ├── interview.service.ts
│   │   ├── interview.types.ts
│   │   └── index.ts
│   ├── pipeline/           ← step-by-step ML pipeline workflow
│   │   ├── components/
│   │   │   ├── PipelinePanel.tsx
│   │   │   ├── PipelineHeaderActions.tsx
│   │   │   ├── PipelineStepList.tsx
│   │   │   ├── PipelineToolbar.tsx
│   │   │   ├── full-edit/           ← Full code editor view
│   │   │   ├── step-card/           ← StepCard modularized components
│   │   │   │   └── params/          ← Dedicated parameter input components
│   │   │   └── step-manipulation/   ← Insert/delete/custom step buttons & modals
│   │   ├── hooks/
│   │   │   ├── useStepCardPresenter.ts
│   │   │   ├── useStepExecution.ts
│   │   │   ├── useStepScriptEdit.ts
│   │   │   └── useStepExport.ts
│   │   ├── pipeline.service.ts      ← PipelineOrchestrator execution kernel
│   │   └── index.ts
│   ├── chat/               ← AI chat sidebar
│   │   ├── components/
│   │   │   ├── ChatPanel.tsx
│   │   │   └── chat/
│   │   └── index.ts
│   ├── ai-memory/          ← AI memory, self-learning & prompt patch review
│   │   ├── AiMemoryDropdown.tsx
│   │   ├── AiMemoryModal.tsx
│   │   ├── PromptPatchReviewModal.tsx
│   │   └── index.ts
│   ├── library-manager/    ← Python package & step library manager
│   │   ├── components/         ← Modularized library manager sections
│   │   │   ├── PackageListSection.tsx
│   │   │   ├── PackageInstallSection.tsx
│   │   │   ├── CustomStepLibrarySection.tsx
│   │   │   └── index.ts
│   │   ├── LibraryDropdown.tsx
│   │   ├── LibraryManagerModal.tsx
│   │   ├── library-manager.types.ts
│   │   ├── usePackageManager.ts
│   │   └── index.ts
│   ├── training/           ← Phase 4: Model training & evaluation
│   │   ├── components/
│   │   │   ├── ResultView.tsx
│   │   │   ├── MetricCard.tsx
│   │   │   ├── ModelEvaluationDashboard.tsx
│   │   │   ├── ConfusionMatrixHeatmap.tsx
│   │   │   ├── PlotVisualizer.tsx
│   │   │   └── SidebarPlotPreview.tsx
│   │   └── index.ts
│   ├── settings/           ← Multi-provider AI settings (9Router, Gemini, Claude, OpenAI)
│   │   ├── components/
│   │   │   ├── SettingsModal.tsx         ← Modal shell, navigasi tab & orkestrasi save
│   │   │   ├── SettingsFooter.tsx        ← Action bar bawah (Batal, Simpan, status dirty)
│   │   │   ├── DiscardChangesModal.tsx   ← Dialog konfirmasi perubahan belum tersimpan
│   │   │   ├── provider/                ← Domain komponen provider AI
│   │   │   │   ├── ProviderTabPanel.tsx  ← Orchestrator panel provider
│   │   │   │   ├── ProviderPicker.tsx    ← Grid selector kartu AI provider
│   │   │   │   ├── ProviderConfigForm.tsx ← Form API key, model & endpoint custom
│   │   │   │   └── index.ts             ← Barrel re-export provider components
│   │   │   ├── memory/                  ← Domain komponen memory settings
│   │   │   │   ├── MemorySettingsSection.tsx ← Panel konfigurasi memori AI
│   │   │   │   └── index.ts             ← Barrel re-export memory components
│   │   │   └── library/                 ← Domain komponen library settings
│   │   │       ├── LibrarySettingsSection.tsx ← Panel pengaturan library & dependensi Python
│   │   │       ├── LibraryPlaceholder.tsx ← Placeholder panel library (legacy)
│   │   │       └── index.ts             ← Barrel re-export library components
│   │   ├── hooks/
│   │   │   └── useProviderSettings.ts    ← State management & IPC provider
│   │   ├── services/
│   │   │   └── providerApi.ts            ← Bridge invoke() IPC backend provider
│   │   ├── providers.config.ts           ← Metadata statis & default provider
│   │   ├── settings.types.ts             ← Kontrak SettingsPanelHandle & Provider types
│   │   └── index.ts                      ← Public barrel export
│   ├── workspace/          ← Primary workspace layout, sidebar panels & navigation
│   │   ├── components/
│   │   │   ├── ActivityBar.tsx      ← primary vertical navigation bar
│   │   │   ├── SidebarHeader.tsx    ← sidebar header container
│   │   │   ├── FilesView.tsx        ← files / dataset explorer tab
│   │   │   ├── DataPreviewView.tsx  ← tabular data preview tab
│   │   │   ├── DatasetProfile.tsx   ← column metadata & statistics profile
│   │   │   ├── GraphicView.tsx      ← generated plots preview tab
│   │   │   ├── PipelineOutline.tsx  ← pipeline steps outline tab
│   │   │   ├── MenuBar.tsx          ← application top menu bar
│   │   │   └── index.ts
│   │   └── index.ts
│   └── editor/             ← CodeMirror Python editor & styling
│       ├── components/
│       │   ├── PythonEditor.tsx
│       │   └── PythonEditor.css
│       └── index.ts
├── shared/                 ← code used by 2+ features
│   ├── components/         ← atomic design primitives and non-domain UI utilities
│   │   ├── ui/             ← atomic design primitives (Button, Card, Badge, Input, Select, Modal, index)
│   │   ├── CodeBlock.tsx   ← syntax-highlighted code block display
│   │   ├── TokenBadge.tsx  ← header token consumption badge
│   │   └── ExpandTableModal.tsx ← full-screen data table modal
│   ├── hooks/              ← cross-feature hooks (useAIStatus, useResizablePanel, useTokenUsage, useFocusTrap, useMediaQuery)
│   ├── constants/
│   ├── styles/
│   └── utils/
│       └── tauri.ts        ← ALL invoke() calls go through here
├── stores/                 ← global & feature store slices
│   ├── pipeline.ts         ← re-export barrel for pipeline store
│   └── pipeline/           ← modular store slices, termasuk `projectPersistence.types.ts` + `projectPersistenceSlice.ts` untuk revision/dirty, snapshot export, trust path, dan kontrak replay descriptor
├── types/
│   └── index.ts            ← global type contracts crossing boundaries
├── App.tsx                 ← layout shell only
└── main.tsx                ← React root mount only
```

**Rules:**
- A feature folder is created the moment a new user-visible workflow begins. Never shared with another feature.
- Each feature folder owns: page component, sub-components, store slice, service, types.
- `src/features/workspace/` owns application chrome, navigation, sidebar panels (`ActivityBar`, `SidebarHeader`, `FilesView`, `DataPreviewView`, `DatasetProfile`, `GraphicView`, `PipelineOutline`, `MenuBar`).
- `src/features/editor/` owns the standalone CodeMirror Python editor (`PythonEditor.tsx`, `PythonEditor.css`).
- `shared/` only for code used by **two or more** features.
- `src/shared/components/` strictly only hosts `ui/` (atomic primitives) and general non-domain utilities (`CodeBlock`, `TokenBadge`, `ExpandTableModal`). Domain layout, views, and editors are forbidden here.
- `stores/` only for cross-feature global state. Feature-local state in `features/<name>/<name>.store.ts`.
- `types/index.ts` only for types crossing feature AND store boundaries.
- No component may call `invoke()` directly — always through `shared/utils/tauri.ts`.

### 2b. Python / FastAPI (`python-engine/`)

```
python-engine/
├── routers/                ← HTTP route declarations only (calls core/services, no logic)
│   ├── profiler.py         ← /profile (profiling, column-advisor, preview)
│   ├── executor.py         ← /execute (sandbox step execution)
│   ├── session.py          ← /session (create, execute, export)
│   ├── trainer.py          ← /trainer (train_endpoint, model training)
│   ├── visualizer.py       ← /plots (confusion matrix, ROC, PR, feature importance, residuals)
│   └── packages.py         ← /packages (list, install, uninstall)
├── core/                   ← ML engine, persistent kernel & business logic
│   ├── profiling.py        ← Single source of truth DataFrame profiling & column advisor
│   ├── engine.py           ← ExecutionEngine facade (validation + session execution + sandbox)
│   ├── stateful_execution.py ← Internal Jupyter session contract used by SessionManager and tests
│   ├── jupyter_kernel_adapter.py ← Per-session ipykernel lifecycle, protocol transport & df rollback
│   ├── execution_policy.py ← Server-owned timeout, grace period & kernel-capacity policy
│   ├── jupyter_observability.py ← Secret-safe Jupyter lifecycle event logging
│   ├── session_manager.py  ← Multi-session Jupyter lifecycle, locking & idle cleanup
│   ├── trainer.py          ← Facade re-exporting trainer domain modules
│   ├── trainer_cv.py       ← Multi-model cross-validation comparison
│   ├── trainer_diagnostics.py ← Performance metrics & quality warnings (imbalance, collinearity)
│   ├── trainer_export.py   ← Standalone training script generation (UTF-8, normalized paths)
│   ├── trainer_utils.py    ← Categorical-safe null-fill helper shared by trainer paths
│   ├── visualizer.py       ← Plot & evaluation metrics visualization engine
│   ├── algorithm_registry.py ← ML algorithm registry, model construction & import metadata
│   └── config.py           ← FastAPI settings, DB path, constants
├── models/                 ← Pydantic request/response schemas only (no business/DB logic)
│   ├── __init__.py         ← Barrel export for all schemas (__all__ contract)
│   ├── profiling_schemas.py← ProfileRequest, ColumnAdvisorRequest, FilePreviewRequest
│   ├── session_schemas.py  ← CreateSessionRequest, ExecuteStepRequest
│   ├── executor_schemas.py ← ExecuteRequest
│   ├── packages_schemas.py ← PackageItem, PackageListResponse, PackageActionRequest, PackageActionResponse
│   ├── training_schemas.py ← TrainRequest
│   └── visualizer_schemas.py ← ConfusionMatrixRequest, RocCurveRequest, PrecisionRecallRequest, FeatureImportanceRequest, ResidualsRequest, EvaluatePlotsRequest
├── memory/                 ← AI agent memory system (see Section 5)
│   ├── __init__.py
│   ├── store.py            ← read/write SQLite memory tables
│   ├── retriever.py        ← similarity search, top-k retrieval
│   ├── learner.py          ← self-learning: extract lessons from case outcomes
│   └── cases/              ← raw case JSON snapshots (gitignored)
├── utils/
│   ├── validator.py        ← AST validation (impor terlarang, call berbahaya, baris pelanggaran)
│   └── executor.py         ← subprocess sandbox runner (run_in_sandbox)
├── tests/                  ← Pytest test suite
│   ├── test_concurrency_offloading.py ← Async/blocking offloading tests
│   ├── test_main_observability.py ← Structured exception logging & correlation middleware tests
│   ├── jupyter_execution_benchmark.py ← Repeatable, non-gating Jupyter startup and small-step baseline harness
│   ├── test_script_validator.py ← Aturan validator skrip: pola sah (getattr, savefig) vs impor/call terlarang
│   └── ...                 ← Unit & regression suites
├── observability.py        ← Structured stderr logging, exception hooks & correlation context
└── main.py                 ← FastAPI() + include_router() + /health + port management & aliases
```

**Rules:**
- Router file only calls core/service functions and handles HTTP request/response. Zero inline `BaseModel` declarations allowed in routers.
- All request/response schemas MUST be defined in `python-engine/models/` and re-exported via `models/__init__.py`. Routers import schemas from `models`.
- Service/core file never imports from another service directly — shared sub-routines go to `core/` or `utils/`.
- `models/` = Pydantic request/response schemas only. No DB queries, no heavy execution.
- `memory/` = memory system (see Section 5). Imported only by services/routers requiring persistent memory.
- `main.py` contains only `FastAPI()` bootstrap, router registration, backward-compat route aliases, health check (`/health`), and port freeing logic.

### 2c. Rust / Tauri (`src-tauri/src/`)

```
src-tauri/src/
├── commands/               ← Tauri invoke handlers (thin wrappers, calls services)
│   ├── mod.rs
│   ├── diagnostics.rs     ← Log directory command (TASK-231 worktree, unmerged)
│   ├── pipeline/           ← Pipeline workflow commands
│   ├── chat/               ← AI chat commands
│   ├── memory.rs           ← AI memory commands
│   ├── model.rs            ← Model training commands
│   ├── packages.rs         ← Package management commands
│   ├── registry.rs         ← generate_handler! macro mapping
│   ├── settings.rs         ← Multi-provider settings commands
│   └── token.rs            ← Token tracking commands
├── ai/                     ← AI provider & engine domain
│   ├── mod.rs              ← Re-exports only
│   ├── providers/          ← AI HTTP clients & router (router.rs, router9_client.rs, openai.rs)
│   ├── memory/             ← AI memory & self-learning (chat_memory.rs, memory_retriever.rs, self_learning.rs)
│   └── engine/             ← Prompt rendering & JSON/code parsing (parser.rs, prompt_engine.rs)
├── db/                     ← SQLite layer
│   ├── connection.rs       ← DB connection & migrations (base_url, schema versions)
│   ├── schema.rs           ← CREATE_TABLES & baseline seeds
│   ├── ai_config.rs        ← Multi-provider config queries
│   ├── chat.rs             ← Chat history persistence
│   ├── memory/             ← Modular memory tables (episodic, procedural, failures, patches, stats, chat)
│   ├── pipeline_steps.rs   ← Step execution persistence
│   └── sessions.rs         ← Session queries
├── diagnostics/            ← Diagnostic contract, writer and UI event dispatch (TASK-231 worktree, unmerged)
│   ├── ui_event.rs         ← Bounded best-effort UI event dispatch
    runtime.rs - Diagnostic bootstrap, panic hook, and failure records (TASK-233 worktree, unmerged)
├── security/               ← Cryptographic operations
│   ├── mod.rs
│   └── encryption.rs       ← AES-GCM machine-isolated encryption for API keys
├── models/                 ← Shared domain models (chat, dataset, memory, packages, pipeline, token)
├── sidecar/                ← sidecar process management
│   ├── client.rs           ← HTTP client & correlation header defaults
│   └── process.rs          ← Child stdio capture, normalization & termination monitoring
├── state.rs                ← AppState container & safe accessor helpers
├── lib.rs                  ← Tauri bootstrap & command registration via registry::generate_handler!
└── main.rs                 ← calls lib.rs only
```

**Rules:**
- `main.rs` calls `lib.rs` only. Never registers commands directly.
- `lib.rs` registers Tauri commands via `commands::registry::generate_handler!()` and plugins. Zero logic.
- Command handler may not do business logic — call a service or DB query function instead.
- `mod.rs` files: re-exports only, one line per item.

---

## 3. Naming Conventions

### TypeScript

| Thing | Convention | Example |
|---|---|---|
| Page component | `PascalCase` + `Page` suffix | `TrainingPage.tsx` |
| Non-page component | `PascalCase` | `AlgorithmSelector.tsx` |
| Hook | `camelCase` + `use` prefix | `useTrainingStatus.ts` |
| Store | `camelCase` + `.store.ts` | `training.store.ts` |
| Service | `camelCase` + `.service.ts` | `training.service.ts` |
| Types file | `camelCase` + `.types.ts` | `training.types.ts` |
| Feature folder | `kebab-case` | `algorithm-selector/` |
| Public export barrel | `index.ts` | `features/training/index.ts` |

### Python

| Thing | Convention | Example |
|---|---|---|
| Router file | `snake_case` noun | `trainer.py`, `profiler.py` |
| Core / Service file | `snake_case` noun or + `_service` | `trainer.py`, `profiling.py`, `training_service.py` |
| Schema file | `snake_case` + `_schemas.py` | `training_schemas.py`, `profiling_schemas.py` |
| Schema class | `PascalCase` + request/response/item | `TrainRequest`, `PackageListResponse`, `PackageItem` |
| Memory schema | `PascalCase` + `Entry`/`Case` | `MemoryEntry`, `CaseResult` |
| Utility function | `snake_case` verb | `sanitize_script()`, `run_in_sandbox()` |

### Rust

| Thing | Convention | Example |
|---|---|---|
| Command function | `snake_case` verb phrase | `run_training_script` |
| Service module | `snake_case` noun | `training_service.rs` |
| Struct | `PascalCase` | `SidecarConfig` |
| Error enum | `PascalCase` + `Error` | `SidecarError` |
| Module folder | `snake_case` | `commands/` |

---

## 4. When to Create a New File

Create a **new file** when any of the following is true:

1. Code serves a different user action or workflow than what exists.
2. A function or component is used (or will be used) from more than one place.
3. Code touches a different layer (UI vs API call vs state vs memory).
4. A new ML algorithm, preprocessing step, or evaluation metric is being added.
5. A new page or user-facing route is added.

Do **not** create a new file when:

- The addition is a minor variant of an existing component (add a prop instead).
- The function is a private helper used only once in the same file.
- Creating the file would leave the original under 20 meaningful lines (merge instead).

---

## 5. AI Agent Memory System

> Memory is how the AI agent learns across sessions and improves over time.
> All memory lives in `python-engine/memory/`. The Rust layer queries it via the Python sidecar.

### Memory Architecture

```
Memory
├── Short-term (per session)  → in-memory dict, cleared on session end
├── Long-term (persistent)    → SQLite tables (ai_memory DB)
│   ├── cases                 ← full case snapshots (input + steps + outcome)
│   ├── lessons               ← distilled learnings from cases
│   └── skill_ratings         ← which technique works for which dataset type
└── Case snapshots (raw)      → python-engine/memory/cases/*.json (gitignored)
```

### SQLite Memory Tables (in `ai_memory` or same `app.db`)

```sql
-- cases: one row per completed pipeline session
cases (
  id TEXT PRIMARY KEY,          -- session_id
  dataset_fingerprint TEXT,     -- shape + column types hash
  objective TEXT,               -- user's stated goal
  steps_json TEXT,              -- array of {step_type, technique, code, outcome}
  final_outcome TEXT,           -- 'success' | 'failed' | 'partial'
  created_at TEXT
)

-- lessons: distilled facts extracted from cases
lessons (
  id TEXT PRIMARY KEY,
  source_case_id TEXT,
  lesson_type TEXT,             -- 'technique_works' | 'technique_fails' | 'pattern'
  context TEXT,                 -- when this lesson applies (dataset type, step_type)
  lesson TEXT,                  -- the actual lesson text
  confidence REAL,              -- 0.0 - 1.0, increases with corroboration
  created_at TEXT,
  last_confirmed_at TEXT
)

-- skill_ratings: aggregated technique effectiveness per context
skill_ratings (
  step_type TEXT,
  technique TEXT,
  dataset_type TEXT,            -- 'classification' | 'regression' | 'clustering'
  success_count INTEGER,
  fail_count INTEGER,
  avg_metric REAL               -- e.g. avg accuracy when applicable
)
```

### Memory Files

| File | Responsibility |
|---|---|
| `memory/store.py` | Read/write all 3 tables above. No retrieval logic. |
| `memory/retriever.py` | Given current context, return top-k relevant lessons + similar past cases |
| `memory/learner.py` | After session ends: extract lessons from outcome, update skill_ratings |
| `memory/cases/*.json` | Raw full case dump (for debugging/audit). Gitignored. Auto-pruned > 100 files. |

### How AI Agent Uses Memory

**Before generating a step:**
1. Rust calls `cmd_run_step`
2. Python sidecar's executor calls `retriever.get_context(session_id, step_type, dataset_fingerprint)`
3. Retriever returns: similar past cases (top 3) + relevant lessons
4. This context is injected into the AI system prompt (alongside skill from `ai-reference/`)

**After step completes (approve/fail):**
1. Rust calls `cmd_approve_step` or records failure
2. Python `learner.record_outcome(session_id, step_type, technique, outcome, metric)`
3. Learner updates `skill_ratings` and queues lesson extraction

**After full session ends:**
1. Rust calls `cmd_save_session_to_memory`
2. Python `learner.finalize_case(session_id)` → writes to `cases` table + extracts `lessons`
3. Raw JSON snapshot saved to `memory/cases/<session_id>.json`

### Memory Injection into AI Prompt

```
[System prompt structure]
1. Role + task description
2. Skill file content (ai-reference/<step_type>.md)
3. Memory context (from retriever):
   - "Past cases similar to this dataset:"
     - case_id, objective, technique used, outcome
   - "Lessons learned:"
     - list of relevant lesson strings with confidence
4. Current pipeline context (step index, previous step results)
5. User's objective
```

### Self-Learning Loop

```
New session
    ↓
AI generates step using memory context
    ↓
User approves / rejects / sees metric
    ↓
learner.record_outcome() — incremental update
    ↓
Session ends → learner.finalize_case()
    ↓
Lessons extracted → confidence updated
    ↓
Next session gets better context
```

**What the AI learns:**
- Which technique (e.g. `StandardScaler` vs `MinMaxScaler`) works for which dataset type
- Which combinations of steps lead to high metric outcomes
- Common failure patterns (e.g. "missing value imputation after scaling causes leakage")
- Dataset shape heuristics (e.g. "high cardinality categoricals → target encoding outperforms one-hot")

---

## 6. Import and Export Rules

- **TypeScript:** Every feature folder must have an `index.ts` re-exporting its public API. External code imports from `features/<name>` not from deep paths inside it.
- **TypeScript:** No default exports in service, store, or type files. Named exports only.
- **Python:** Never use `import *`. Always name what you import.
- **Rust:** Never `pub use` from `lib.rs` unless the symbol is a public Tauri command.

---

## 7. State Management Rules (Zustand)

- One Zustand store slice per feature. Lives at `features/<name>/<name>.store.ts`.
- Stores hold **UI state and derived data** only. Raw API responses transformed before entering store.
- Cross-feature shared state (active dataset, current session) lives in `stores/`.
- A store slice must not import from another store slice directly. Use selectors or middleware.
- Actions and state defined together in the same store file.

---

## 8. API Communication Rules

- All calls to FastAPI (`localhost:47821`) go through a service file. No component or store calls `fetch`/`axios` directly.
- All calls to Tauri commands go through `shared/utils/tauri.ts`. No component calls `invoke()` directly.
- API response types defined in `shared/types/api.types.ts`. Components never type raw API responses.
- Error handling for API calls belongs in the service file.

---

## 9. Python Script Generation Rules

> Applies to AI-generated ML scripts.

- Every generated Python script is a **draft artifact**, not a source file. Stored in DB, not disk.
- Scripts identified by: step type, session ID, iteration counter.
- Script not written to disk until it passes AST validation AND user approves.
- When a script is regenerated after failure, previous version is archived, not overwritten.

---

## 10. Adding a New Feature (Checklist)

When a new feature or module is being built, create in this order:

**Frontend (TypeScript):**
1. `features/<name>/<name>.types.ts` — data contracts first
2. `features/<name>/<name>.service.ts` — API/invoke communication
3. `features/<name>/<name>.store.ts` — state slice
4. `features/<name>/components/` — UI sub-components
5. `features/<name>/<name>Page.tsx` — page composing the above
6. `features/<name>/index.ts` — barrel export

**Backend (Python):**
7. `python-engine/models/<name>_schemas.py` — Pydantic request/response schemas
8. Register schemas in `python-engine/models/__init__.py` barrel export
9. `python-engine/core/<name>.py` (or `services/`) — domain/business logic
10. `python-engine/routers/<name>.py` — HTTP routes (calls core/service only; imports schemas from `models`)
11. Register router in `python-engine/main.py`

**Rust (Tauri):**
12. `src-tauri/src/commands/<name>.rs` — command handlers
13. Register commands in `src-tauri/src/commands/registry.rs` (di-generate oleh macro `generate_handler!` dan dipanggil di `src-tauri/src/lib.rs`)

Do not skip steps or combine them into fewer files to "save time."

---

## 11. What This Project Is

**MLFlow Studio** is a no-code ML desktop app for a university thesis (skripsi).
- Users upload a CSV, the AI generates Python ML scripts step by step, users approve or skip each step.
- Stack: Tauri v2 + Rust (desktop shell) | React + TypeScript + Tailwind v4 (UI) | FastAPI on port 47821 (ML sidecar) | SQLite | Zustand | 9Router AI integration.
- The AI in this project is a feature, not the foundation. Code structure must remain readable by humans without AI assistance.
- Memory system makes the AI progressively smarter per dataset type and ML objective over time.

## 12. Architecture Design Records

- `C:\projectCoding\Machine-learning-AI-Generation\docs\superpowers\specs\2026-10-26-jupyter-stepcard-execution-architecture.md` — keputusan dan kontrak implementable TASK-154 untuk migrasi eksekusi StepCard stateful ke Jupyter; merujuk persistensi manifest replay Phase 8 tanpa menyimpan kernel hidup.
- `C:\projectCoding\Machine-learning-AI-Generation\docs\superpowers\specs\2026-10-28-jupyter-execution-performance-baseline.md` — metode repeatable dan hasil baseline non-gating untuk cold startup kernel serta eksekusi StepCard kecil TASK-162.

