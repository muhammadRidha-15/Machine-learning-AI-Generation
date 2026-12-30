# Master Roadmap — MLFlow Studio

> **Sistem Roadmap Berbasis Phase & Domain Engine**
> File ini adalah indeks utama roadmap project. Setiap fitur, perbaikan bug, atau enhancement diletakkan di Phase Domain yang sesuai, bukan dibuat sebagai milestone pecahan yang melompat-lompat.
> Last updated: 2026-12-11

---

## 1. Status Aktual Executive Summary

| Domain Phase | Nama Phase                         | Fokus Utama                                                                                                                                            | Status     | Sub-Dokumen Detail                           |
| ------------ | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- | -------------------------------------------- |
| **Phase 0**  | **Foundation & Environment**       | Setup Tauri v2, React, FastAPI sidecar, SQLite, & Zustand                                                                                              | ✅ Selesai  | [[Roadmap/Phase-0-Foundation]]               |
| **Phase 1**  | **Data Ingestion & Profiling**     | CSV Upload, multi-encoding parser, profiling metadata, target selection                                                                                | ✅ Selesai  | [[Roadmap/Phase-1-Ingestion-Profiling]]      |
| **Phase 2**  | **Preprocessing Engine**           | Automated preprocessing, step card UI, in-memory session, dynamic step mutation                                                                        | ✅ Selesai  | [[Roadmap/Phase-2-Preprocessing-Engine]]     |
| **Phase 3**  | **Architecture & Code Quality**    | Modular Rust backend, Markdown Prompts, & Deep Modules (WorkspaceSession, ExecutionEngine, AIPromptEngine, PipelineOrchestrator, useStepCardPresenter) | ✅ Selesai  | [[Roadmap/Phase-3-Architecture-Refactor]]    |
| **Phase 4**  | **Model Training & Evaluation**    | Algorithm selection (Auto/Manual), training execution, evaluation metrics & model QA                                                                   | ✅ Selesai  | [[Roadmap/Phase-4-Training-Evaluation]]      |
| **Phase 5**  | **AI Memory & Self-Learning**      | Episodic memory, procedural memory (custom steps), auto-post-mortem failure analysis, Mem0-like chat context, & human-in-the-loop prompt optimizer | ✅ Selesai  | [[Roadmap/Phase-5-Memory-SelfLearning]]      |
| **Phase 6**  | **Multi-Provider & AI Bridge**     | Dynamic Multi-Provider AI Gateway (9Router, Gemini, Claude, OpenAI), real-time chat pipeline controller | ✅ Selesai  | [[Roadmap/Phase-6-MultiProvider-ChatBridge]] |
| **Phase 7**  | **Polish, History & Distribution** | VSCode-Style ActivityBar & Primary Sidebar, MenuBar, UI/UX polish, session history, PyInstaller bundle & desktop installer | 🚧 In Progress | [[Roadmap/Phase-7-Polish-Distribution]] |
| **Phase 8**  | **Project File Format (.mlflow)**  | Custom file format (.mlflow), ZIP container, OS file association & portable workspace import/export                      | 📋 Planned | [[Roadmap/Phase-8-Project-File-Format]]      |

---

## 2. Rincian Peta Phase & Domain Engine

### 🔹 Phase 0 — Foundation & Environment (`✅ Selesai`)
- [x] Initial setup Tauri v2 + React TypeScript + Tailwind v4 + Geist Font
- [x] Python FastAPI sidecar startup di port `47821` (`python-engine/main.py`)
- [x] Database SQLite schema awal (`app.db`) & AppState setup
- [x] Zustand state setup (`usePipelineStore`)
- [x] **Phase 0 Enhancement — Environment & Library Package Manager** (`📋 Planned` — sub-dokumen: `[[Roadmap/Phase-0-Environment-Package-Manager]]`):
  - [x] Sidecar Endpoints (`GET /packages/list`, `POST /packages/install`, `POST /packages/uninstall`)
  - [x] Rust Commands (`cmd_list_packages`, `cmd_install_package`, `cmd_uninstall_package`)
  - [x] UI Navbar Dropdown & Full Library Manager Modal with required ML stack status

### 🔹 Phase 1 — Data Ingestion & Profiling (`✅ Selesai`)
- [x] Native Drag & Drop CSV Uploader + file validation (max 50MB)
- [x] Robust multi-encoding CSV parser (`read_csv_robust`)
- [x] Fast rule-based dataset profiler & metadata renderer
- [x] AI Objective Interpretation (`cmd_interpret_objective`)
- [x] Dynamic Target Column & Goal Mode selection (`specific`, `multi`, `whole_data`)
- [x] **Review privasi dan pemilihan kolom dataset** (Selesai di 8fd8722; [[Tickets/TICK-932-AI-Dataset-Access-Consent]]): pemeriksaan AI melihat nama kolom, pilihan pengguna menentukan dataset kerja dan data yang boleh dipakai oleh AI.
- [x] **Pinned Import & Load Data** (`load_data`): selalu langkah pertama dan tetap dapat diedit. Alur bawaan memakai satu CSV; lihat [[Roadmap/Phase-1-Ingestion-Profiling]].

### 🔹 Phase 2 — Preprocessing Engine (`✅ Selesai`)
- [x] Automated Preprocessing Planning (`cmd_plan_pipeline`)
- [x] Interactive Step Cards (Header, Technique Selector, Explanation, Code, Result Preview)
- [x] Stateful StepCard Jupyter kernel per session
- [x] Step Execution (`cmd_run_step`) & Step Decisions (`approve` / `skip`)
- [x] Dynamic Step Mutation (`cmd_insert_step`, `cmd_delete_step`, `cmd_generate_custom_step_script`)
- [x] **Stateful Jupyter StepCard Execution (TASK-154/TASK-164)** (`✅ Selesai 2026-10-29`): one `jupyter_client`/`ipykernel` kernel per session with AST validation, `df` + registered-artifact rollback, timeout/restart, idle cleanup, and replay. `/execute/step` remains the stateless subprocess sandbox; `.mlflow` stores replay intent only, never a live kernel/process state.
- [x] **Dynamic Step Catalog, 4 Jangkar & 3 Zona Fase** (`✅ Selesai 2026-12-11` di commit `d8bbe3c`; [[Tickets/TICK-953-Dynamic-Step-Catalog-Orchestration]], `DEC-051`, `ADHOC-027`): satu katalog step kanonik (`step_catalog` built-in + `custom_step_catalog` global + `session_step_catalog` per sesi tersimpan aditif di `.mlflow`), 4 jangkar (`load_data` → `split_data` → `training`/`model_comparison` → `evaluation`), 3 zona `phase` (`pre_split`/`post_split_feature`/`post_training`), orkestrasi *reuse-first*, promosi pasca-evaluasi (*quality gate* + finalisasi memori), arsip katalog di `Settings → Memory`, serta *frozen catalog* untuk benchmark `DEC-050`.
- [ ] **Grafik Diagnostik Inline Preprocessing & Galeri Tab Graphics** (`🚧 In Progress (Post-Phase 2)` — implementasi lokal `local/uncommitted`, menunggu verifikasi visual desktop; [[Tickets/TICK-954-Inline-Preprocessing-Diagnostic-Plots]], `DEC-051`, `ADHOC-028`): panduan maks. 1 plot `matplotlib`/`seaborn` read-only/train-only di dalam StepCard preprocessing relevan (`outlier_removal`, `class_balancing`, `scaling`, `dimensionality_reduction`, teks) + dukungan `richImages` & segmen `Teks` pada galeri `GraphicView`/`SidebarPlotPreview`.
- [ ] **Step `data_labeling` Lokal untuk Dataset Berlabel & Belum Berlabel** (`🚧 In Progress (Post-Phase 2)` — di-commit di `76d23a4`, menunggu uji desktop; [[Tickets/TICK-956-Data-Labeling-Step]], `ADHOC-030`): dukungan Objective Interview tanpa kolom target, step built-in `data_labeling` di zona `pre_split` (Rule/Threshold, Mapping, Keyword/Regex, Lexicon Sentimen Offline EN/ID via `vaderSentiment`), grafik distribusi kelas inline, dan `LabelEncoder` aman pada target string.
- [ ] **Anti-Leakage Preprocessing: Encoding Train-Only & Kontrak `data_labeling` Umum** (`🚧 In Progress (Post-Phase 2)` — implementasi lokal `local/uncommitted`, menunggu review/commit & verifikasi desktop; [[Tickets/TICK-964-Target-Encoding-Train-Only]], [[Tickets/TICK-965-Data-Labeling-NaN-Dan-Validasi-Parameter]], `ADHOC-036`, `ADHOC-037`): encoding target/frequency train-only, pelaporan NaN/kosong/tanpa kecocokan tanpa fallback implisit, validasi operator/threshold/fallback, label lemah + evaluasi sampel manusia, kontrak parameter `data_labeling`, serta invariant pengecualian fitur sumber label numerik/kategori dan `prediction_*`/`prediction_proba_*` (kolom teks sumber label tetap fitur; token `tfidf_*`/`count_*` tidak diblokir leakage).

### 🔹 Phase 3 — Architecture & Code Quality (`✅ Selesai`)
- [x] Restrukturisasi Rust Backend: `src-tauri/src/models/`, `src-tauri/src/commands/`, `src-tauri/src/db/`
- [x] Centralized Command Registry (`src-tauri/src/commands/registry.rs`)
- [x] Dynamic Markdown Prompt System (`ai-reference/prompts/**/*.md`)
- [x] Modular Skills System (`ai-reference/skills/**/*.md`)
- [x] Zero Rust compiler warning (`cargo check`) & Zero TS type error (`npx tsc --noEmit`)

### 🔹 Phase 4 — Model Training & Evaluation (`✅ Selesai`)
- [ ] Perubahan algoritma transaksional Objective Spec + StepCard (`In Progress`, Post-Phase 4, TASK-262 / ADHOC-015; prioritas sekarang): implementasi lokal siap merge; uji desktop/provider nyata belum dilakukan.
- [x] Plan Mode Algorithm Selection (Auto vs Manual mode selection UI & backend validator)
- [x] Algorithm Warning Modal saat ada ketidakcocokan algoritma vs dataset
- [x] Training Execution Engine di Python sidecar (Scikit-Learn / Naive Bayes / Random Forest / ML models)
- [x] Evaluation Metrics & Visualizations (Confusion matrix, ROC-AUC, classification report, loss curve)
- [x] Model QA Advisor & Interactive Model Tuning via Chat

### 5️⃣ Phase 5 — AI Memory & Self-Learning (`✅ Selesai`)
- [x] Episodic Memory: Simpan histori eksperimen & performa dataset terdahulu
- [x] Procedural Memory: Simpan script & panduan preprocessing yang terbukti sukses (custom steps)
- [x] Failure Memory & Auto-Post-Mortem: Diagnosis otomatis eror execution Python sidecar
- [x] Self-Learning Prompt Loop: AI merekomendasikan usulan patch pada file Markdown `ai-reference/prompts/` (membutuhkan approval user)
- [x] Chat Context Memory: Mem0-like long-term fact extraction & relevance decay
- [ ] **Experience Transfer lintas sesi** — memory menyimpan template per jenis step; setiap step mencari template yang kompatibel dan dirender deterministik tanpa LLM, sedangkan step tanpa template layak dibuat AI hanya untuk step itu. Diuji dengan dua arm `ai_only` vs `memory_fallback` pada rotasi leave-one-dataset-out. Tujuan: kualitas non-inferior sambil menghemat total token AI. `🚧 In Progress (Post-Phase 5)`; desain di [[Memory/03-Memory-System]] §Experience Memory dan DEC-048. Pemeriksaan parameter AI (ADHOC-022) dibagi ke TICK-934, TICK-937, TICK-939 (selesai di commit `e2c80f7`), dan TICK-940; [[TICK-943-AI-Step-Parameter-Review]] merangkum urutannya. Sisa fitur app: TICK-952 selesai di commit `9b6e8f9` → TICK-951/TICK-962 selesai di commit `0ebbb68` → TICK-941; harness 940/942/947 masih LOCKED. Clustering di luar cakupan pengukuran.
- [x] **Ringkasan dataset runtime per step** — prompt step berikutnya dan prompt regenerate menerima ringkasan `df` aktual (shape, kolom, dtype, missing, `head(5)`) sebagai delta, disimpan di `pipeline_steps.runtime_summary` maksimal 64 KB, dengan aturan sampling dataset besar dan batas token. `✅ Selesai 2026-12-05`; fingerprint cache ditunda karena belum ada cache generasi. Detail [[Tickets/TICK-950-Runtime-Dataset-Summary]] dan ADHOC-024.

### 6️⃣ Phase 6 — Multi-Provider & AI Bridge (`✅ Selesai`)
- [x] Dynamic Multi-Provider AI Gateway (9Router, Gemini, Claude, OpenAI) (`TICK-701`)
- [x] Modular Settings UI: Provider tab selector, API key input, dynamic/static model selector, & status test
- [x] Real-time Chat Controller: Chat AI dapat mengontrol dan mengubah pipeline secara langsung (`TICK-602`, `TICK-604`)
- [x] Chat Context Memory: Mem0-like retrieval, async extraction, & relevance decay (`TICK-603`)
- [x] Token Tracking: End-to-end token tracking per AI call (`TICK-605`)
- [ ] **Objective Interview Prompt Cache, On-Point Multi-Turn & Target Baru Berlabel** (`📋 Planned`; prioritas High; [[Tickets/TICK-963-Interview-Prompt-Cache-On-Point-New-Target]], `ADHOC-035`): cache template `.md` + native multi-turn messages, rewrite prompt interview untuk jawaban on-point dan discovery tujuan klasifikasi, validasi `target_label_transform` untuk target kolom baru dengan reuse `data_labeling` TICK-956, serta starter prompt/sambutan klasifikasi-only.

### 7️⃣ Phase 7 — Polish, History & Distribution (`🚧 In Progress`)
- [x] Visual polish sesuai `DESIGN.md` (Sage Green `#3D7A5F`, Geist Variable, Tailwind v4)
- [x] Menu Bar File, Edit, View & Settings Modal UI
- [x] UI Primitive Components Library (`src/shared/components/ui/`) & Compound Modal Standardization (`TICK-914`)
- [x] Migrasi 30 Hardcoded Hex Colors ke CSS Token & Dark Mode Contrast (`TICK-915` / `TASK-029`)
- [x] Refactor 46 Imperative JS Hover ke Tailwind CSS Deklaratif (`TICK-916` / `TASK-030`)
- [x] Standardisasi Warm Olive Palette & Eliminasi Cool Gray / Generic Slate (`TICK-917` / `TASK-031` & `TASK-033`)
- [x] Standardisasi Spacing, Typography & Border Radius Scale (`TICK-918` / `TASK-034`)
- [x] Dekomposisi God Component `LibraryManagerModal.tsx` (< 180 baris) & Sub-komponen Modular (`TICK-919` / `TASK-038`)
- [x] Modal & Dialog Accessibility (a11y), Keyboard Navigation & ARIA Roles (`TICK-920` / `TASK-042`)
- [x] Settings Modal Overhaul & Multi-Tab Save Coordination (TASK-059 s/d TASK-075)
- [x] Standardisasi Kontrak `SettingsPanelHandle`, Two-Phase Multi-Tab Save & `DiscardChangesModal`
- [x] Grid Selector AI Provider & Custom Endpoint URL (`base_url`) Persistence di SQLite (TASK-086 / TASK-089)
- [x] Restrukturisasi Layout Workspace & Code Editor ke `src/features/workspace/` dan `src/features/editor/` (TASK-084 & TASK-085)
- [x] Lock Dark Variant Tailwind v4 ke `.dark` Class Selector & Semantic Tokens Refactor (TASK-089 & TASK-090)
- [x] Integrasi Testing Suite Frontend Vitest + RTL (22 suites, 186 passed) & Pytest Concurrency (127 passed)
- [ ] Diagnostik lokal, notifikasi melayang dan tab Sistem (`Planned`; prioritas/waktu belum ditentukan) - [[Tickets/TICK-931-Master-Diagnostik-dan-Notifikasi]]
- [ ] Session History Browser: Buka & rerun session ML dari SQLite database
- [ ] One-file PyInstaller sidecar binary integration (`bundle.externalBin`)
- [ ] Single-click Desktop Installer (NSIS / WiX Installer via Tauri)

### 8️⃣ Phase 8 — Project File Format (.mlflow) (`📋 Planned`)
- [ ] Spesifikasi format container `.mlflow` / `.mlproj` (ZIP Archive)
- [ ] Rust Export Engine (`cmd_export_project_file`): Serialize dataset, scripts, metrics, & session metadata
- [ ] Rust Import Engine (`cmd_import_project_file`): Extract & restore AppState + SQLite session
- [ ] Tauri File Association & OS Registration: Double-click file `.mlflow` langsung membuka proyek
- [ ] Menu Bar File `Simpan Proyek (.mlflow)...` & `Buka Proyek (.mlflow)...`

---

## 3. Aturan Manajemen Roadmap & Fitur Baru

1. **Prinsip Domain First:** Setiap fitur baru harus dimasukkan ke dalam Phase Domain yang relevan (Phase 0 - Phase 7), bukan membuat penomoran milestone baru yang terpisah (seperti M2.5/M2.11).
2. **Status Eksekusi vs Lokasi Domain:** Jika fitur baru relevan dengan domain yang sudah berlalu (misal fitur parser CSV baru untuk Phase 1 saat ini sedang berada di Phase 4), masukkan fitur tersebut ke daftar **Phase 1** dengan label **`📋 Planned (Post-Phase 1)`** atau **`🚧 In Progress`**.
3. **Penyelarasan Tracking:**
   - Rancangan & arsitektur fitur → `09-Roadmap.md` & `Roadmap/Phase-*.md`
   - Active bugs & ad-hoc execution item → `11-Bug-Feature-Tracker.md`
   - Riwayat penyelesaian harian → `10-Progress-Log.md`
