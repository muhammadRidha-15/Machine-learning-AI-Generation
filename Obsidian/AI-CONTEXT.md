# AI-CONTEXT — Entry Point Setiap Sesi

> Baca file ini PERTAMA sebelum apapun. Diupdate tiap akhir sesi. Aturan coding, skill mapping, dan golden rules → lihat `AGENTS.md`.
> 
> **Last updated:** 2026-12-28 — [[Tickets/TICK-967-Quality-Gate-Baseline-Dummy]] implementasi lokal selesai (`local/uncommitted`, bersama TICK-964/965/966): baseline `DummyClassifier(strategy="most_frequent")` fit `y_train`/nilai `y_test` lewat artifact evaluasi (`Baseline F1-Macro`, `Unique Predictions`, `baseline_score`/`dummy_f1_macro`), gate `f1_macro` strict `>` tanpa fallback CSV/accuracy/`f1_weighted`, prediksi konstan dipaksa `low_quality` (termasuk batas DB `constant_prediction`), helper Python `compute_dummy_majority_baseline`; verifikasi `pytest python-engine/tests -q` 289 lulus, `cargo test --lib` 464 lulus, `graphify update .` (4810 node, 12265 edge, 287 komunitas); belum di-commit, verifikasi desktop menunggu konfirmasi pengguna. Sebelumnya 2026-12-28 — [[Tickets/TICK-966-Kontrak-Metrik-Evaluasi-Seragam]] implementasi lokal selesai (`local/uncommitted`): kontrak metrik evaluasi seragam dengan `f1_macro` utama (guide/prompt/parser/finalisasi/quality gate), metrik per kelas + PR-AUC + confusion matrix, helper `trainer_diagnostics.py`/`trainer_cv.py` selaras, warning imbalance mayoritas `>=0.9`; verifikasi `pytest python-engine/tests -q` 284 lulus, `cargo test --lib` 454 lulus, `graphify update .` (4790 node); belum di-commit, verifikasi desktop menunggu konfirmasi pengguna. Sebelumnya 2026-12-28 — [[Tickets/TICK-965-Data-Labeling-NaN-Dan-Validasi-Parameter]] implementasi lokal selesai (`local/uncommitted`, bersama TICK-964): `python-engine/core/data_labeling.py` (helper kernel `__mlflow_apply_*_labeling`, laporan JSON, evaluasi label lemah accuracy/macro F1/per-kelas/confusion matrix, `leakage_candidates` + `enforce_feature_exclusions` yang membuang sumber numerik/kategori & `prediction_*`/`prediction_proba_*` tanpa memblokir `tfidf_*`/`count_*`); baris sumber NaN/kosong/tanpa kecocokan dilaporkan dan dibuang, fallback hanya eksplisit; `jupyter_kernel_adapter.py` meng-inject helper dan menjalankan prelude pengecualian fitur sebelum step fitur/pelatihan/evaluasi; `step_guards.py`/`parameter_literals.py` memvalidasi operator/threshold/fallback dan mengekstrak kontrak parameter; Rust `step_parameters.rs`/`parameter_review.rs`/`models/pipeline.rs`/`objective.rs`/`planning_prompts.rs` menambah kontrak parameter `data_labeling` + field `LabelTransform`; guide `data-labeling-guide.md` v2, `run-step.system.md`, `evaluation-guide.md` diperbarui; tes direct + kernel E2E (fixture 4500 baris: `>=27` 228/4226/46, `>27` 181/4273/46; sentimen biner, 3 kelas, tabular tanpa teks, sudah berlabel). Verifikasi: `python -m pytest python-engine/tests -q` 281 lulus (26 warning non-fatal), `cargo test --lib` 450 lulus, `npx tsc --noEmit` bersih, `graphify update .` (4783 node, 12189 edge, 283 komunitas). Belum di-commit; verifikasi desktop menunggu konfirmasi pengguna. Sebelumnya 2026-12-28 — [[Tickets/TICK-964-Target-Encoding-Train-Only]] implementasi lokal selesai (`local/uncommitted`, 7 file): guard `encoding`/`categorical_encoding` di `python-engine/utils/step_guards.py` menolak target encoding `groupby` dan frequency encoding `value_counts` tanpa gerbang train; panduan/prompt `run-step.system.md`, `categorical-encoding-guide.md`, `safe-execution-guide.md` memakai frequency encoding train-only sebagai default dan target encoding train/OOF-only; tes guard + `/validate` + kernel Jupyter nyata (`test_encoding_train_only_e2e.py`) membuktikan fitur train/test identik saat label test diubah; tes Rust `run_step_core` membuktikan `step_type: "encoding"` terkirim ke `/validate` dan `/session/{id}/execute`. Verifikasi: `python -m pytest tests -q` 264 lulus, `cargo test --lib --quiet` 447 lulus, `npx tsc --noEmit` bersih, `npm test -- --run` 59 file / 481 tes lulus, `graphify update .`. Belum di-commit; panggilan literal `cmd_run_step` butuh runtime desktop. TICK-966..975 tetap Planned. Sebelumnya 2026-12-27 — [[Tickets/TICK-963-Interview-Prompt-Cache-On-Point-New-Target]] (`ADHOC-035`) selesai di commit `179bf3c` (`feat(interview): cache prompts, native multi-turn, validate new targets`, 11 file): cache template prompt di `prompt_engine.rs` + invalidasi di `cmd_review_prompt_patch`, native multi-turn `ProviderMessage`/`route_messages()` + `complete_messages()` di router/provider, `interview_chat_core()` tanpa `history_json` dengan validasi target baru, prompt `interview.system.md` v7 (on-point, discovery 3–5 kandidat, target baru first-class) & `interview.user.md` v3, `validate_objective_target()` di `objective.rs`/`interview.rs` (reuse `LabelTransform`/`data_labeling`), serta starter prompt klasifikasi-only + sambutan target baru di `ObjectiveInterview.tsx`. Verifikasi: `cargo test --manifest-path src-tauri/Cargo.toml --lib` 446 lulus, `npx tsc --noEmit` bersih, `npm test -- --run` 59 file / 481 tes lulus, `npm run build` sukses, `graphify update .` (4708 node). Uji desktop/provider nyata (discovery multi-turn, target baru -> `target_label_transform` -> `data_labeling` sebelum `split_data`) menunggu konfirmasi pengguna. Next action fitur app: [[Tickets/TICK-941-Read-Only-Pipeline-Explanation]]; TICK-940/942/947 tetap LOCKED. Sebelumnya 2026-12-24 — TICK-951 / TICK-962 selesai di commit `0ebbb68` (`fix(pipeline): resolve TICK-951/962 UX and chat apply bugs`, 50 file): tombol **Terapkan ke StepCard** dengan validasi AST + simpan `user_edit` tanpa auto-run, pemilih step sasaran di `ChatPanel` (`cmd_send_chat(target_step_id)`), prompt planner memakai `column_names`/`excluded_target_columns`, `sanitize_step_columns_against_profile` + `sanitize_ai_candidates`, auto-repair untuk error prepare/validasi parameter (`is_repairable_prepare_error`/`prepare_failure_result`), dan hapus step `failed`/`pending` non-anchor. BUG-057..060 masuk Fixed. Commit `0ebbb68` juga memuat UI follow-up TICK-961 (posisi tombol Stop; main implementation `473c38b`) dan follow-up TICK-954/ADHOC-028 (`collectStepPlotItems` + 4 guide preprocessing). Verifikasi: uji GUI dikonfirmasi pengguna aman 2026-12-24; tes otomatis tidak dijalankan ulang pada sesi pembaruan vault ini. Next action fitur app: [[Tickets/TICK-941-Read-Only-Pipeline-Explanation]]; TICK-940/942/947 tetap LOCKED. Status TICK-939 disinkronkan ke commit `e2c80f7` (2026-12-12); verifikasi worktree terakhir 2026-12-18: `cargo test --lib` 396 lulus, `npx tsc --noEmit` bersih, Vitest 56 file / 455 tes lulus, `pytest python-engine/tests -q` 254 lulus (26 warning non-fatal). Sebelumnya 2026-12-18 — Cancel/Stop in-flight Objective Interview (`ADHOC-034`, [[Tickets/TICK-961-Interview-Chat-Cancel]]) diimplementasikan lokal via dua worker Orca: `CancelRegistry`/`CancelGuard` generik di `state.rs` + `cmd_cancel_interview_chat` dan `cmd_interview_chat` cancellable di `interview.rs`; tombol Hentikan di bubble loading, label `Pesan dibatalkan` (caption italic transparan di bawah pesan user + isi bubble AI), auto-cancel Reset/unmount/`projectGeneration`. Verifikasi: `cargo check`, `cargo test --lib` 396 lulus, `npx tsc --noEmit` bersih, Vitest 56 file / 455 tes lulus, `npm run build`, `graphify update .`. Main implementation di-commit `473c38b`; UI follow-up `0ebbb68`; uji desktop/provider nyata belum tercatat terpisah. Sebelumnya 2026-12-18 — AI provider disederhanakan menjadi 3 provider (`9router`, `deepseek`, `openai` OpenAI-compatible custom): Gemini/Claude dihapus, `OpenAIClient` memakai `base_url` dinamis, DeepSeek default `https://api.deepseek.com/v1`, fallback berurutan `9router` → `deepseek` → `openai`, active provider legacy direset ke `9router`, frontend 3-kartu + validasi base URL opsional dengan default. Verifikasi: `cargo check`, `cargo test --lib` 389 lulus, `tsc --noEmit` bersih, Vitest 55 file / 443 tes lulus, `graphify update .`. Belum di-commit; uji desktop/provider nyata belum. Sebelumnya 2026-12-15 — [[Tickets/TICK-959-Consolidate-Five-Core-Algorithms]] (`ADHOC-032`) implementasi selesai di worktree, belum di-commit: katalog diselaraskan ke 5 model inti (`XGBoost`, `Random Forest`, `Logistic Regression`, `Support Vector Machine (SVM)`, `Neural Network (MLP Classifier)`) di Python/Rust/Prompt/Guide/UI; `get_model_class()` dan `/train` menolak model terhapus; default kandidat = 5 model; `lightgbm`/`catboost` dihapus dari requirements/katalog library; guide lama dihapus + `xgboost.md`; sesi lama menampilkan peringatan dan memblokir apply/plan/rerun training. Verifikasi: `pytest python-engine/tests -q` 241 lulus, `cargo test --lib` 361 lulus, `npx tsc --noEmit` bersih, Vitest 53 file/429 tes lulus, `npm run build` bersih, `graphify update .`, audit `rg` bersih; uji desktop/provider nyata belum. Sebelumnya 2026-12-14 — [[Tickets/TICK-948-Text-Evaluation-Guardrails]] selesai di commit `8a25047`: guardrail step `text_vectorization` menolak fit TF-IDF pada seluruh `df` (termasuk argumen keyword) dan `max_features` hilang/`None`/negatif/di luar 100–5000, batas parameter kini ditegakkan di semua jalur tulis DB (`create_pipeline_steps`, `save_regenerated_step`) dan render template, guide evaluasi F1 weighted + peringatan `small_class`/`empty_text`/`text_feature_limit`, serta fixture sentimen 66 baris (ID+EN) dengan uji end-to-end dan artifact trainer. Verifikasi: `pytest python-engine/tests -q` 242 lulus, `cargo test --lib` 360 lulus, mutasi guard Python/Rust tertangkap, `graphify update .`; uji desktop dengan provider AI nyata belum. Sebelumnya 2026-12-13 — [[Tickets/TICK-957-Categorical-Safe-Null-Fill]] (`BUG-056`) lolos `/code-review-and-quality` + perbaikan OpenCode dan di-commit di `d1897d7`: helper `fill_nulls_with_empty()` (`core/trainer_utils.py`) dipakai `trainer.py`/`trainer_cv.py` serta di-emit kondisional di `trainer_export.py` hanya saat `text_cols` tidak kosong; `to_string_records()` (`core/profiling.py`) dipakai `build_profile`, `/profile/preview`, dan `JupyterKernelAdapter.get_preview` (`__mlflow_to_string_records`) tanpa FutureWarning ke stderr kernel. Verifikasi: baseline penuh `pytest python-engine/tests -q` 226 lulus; pasca-perbaikan audit 133 tes terarah (`test_profiling`, `test_trainer`, `test_engine`, `test_concurrency_offloading`) + 11 `test_jupyter_session_lifecycle` lulus & mutasi guard tertangkap (`graphify update .` dijalankan). Sebelumnya 2026-12-11 — [[Tickets/TICK-956-Data-Labeling-Step]] (`ADHOC-030`) lolos `/code-review-and-quality` dan di-commit di `76d23a4` (pytest 15/15 terarah / 217 penuh, `cargo test --lib` 324, `tsc` bersih, Vitest 52 file / 424 tes, `graphify update .`). Sebelumnya sudah ter-commit: [[Tickets/TICK-955-Curated-Library-Catalog]] (`ef494cb`), [[Tickets/TICK-945-Text-Step-Types]] (`7e5241f`), [[Tickets/TICK-954-Inline-Preprocessing-Diagnostic-Plots]] (`d6b952c`), [[Tickets/TICK-946-Trainer-Text-Preprocessor]] (`b961e44`), [[Tickets/TICK-953-Dynamic-Step-Catalog-Orchestration]] (`d8bbe3c`), dan [[Tickets/TICK-944-Text-Column-Detection]] (`25fbf2b`). Tiket khusus benchmark/harness tetap dikunci (**LOCKED**): [[Tickets/LOCK-TICK-940-Experience-Bench-Harness]], [[Tickets/LOCK-TICK-942-Initial-Template-Catalog]], dan [[Tickets/LOCK-TICK-947-Text-Step-Templates]]. Urutan fitur app berikutnya: [[Tickets/TICK-952-AST-Validation-Bounded-Retry]] selesai di commit `9b6e8f9` → [[Tickets/TICK-951-Chat-Code-Fix-Apply-To-StepCard]] selesai di `0ebbb68` → [[Tickets/TICK-941-Read-Only-Pipeline-Explanation]]; TICK-939 dan TICK-948 sudah selesai. Sebelumnya (2026-12-07): DEC-050 menyelaraskan protokol eksperimen benchmark ke Proposal Bab III final (100 dataset klasifikasi 5×20 LODO, 5 algoritma tetap dalam 1 tahap prapemrosesan & pelatihan bersama = 200 pipeline / 1.000 model, `DeepSeek V4.1 Flash`, AST identik + bounded retry maks 5× via [[Tickets/TICK-952-AST-Validation-Bounded-Retry]], utama $S$/$P$ token median & IQR, sekunder deskriptif 4 metrik uji tanpa ambang noninferioritas); [[Decisions/00-Decision-Log]] dan [[Tickets/LOCK-TICK-940-Experience-Bench-Harness]] diperbarui. Sebelumnya (2026-12-06): BUG-054/055 diperbaiki di commit `582d7fc` (validator skrip berbasis AST + alasan penolakan tidak lagi dibuang); BUG-053 ditutup obsolete; TICK-937 terverifikasi di desktop; TICK-934/935 ditutup lewat tes; run klasifikasi TICK-949 di desktop selesai.

---

## 1. Status Proyek

**Nama:** MLFlow Studio — No-Code Machine Learning Desktop App.

**Alur utama:** User upload CSV → AI profiling → pilih objective/target → AI generate pipeline step-by-step → user approve/skip/manipulate step → Python sidecar execute → hasil ditampilkan → export dataset/code.

**Stack:** Tauri v2 + Rust | React + TypeScript + Tailwind v4 | FastAPI sidecar port `47821` | SQLite | Zustand | Multi-Provider AI (9Router, DeepSeek, OpenAI Compatible)

### Roadmap Phase

| Phase   | Topik                         | Status         |
| ------- | ----------------------------- | -------------- |
| Phase 0 | Foundation & Environment      | ✅ Selesai      |
| Phase 1 | Data Ingestion & Profiling    | ✅ Selesai      |
| Phase 2 | Preprocessing Engine          | ✅ Selesai      |
| Phase 3 | Architecture & Code Quality   | ✅ Selesai      |
| Phase 4 | Model Training & Evaluation   | ✅ Selesai      |
| Phase 5 | AI Memory & Self-Learning     | ✅ Selesai      |
| Phase 6 | Multi-Provider & AI Bridge    | ✅ Selesai      |
| Phase 7 | Visual Polish & Distribution  | 🚧 In Progress |
| Phase 8 | Project File Format (.mlflow) | 📋 Planned     |

### Next Action

- **🔒 Tiket Benchmark / Harness Dikunci (2026-12-11):** [[Tickets/LOCK-TICK-940-Experience-Bench-Harness]], [[Tickets/LOCK-TICK-942-Initial-Template-Catalog]], dan [[Tickets/LOCK-TICK-947-Text-Step-Templates]] di-rename berawalan `LOCK-` dan berstatus `🔒 LOCKED` agar tidak dikerjakan dulu sampai seluruh fitur aplikasi selesai.

- **Status 2026-12-28:** [[Tickets/TICK-967-Quality-Gate-Baseline-Dummy]] implementasi lokal selesai (`local/uncommitted`): gate `f1_macro` model strict `>` baseline dummy artifact (`DummyClassifier(strategy="most_frequent")` fit `y_train`, nilai `y_test`); parser stdout membaca `Baseline F1-Macro`/`Unique Predictions` dan menyimpan artifact aditif top-level; prediksi konstan dipaksa `low_quality` di finalisasi dan boundary DB; tes E2E dua threshold dataset stres (selalu normal bukan `verified`, model lebih baik `verified`) + tes Python spy/multiclass. Verifikasi: `pytest python-engine/tests -q` 289 lulus, `cargo test --lib` 464 lulus, `graphify update .`. Belum di-commit; verifikasi desktop menunggu konfirmasi pengguna. TICK-968..975 tetap Planned.

- **Status 2026-12-28 (sebelumnya):** [[Tickets/TICK-966-Kontrak-Metrik-Evaluasi-Seragam]] implementasi lokal selesai (`local/uncommitted`): `f1_macro` menjadi metrik utama pemilihan model/CV/quality gate; parser stdout membaca `F1-Macro`, precision/recall/F1 per kelas, `PR-AUC`, dan confusion matrix; `f1_weighted` tetap pelengkap; `trainer_diagnostics.py`/`trainer_cv.py` diselaraskan; warning imbalance mayoritas `>=0.9`; tes E2E jalur aktif + parser + Python. Verifikasi: `pytest python-engine/tests -q` 284 lulus, `cargo test --lib` 454 lulus, `graphify update .`. Belum di-commit; verifikasi desktop menunggu konfirmasi pengguna.

- **Status 2026-12-28 (sebelumnya):** [[Tickets/TICK-965-Data-Labeling-NaN-Dan-Validasi-Parameter]] implementasi lokal selesai (`local/uncommitted`, bersama TICK-964): helper `python-engine/core/data_labeling.py`, penegakan invariant fitur di kernel, guard + kontrak parameter `data_labeling` di Rust/Python, guide/prompt diperbarui, tes direct + kernel E2E. Verifikasi otomatis lulus (`pytest python-engine/tests -q` 281, `cargo test --lib` 450, `tsc --noEmit`, `graphify update .`); belum di-commit, verifikasi desktop menunggu konfirmasi pengguna.

- **Status 2026-12-28 (sebelumnya):** [[Tickets/TICK-964-Target-Encoding-Train-Only]] implementasi lokal selesai (`local/uncommitted`, 7 file): guard encoding/frequency/target train-only, panduan/prompt diperbarui, tes guard + `/validate` + kernel Jupyter nyata + tes Rust `run_step_core`. Verifikasi otomatis lulus (`pytest` 264, `cargo test --lib` 447, `tsc --noEmit`, Vitest 59/481, `graphify update .`); belum di-commit, panggilan literal `cmd_run_step` butuh runtime desktop.

- **Status 2026-12-27:** [[Tickets/TICK-963-Interview-Prompt-Cache-On-Point-New-Target]] (`ADHOC-035`) selesai di commit `179bf3c` (11 file): cache prompt + invalidasi patch, native multi-turn messages, prompt on-point/discovery, validasi target baru/label transform di `objective.rs`/`interview.rs`, starter prompt & sambutan klasifikasi-only. Verifikasi otomatis lulus (`cargo test --lib` 446, `tsc --noEmit`, Vitest 59/481, `npm run build`, `graphify update .`); verifikasi desktop/provider nyata menunggu konfirmasi pengguna.

- **Status 2026-12-24:** [[Tickets/TICK-951-Chat-Code-Fix-Apply-To-StepCard]] dan [[Tickets/TICK-962-UX-Bug-Drop-Kolom-Validasi-Parameter-Auto-Repair]] (BUG-057..060) selesai di commit `0ebbb68`; uji GUI dikonfirmasi pengguna 2026-12-24. [[Tickets/TICK-961-Interview-Chat-Cancel]] main implementation di `473c38b` + UI follow-up `0ebbb68`; [[Tickets/TICK-954-Inline-Preprocessing-Diagnostic-Plots]] follow-up di `0ebbb68`; verifikasi desktop terpisah untuk keduanya belum tercatat. [[Tickets/TICK-939-Experience-Evaluation-Records]] selesai di commit `e2c80f7`; [[Tickets/TICK-948-Text-Evaluation-Guardrails]] selesai di `8a25047`; [[Tickets/TICK-952-AST-Validation-Bounded-Retry]] selesai di commit `9b6e8f9` (lolos review + `cargo test` 406, pytest terarah 19; uji desktop/provider nyata belum). Sisa fitur app: [[Tickets/TICK-941-Read-Only-Pipeline-Explanation]]. TICK-940/942/947 tetap LOCKED.

- **TICK-944 (2026-12-11; selesai di commit `25fbf2b`):** deteksi kolom teks bebas lokal tanpa AI di `python-engine/core/profiling.py` (`TEXT_COLUMN_NAME_KEYWORDS`, `TEXT_AVG_WORDS_THRESHOLD = 3.0`, `TEXT_UNIQUE_RATIO_THRESHOLD = 0.3`), `build_profile` mengeluarkan kolom teks dari `categorical_cols` ke `text_cols` dengan `dtypes = "text"`, dan `analyze_columns` menambahkan cabang `dtype == "text"` berisi agregat `avg_chars`/`avg_words`/`unique_ratio`/`empty_ratio` tanpa `top_values`/encoder. Rust `DatasetProfile.text_cols` (`#[serde(default)]`), `ColumnAdvisorResult`, fallback `WorkspaceSession::build_fallback_column_advisor`, sentinel privasi `structure_only` di `dataset_access.rs`, serta `src/types/index.ts` & stat kondisional `Teks` di `DatasetProfile.tsx` diperbarui. Verifikasi: `pytest test_profiling.py` 56, `pytest python-engine/tests` 191, `cargo check` bersih, `cargo test --lib` 281, `tsc --noEmit` bersih, Vitest 413 (49 file). Rincian di [[Tickets/TICK-944-Text-Column-Detection]]. Berikutnya untuk jalur orkestrasi & komentar/teks: [[Tickets/TICK-953-Dynamic-Step-Catalog-Orchestration]] (`DEC-051`) → [[Tickets/TICK-945-Text-Step-Types]] + [[Tickets/TICK-954-Inline-Preprocessing-Diagnostic-Plots]] → [[Tickets/TICK-946-Trainer-Text-Preprocessor]] → [[Tickets/TICK-948-Text-Evaluation-Guardrails]].

- **TICK-953 / ADHOC-027 (2026-12-11; selesai di commit `d8bbe3c`):** audit dua-sumbu (`Standards` + `Spec`) dan perbaikan tuntas: `workspace/step_catalog.rs`, `workspace/step_catalog_service.rs` (+ `tests.rs`), `db/step_catalog.rs`, `db/pipeline_steps.rs` (`StepExecutionSummary`), thin commands `commands/pipeline/step_catalog.rs`, alias lookup legacy `pipeline_templates`, promosi fail-closed otomatis saat `cmd_finalize_session`, `FrozenBenchmark` murni built-in tanpa tulis DB saat preview, `session_step_catalog` aditif di `.mlflow`, `CustomStepModal.tsx`, serta `StepCatalogSection.tsx` (daftar katalog & tombol `Arsipkan`) di `Settings → Memory`. Verifikasi: `cargo check` 0 error, `cargo test --lib` 300 lulus, `tsc --noEmit` bersih, Vitest 51 file / 419 tes lulus. Rincian di [[Tickets/TICK-953-Dynamic-Step-Catalog-Orchestration]]. Berikutnya (sedang berjalan paralel): [[Tickets/TICK-945-Text-Step-Types]] + [[Tickets/TICK-954-Inline-Preprocessing-Diagnostic-Plots]] + [[Tickets/TICK-946-Trainer-Text-Preprocessor]].

- **TICK-945 + TICK-954 + TICK-946 (`7e5241f`, `d6b952c`, `b961e44`), TICK-955 (`ef494cb`), & TICK-956 (`76d23a4`):** semua sudah di-commit dan terverifikasi otomatis (pytest 217, `cargo test --lib` 324, `tsc` bersih, Vitest 52/424, `graphify update .`). Urutan fitur app: [[Tickets/TICK-952-AST-Validation-Bounded-Retry]] selesai di commit `9b6e8f9` → [[Tickets/TICK-951-Chat-Code-Fix-Apply-To-StepCard]] selesai di `0ebbb68` → [[Tickets/TICK-941-Read-Only-Pipeline-Explanation]]; TICK-939 dan TICK-948 sudah selesai.

- **TICK-957 / BUG-056 (2026-12-13; selesai di commit `d1897d7`):** null-fill categorical-safe dipusatkan di `python-engine/core/trainer_utils.py` (`fill_nulls_with_empty`) dan dipakai `trainer.py`, `trainer_cv.py`, serta helper `_fill_nulls_with_empty` di `trainer_export.py` (hanya di-emit bila `text_cols` tidak kosong). `to_string_records()` di `core/profiling.py` memakai `astype(object).mask(...)` dan dipakai bersama oleh `build_profile`, `/profile/preview`, dan `JupyterKernelAdapter.get_preview` (`__mlflow_to_string_records`) agar tidak memicu FutureWarning downcast ke stderr kernel (`KERNEL_UNAVAILABLE`). Regresi mencakup trainer kategori+missing (single/CV), helper ekspor (termasuk kategori yang sudah berisi `""` & `object`), `build_profile`, `to_string_records` (termasuk `frame.empty` & tanpa warning), `/profile/preview`, dan `get_session_preview` kernel. Verifikasi: baseline penuh `pytest python-engine/tests -q` 226 lulus; pasca-perbaikan audit `/code-review-and-quality` via OpenCode: 133 lulus (`test_profiling`, `test_trainer`, `test_engine`, `test_concurrency_offloading`) + 11 lulus (`test_jupyter_session_lifecycle`), uji mutasi guard tertangkap (`MUTATION_EXIT=1`), `graphify update .`. Suite penuh belum dijalankan ulang pasca-perbaikan; uji desktop belum.

- **Secondary Files:** penghapusan dukungan multi-CSV bawaan selesai secara lokal. Verifikasi desktop alur satu CSV masih menunggu konfirmasi. Rincian di [[11-Bug-Feature-Tracker]] (ADHOC-008, Multi-File). Tidak ada migrasi save lama.

- **BUG-053 (ditutup 2026-12-06):** obsolete. Pengguna memastikan gejala "Simpan Pilihan nonaktif" tidak muncul lagi di app web setelah pemilih mode akses data dihapus bersama tab Pengaturan → Proyek (commit `1afa9f3`). Tidak ada kode tambahan; status di [[11-Bug-Feature-Tracker]].

- **TICK-949 (2026-12-05; selesai di commit `1afa9f3`):** fokus klasifikasi selesai. Regresi, clustering, dan anomaly detection dihapus dari Python, Rust, prompt/guide, dan UI; registry deskriptor tinggal satu jenis tugas. Verifikasi: pytest 164, `cargo test --lib` 270, Vitest 414, `tsc --noEmit` dan `npm run build` bersih. Uji desktop 2026-12-06 pada target `Sleep_Quality_Score` (5 kelas): sesi `f27306b0` dan `69a0e4c7` menyelesaikan 11 step tanpa `plot_residuals`/`plot_prediction_vs_actual`; `encoding`, `plot_confusion_matrix`, dan `plot_roc_curve` pada sesi pertama berstatus `user_edit`, jadi jalur generasi AI untuk step itu belum lolos tanpa intervensi. Rincian di [[TICK-949-Hapus-Regresi-Fokus-Klasifikasi]].

- **BUG-054 / BUG-055 (2026-12-06; commit `582d7fc`):** `python-engine/utils/validator.py` ditulis ulang berbasis AST, menerima `getattr(model, "feature_importances_", None)` dan tidak lagi salah menandai `open(`/`eval(` di string/komentar; pesan penolakan menyebut nomor baris. `SidecarClient::validate_script` merangkum `reasons[].message` dan `execution.rs` meneruskan alasan, jadi UI menampilkan `Validasi skrip AI gagal: <alasan>` bukan pesan generik. Verifikasi: pytest 180, `cargo test --lib` 279.

- **TICK-950 / ADHOC-024 (2026-12-05; selesai, commit `1afa9f3`):** ringkasan dataset runtime per step berjalan. Python memproyeksikan `new_profile` menjadi `runtime_summary` (≤ 80 kolom, ≤ 64 KB, `head(5)`, `estimated` untuk > 1 juta baris), Rust menyimpannya di `pipeline_steps.runtime_summary`, membangun delta terhadap profil awal dan step sukses terakhir, lalu menyuntikkannya ke `run-step`; `pipeline_steps.last_error` memasok 1–3 baris stderr ke prompt regenerate. Uji desktop dikonfirmasi pengguna. TICK-950-3 (fingerprint cache) tertunda karena belum ada cache generasi. Verifikasi: pytest 172, `cargo test --lib` 279, Vitest 413, `tsc --noEmit`, `npm run build`. Rincian di [[TICK-950-Runtime-Dataset-Summary]].

- **Izin akses data (2026-12-05; selesai, commit `1afa9f3`):** tab Pengaturan → Proyek dihapus bersama `DatasetAccessSettingsSection.tsx`; pemilih mode legacy tidak lagi punya UI. Alur impor tetap review kolom → simpan → Interview, dan `DatasetAccessConsentModal` tetap ada hanya untuk proyek lama tanpa mode tersimpan. Verifikasi: `tsc --noEmit`, Vitest 413, `npm run build`.

- **Experience Transfer — dua arm:** TICK-933, [[TICK-934-Step-Parameter-Contract]] dan TICK-935 tersimpan dalam commit `7ab1ee5`; acceptance criteria keduanya diverifikasi lewat tes otomatis pada 2026-12-06 (`cargo test --lib -- template parameter` 23 lulus, suite penuh 279 lulus). Tiket ini tidak punya permukaan UI, jadi tidak perlu uji desktop. TICK-936 selesai di commit `26f02f8` (disempurnakan `db09a90`): endpoint `/validate`, renderer Rust deterministik, structured failure reasons, tes Python, integrasi Rust renderer → sidecar, tes failure Rust, runtime sidecar nyata, dan uji desktop dikonfirmasi pengguna pada 2026-11-27. Warning dependency tetap tercatat; tidak menghalangi kelulusan tes. TICK-938 selesai di commit `00cf500` (10 tes Rust terkait lulus). TICK-937 selesai di commit `db09a90` dan jalur template terverifikasi di desktop pada 2026-12-06 (tiga step template tanpa AI, satu template invalid jatuh ke AI dengan `validation_failed`, pipeline campuran selesai); bukti di tiket. TICK-939 selesai di commit `e2c80f7` (quality gate, evaluasi jujur, ranking agregat, demotion); TICK-940/942/947 tetap LOCKED; [[Tickets/TICK-952-AST-Validation-Bounded-Retry]] selesai di commit `9b6e8f9` (`cargo test` 406, pytest terarah 19), [[Tickets/TICK-951-Chat-Code-Fix-Apply-To-StepCard]] selesai di `0ebbb68`, dan [[Tickets/TICK-941-Read-Only-Pipeline-Explanation]] belum dikerjakan. **Protokol benchmark aktif (`DEC-050`, diselaraskan Proposal Bab III v6 pada 2026-12-13):** 100 dataset klasifikasi terbuka (tabular numerik/kategorikal & kolom teks bebas + TF-IDF berbatas, LODO dengan memori & cache terpisah antarrotasi/antarkondisi, seed pass dibekukan & penulisan evaluasi dibekukan selama rotasi LODO), 4 **tahap berkode** (`initial_preprocessing`, `split_data` 80:20 stratifikasi *seed* 42, `feature_preprocessing` *fit* train-only, `model_training` bersama **3 algoritma tetap**: *Random Forest, Gradient Boosting, SVC* dengan hiperparameter tetap & `try/except`) = 200 eksekusi pipeline / 600 pelatihan model (100 pasangan token, 300 pasangan kualitas), tahap `evaluation` (4 metrik uji resmi) deterministik di luar zona berkode (0 token AI, tanpa `plot_*`), model AI **`DeepSeek V4.1 Flash`**, validasi AST identik + bounded retry maks 5× ([[Tickets/TICK-952-AST-Validation-Bounded-Retry]]), total token $T$ mencakup perencanaan pipeline + pembuatan kode awal + perbaikan ulang AST + pemeriksaan parameter AI (penjelasan pipeline, wawancara objektif, dan visualisasi metrik hanya jalur desktop, tidak masuk $T$), hasil utama $\Delta T$/$P$ (median, IQR, + Wilcoxon signed-rank berpasangan dua sisi), hasil sekunder deskriptif $\Delta_m$ pada 4 metrik uji (*Accuracy, F1 makro, F1 berbobot, recall makro*) tanpa ambang noninferioritas dan skor gagal tidak diganti nol. Desain: [[Decisions/00-Decision-Log]] (`DEC-045–051`), [[Tickets/LOCK-TICK-940-Experience-Bench-Harness]], [[Tickets/LOCK-TICK-942-Initial-Template-Catalog]], [[Memory/03-Memory-System]], dan ADHOC-022. Database lama sebelumnya dihapus; pengembalian kode tidak memulihkannya.

- **TASK-269 (2026-11-15; worktree lokal, belum di-merge):** ObjectiveSpecHeader menampilkan kandidat multi-model lengkap dan membungkus teks tipe masalah/target; tipe masalah memakai spasi. Tiga suite 44/44 (header 12/12), build TypeScript/Vite dan review lulus. LSP kedua file timeout; lint belum tersedia dan visual desktop belum diverifikasi. Berikutnya merge hasil worker dan periksa visual desktop; rincian di tracker/progress log.

- **TASK-268 (2026-11-15; worktree lokal, belum di-merge):** TrainingStrategy dan AlgorithmSelectionGrid hanya dirender saat showActions aktif dan plannedSteps kosong; ObjectiveSpecHeader tetap tampil. Dua suite terkait 32/32, build TypeScript/Vite dan review lulus. LSP kedua file timeout; lint script/config belum tersedia. Berikutnya merge hasil worker dan verifikasi visual desktop. Rincian di tracker/progress log.

- **TASK-266 (2026-11-15; worktree lokal, belum di-merge):** Ubah/Batalkan hanya tampil saat preview dan showActions aktif; pemilihan algoritma/strategi/kandidat terkunci setelah plannedSteps tersedia atau showActions=false. Dua suite terkait 30/30 dan build TypeScript/Vite lulus; reviewer menyetujui tanpa temuan penghambat. LSP kedua test bersih, komponen timeout. Berikutnya merge hasil worker dan uji desktop. Rincian di tracker/progress log.

- **TASK-265 / BUG-044 (2026-11-14; worktree lokal, belum di-merge):** Rancang pertama memakai snapshot draft algoritma, mode dan kandidat terbaru; spec dan preview dipublikasikan sesudah planner sukses melalui transaksi backend. Ubah/Cancel pada hasil TASK-265 dibatasi lagi oleh TASK-266 ke fase preview dengan label Batalkan. Vitest 360/360, Rust 221/221, build TypeScript/Vite, cargo check, Clippy biasa dan LSP source berubah lulus; Clippy ketat tertahan warning baseline. Berikutnya merge hasil worker dan uji desktop/provider nyata; belum ada verifikasi E2E atau auto-training. Rincian di tracker/progress log.

- **TASK-263 / BUG-043 (2026-11-12; worktree lokal, belum di-merge):** Diagnostik timeout/network 9Router dan propagasi error router diperbaiki; mock mereproduksi gejala setelah Tes Koneksi berhasil. Penyebab kejadian desktop masih belum terverifikasi; deadline 120 detik tetap hipotesis dan tidak diubah. Lanjutkan reproduksi runtime setelah memakai build yang memuat perbaikan. Detail bukti dan batasan di tracker/progress log.

- **TASK-262 (2026-11-12; worktree lokal, belum di-merge):** Implementasi draft algoritma/strategi/kandidat, Ubah/Cancel dan modal konfirmasi memakai transaksi Objective Spec + pipeline. Semua langkah disiapkan pending dan preprocessing perlu dijalankan ulang; tidak ada auto-training atau finalisasi long-term AI memory. Verifikasi dan batasan ada di tracker ADHOC-015 serta progress log. Next action: merge hasil worktree dan uji desktop dengan provider nyata.

- **Perubahan lokal 2026-11-07 — Project Persistence:** tombol `Reload From Disk` di dialog konflik file dan jalur khususnya (`reload`, `reload-requested`, `forceReload`) dihapus sesuai permintaan pengguna. Dialog konflik ditata mengikuti desain Canvas: kartu nama/folder file, peringatan penimpaan, tombol `Ganti file` sekunder dan `Simpan sebagai…` utama dengan fokus awal, serta layout responsif/light-dark. Konfirmasi discard pada alur Buka Proyek tetap dipertahankan. 43 tes persistence dan `npm run build` (TypeScript/Vite) lulus; detector desain tanpa temuan. LSP pada pemeriksaan redesign timeout; belum commit dan belum diverifikasi visual desktop.
- **Follow-up UI 2026-11-07 (BUG-040):** perbaikan overflow chat lokal/uncommitted pada `App.tsx`, `ObjectiveInterview.tsx`, dan `ChatPanel.tsx`; 27 tes terkait serta build TypeScript/Vite lulus. Berikutnya verifikasi visual di desktop dengan jawaban panjang; status bug masih aktif sampai tampilan dikonfirmasi. Detail di tracker/progress log.
- **TICK-932 / ADHOC-023:** review kolom selesai di commit 8fd8722 dan uji desktop dikonfirmasi pengguna pada 2026-11-30. Impor baru menyiapkan dataset kerja dan membuka Objective Interview setelah proyek .mlflow berhasil disimpan. Detail di [[Tickets/TICK-932-AI-Dataset-Access-Consent]].
- **Selesai Baru:** Epic Diagnostik & Notifikasi (`TICK-931` / `ADHOC-021` — 100% Selesai)
  - [x] TICK-931-1: Kontrak skema v1, writer Rust, rotasi Windows & kuota multi-proses via OS lock (`TASK-230` — commit `7f9c705`, merged).
  - [x] TICK-931-2: Diagnostik Rust, klasifikasi provider, event UI (`diagnostics:ui`), sidecar context propagation, log frontend IPC & safe panic hook (`TASK-231` & `TASK-233` — merged).
  - [x] TICK-931-3: Diagnostik Python dan korelasi pipeline (`TASK-232` — commit `1b91fbc`, merged).
  - [x] TICK-931-4: Diagnostik Frontend & error boundary bridge (`TASK-234` — commit `4652bcf`, merged).
  - [x] TICK-931-5: Store & komponen stacked toast, focus trap modal (`TASK-235` — commit `d484b5d`, merged).
  - [x] TICK-931-6: AI & Network Notification Triggers, Incident Throttling & Deduplication (`TASK-236` — commit `bcc8f64`, merged).
  - [x] TICK-931-7: System Settings Tab & Open Diagnostic Log Directory Action (`TASK-237` — commit `d4ddd35`, merged).
  - [x] TICK-931-8: End-to-End Diagnostic & Notification Integration Verification (`TASK-238` — investigasi selesai, 14 area lolos 100%).
- **Next Action / Prioritas Berikutnya:**
  - **Phase 7 Sisa:**
    1. Session History Browser (arsip & visualisasi riwayat sesi).
    2. Packaging PyInstaller binary mandiri (`bundle.externalBin`).
    3. Single-click Desktop Installer (MSI / NSIS Windows).
  - **Phase 8 (Planned):** Project File Format container `.mlflow` (ZIP manifest, scripts, session replay, OS file association).
- **Selesai Baru:** Dual-Chat Markdown & ML Expert Intelligence Overhaul (`TICK-930` / `ADHOC-020` — 100% Selesai)
  - [x] TICK-930-1: Core Markdown-it Parser Engine & LRU Cache Service (`src/shared/utils/markdown.ts`, commit `d57f785`).
  - [x] TICK-930-2: Chat Typography Design Tokens & `.chat-md-body` CSS (`src/App.css`, `DESIGN.md`, commit `ff0ba42`).
  - [x] TICK-930-3: Right Sidebar Chat Panel Markdown & Auto-Scroll Sync (`ChatMessageItem.tsx`, `ChatPanel.tsx`, commit `ffaefab`).
  - [x] TICK-930-4: ML Expert System Prompt & Rust Delimited Metadata Parser (`interview.system.md`, `interview.rs`, commit `18bec61`).
  - [x] TICK-930-5: Objective Interview Chat Markdown & Layout Harmony (`ObjectiveInterview.tsx`, commit `6aabbdb`).
  - [x] TICK-930-6: Security, Performance & QA Suite (`TASK-227`: anti-XSS verified, LRU 512 verified, Rust tests 4/4 pass, Vitest pass).
- **Temuan QA / Reviewer TICK-930 (Follow-up Selesai - Menunggu Merge):**
  - [x] TASK-229: Konfigurasi Tauri CSP & test XSS edge cases (`tauri.conf.json`, `markdown.test.ts`, commit `8552ae3`).
  - [x] TASK-228: Refactor inline styles `ObjectiveInterview.tsx` ke utility Tailwind & atomic components (commit `3581f55`).
- **Sprint Vault:** Standardisasi & Sinkronisasi Vault Obsidian (`/mnt/D/Obsidian/Project1/SkripsiML/`)
  - [x] TASK-095: Standardisasi aturan penulisan vault berbasis `writing-for-agents` (`Context/04-Vault-Writing-Guide.md`).
  - [x] TASK-096: Audit dan sinkronisasi Bug Tracker & Progress Log dengan fakta Git/kode.
  - [x] TASK-097: Audit dan sinkronisasi Core Context, File Structure & Roadmap.
  - [x] TASK-098: Audit dan sinkronisasi Arsitektur & Design System (`Architecture/`, `DESIGN.md`).
  - [ ] TASK-099: Audit dan sinkronisasi Dokumentasi Frontend & Settings UI (`Frontend/`).
  - [x] TASK-100: Audit dan sinkronisasi Backend, Database, Memory & Sidecar Docs (`Backend/`, `Memory/`).
  - [ ] TASK-101: Audit dan sinkronisasi ML Pipeline, AI Engine & Architecture Decisions (`ML-Pipeline/`, `AI/`, `Decisions/`).
- **Phase 7 Sisa:** Session History Browser, One-file PyInstaller binary integration (`bundle.externalBin`), Single-click Desktop Installer.

---

## 2. Struktur Codebase

### Root

|Path|Fungsi|
|---|---|
|`src/`|Frontend React/TypeScript|
|`src-tauri/src/`|Backend Rust: Tauri commands, state, DB, AI routing, sidecar client|
|`python-engine/`|FastAPI sidecar: profiling dataset + execute Python ML code|
|`ai-reference/prompts/`|Prompt AI dinamis dalam Markdown; target future self-learning|
|`ai-reference/skills/`|Skill/reference Markdown yang diinject ke prompt AI|
|`docs/`|Agent/domain docs lokal|
|`scripts/`|Dev helper script|

### Backend Rust — `src-tauri/src/`

```
src-tauri/src/
├── lib.rs                     # Tauri bootstrap, setup app state, plugin, invoke registry
├── main.rs                    # Entry point native
├── state.rs                   # AppState container & safe accessor helpers
├── models/                    # Shared Rust structs/contracts
│   ├── dataset.rs             # DatasetProfile, SessionInfo
│   ├── pipeline.rs            # PlannedStep, StepResult, ObjectiveResult, etc
│   ├── chat.rs                # StepContext, ChatResult, RegenerateResult
│   ├── memory.rs              # EpisodicMemory, ProceduralMemory, PromptPatch
│   ├── packages.rs            # PackageItem, PackageStatus
│   └── token.rs               # TokenUsage, TokenSummary
├── commands/                  # Tauri command boundary
│   ├── registry.rs            # generate_handler! central registration
│   ├── pipeline/              # Upload/objective/planning/execution/decision/export/step mutation
│   ├── chat/                  # Chat send/apply action/status
│   ├── settings.rs            # Multi-provider AI settings commands
│   ├── memory.rs              # Memory, prompt patch review, & library commands
│   ├── model.rs               # Train model & export trained model commands
│   ├── packages.rs            # Sidecar package management commands
│   └── token.rs               # Token consumption & tracking commands
├── db/                        # SQLite access per domain
│   ├── connection.rs          # Database struct + open/migration (base_url, schema versions)
│   ├── schema.rs              # CREATE_TABLES & baseline seeds (9router, deepseek, openai)
│   ├── sessions.rs            # Session queries
│   ├── pipeline_steps.rs      # Pipeline step queries
│   ├── ai_config.rs           # Multi-provider config queries (ProviderConfig, base_url)
│   ├── chat.rs                # Chat message persistence queries
│   └── memory/                # Modular memory tables & queries
│       ├── episodic.rs        # Episodic memory queries
│       ├── procedural.rs      # Procedural custom step queries
│       ├── failures.rs        # Failure auto-diagnosis queries
│       ├── patches.rs         # Prompt patch review queries
│       ├── stats.rs           # Memory stats queries
│       └── chat.rs            # Long-term chat context queries
├── security/                  # Cryptographic services
│   └── encryption.rs          # AES-GCM machine-isolated encryption for API keys (enc:v1:<base64>)
├── ai/                        # Modular AI Provider & Engine domain
│   ├── mod.rs                 # Central module re-exports
│   ├── providers/             # AI HTTP clients & router
│   │   ├── mod.rs
│   │   ├── router.rs          # Router9 facade + dynamic provider dispatching
│   │   ├── router9_client.rs  # 9Router client + model ranking
│   │   └── openai.rs          # OpenAI-compatible client (OpenAI custom & DeepSeek base URL)
│   ├── memory/                # AI memory & self-learning
│   │   ├── mod.rs
│   │   ├── chat_memory.rs     # Chat context memory (Mem0-like)
│   │   ├── memory_retriever.rs# Procedural & failure memory retriever
│   │   └── self_learning.rs   # Diagnostic & learning loops
│   └── engine/                # Prompt rendering & parsing
│       ├── mod.rs
│       ├── parser.rs          # extract_json, parse_code_response, sanitize_generated_code
│       └── prompt_engine.rs   # render_prompt, render_step_prompt
├── sidecar/client.rs          # HTTP client to Python FastAPI sidecar
└── workspace/
    └── session.rs             # Deep WorkspaceSession domain kernel
```

### Python Sidecar Engine — `python-engine/`

```
python-engine/
├── main.py                    # FastAPI app bootstrap, router registration, CORS & /health endpoint
├── models/                    # Pydantic request/response schemas (extracted from routers)
│   ├── __init__.py            # Barrel exports for all schemas
│   ├── profiling_schemas.py   # ProfileRequest, ColumnAdvisorRequest, FilePreviewRequest
│   ├── session_schemas.py     # CreateSessionRequest, ExecuteStepRequest
│   ├── executor_schemas.py    # ExecuteRequest
│   ├── packages_schemas.py    # PackageItem, PackageListResponse, PackageActionRequest, PackageActionResponse
│   ├── training_schemas.py    # TrainRequest
│   └── visualizer_schemas.py  # ConfusionMatrixRequest, RocCurveRequest, PrecisionRecallRequest, FeatureImportanceRequest, ResidualsRequest, EvaluatePlotsRequest
├── core/                      # Deep domain core modules
│   ├── profiling.py           # Single source of truth DataFrame profiling & metadata extraction
│   ├── engine.py              # ExecutionEngine facade (validation + session execution + sandbox)
│   ├── stateful_execution.py  # Internal Jupyter session contract used by SessionManager and tests
│   ├── jupyter_kernel_adapter.py # Per-session Jupyter lifecycle, protocol transport & rollback
│   ├── session_manager.py     # Multi-session Jupyter lifecycle manager & idle timeout thread
│   ├── trainer.py             # Facade re-exporting trainer domain modules
│   ├── trainer_cv.py          # Multi-model cross-validation comparison
│   ├── trainer_diagnostics.py # Performance metrics & quality warnings (imbalance, collinearity)
│   ├── trainer_export.py      # Standalone training script generation (UTF-8, normalized paths)
│   ├── trainer_utils.py       # Categorical-safe null-fill helper shared by trainer paths
│   ├── visualizer.py          # Plot & evaluation metrics visualization
│   └── algorithm_registry.py  # ML algorithm registry & metadata
├── routers/                   # Thin FastAPI endpoint adapters (zero inline schemas)
│   ├── session.py             # Stateful session endpoints (/session/create, /{id}/execute, /{id}/export)
│   ├── executor.py            # Stateless sandbox endpoint (/execute/step)
│   ├── profiler.py            # Profile endpoints (/profile, /profile/column-advisor, /profile/preview)
│   ├── trainer.py             # Model training endpoints (/trainer/train, /train alias)
│   ├── visualizer.py          # Visualization endpoints (/plots/*)
│   └── packages.py            # Package manager endpoints (/packages/list, /packages/install, etc.)
├── utils/                     # Low-level execution & validation helpers
│   ├── executor.py            # Subprocess sandbox runner (run_in_sandbox)
│   └── validator.py           # AST safety validator (FORBIDDEN_IMPORTS, DANGEROUS_PATTERNS)
└── tests/                     # Pytest suite (281 passed)
    ├── test_profiling.py      # DataFrame profiling & column advisor tests
    ├── test_engine.py         # ExecutionEngine validation & sandbox tests
    ├── test_jupyter_session_lifecycle.py # Jupyter lifecycle, timeout, restart & cleanup tests
    ├── test_packages.py       # Package management tests
    ├── test_trainer.py        # Single/multi model training, tuning & CV tests
    ├── test_visualizer.py     # Visualizer plotting tests
    ├── test_concurrency_offloading.py # Async/blocking concurrency tests
    └── test_pipeline_regression.py # End-to-end regression tests (student dataset)
```

### Command Lookup

|Mau debug/develop|File|
|---|---|
|Upload CSV / create Python session|`commands/pipeline/upload.rs`|
|Interpret objective/target|`commands/pipeline/objective.rs`|
|Generate preprocessing pipeline|`commands/pipeline/planning.rs`|
|Execute step Python|`commands/pipeline/execution.rs`|
|Approve/skip step|`commands/pipeline/decisions.rs`|
|Insert/delete/custom step|`commands/pipeline/step_mutation.rs`|
|Export file/dataset/end Python session|`commands/pipeline/export.rs`|
|Algorithm recommendation/validation|`commands/pipeline/algorithm.rs`|
|AI chat intent|`commands/chat/send.rs`|
|Apply AI chat action/regenerate|`commands/chat/actions.rs`|
|Settings AI provider/key/model/base_url|`commands/settings.rs`|
|Model training & model export|`commands/model.rs`|
|Sidecar package management|`commands/packages.rs`|
|Token usage tracking & reset|`commands/token.rs`|
|Memory, prompt patches, & custom library|`commands/memory.rs`|
|Register Tauri command baru|`commands/registry.rs`|
|Rust model/struct|`models/`|
|SQLite query|`db/<domain>.rs`|
|Prompt AI behavior|`ai-reference/prompts/**/*.md`|
|Skill/reference AI|`ai-reference/skills/**/*.md`|
|Python execution/profiling bug|`python-engine/routers/` + `python-engine/utils/`|

### Frontend Lookup

|Area|Path|
|---|---|
|App shell|`src/App.tsx`|
|Upload UI|`src/features/upload/components/`|
|Workspace & Sidebar UI|`src/features/workspace/components/` (`ActivityBar`, `SidebarHeader`, `FilesView`, `DataPreviewView`, `DatasetProfile`, `GraphicView`, `PipelineOutline`, `MenuBar`)|
|Python Editor UI|`src/features/editor/components/` (`PythonEditor.tsx`, `PythonEditor.css`)|
|Pipeline panel|`src/features/pipeline/components/PipelinePanel.tsx`|
|Step card UI|`src/features/pipeline/components/step-card/`|
|Step manipulation UI|`src/features/pipeline/components/step-manipulation/`|
|Settings UI|`src/features/settings/components/SettingsModal.tsx` + `ProviderTabPanel.tsx` + `MemorySettingsSection.tsx`|
|Chat UI|`src/features/chat/components/`|
|Zustand pipeline store|`src/stores/pipeline.ts` (re-export) + `src/stores/pipeline/` (slices)|
|Shared UI Primitives (`ui/`)|`src/shared/components/ui/` (`Button`, `Card`, `Badge`, `Input`, `Select`, `Modal`) — **WAJIB dipakai** untuk semua elemen dasar UI|
|Shared components|`src/shared/components/` (HANYA folder `ui/` dan utilitas UI umum: `CodeBlock`, `TokenBadge`, `ExpandTableModal`)|
|Shared hooks|`src/shared/hooks/` (`useFocusTrap`, `useAIStatus`, `useTokenUsage`, `useResizablePanel`, `useMediaQuery`)|
|Shared constants/styles|`src/shared/constants/` & `src/shared/styles/`|
|Tauri IPC seam|`src/shared/utils/tauri.ts` — **satu-satunya** file yang import `@tauri-apps/api/core`. Semua caller wajib pakai `tauriInvoke()` dari sini.|

### Shared Atomic UI Primitives (`src/shared/components/ui/`)

> **ATURAN WAJIB UNTUK AI AGENT:** Dilarang membuat tag `<button>`, styling card container, badge, input, select, atau portal/backdrop modal manual secara ad-hoc saat membuat/refactor fitur. Wajib import dari `src/shared/components/ui` (atau `@/shared/components/ui`).

| Komponen | Ekspor | Props & Varian Utama | Kapan Digunakan |
|---|---|---|---|
| `Button` | `Button` | `variant`: `'primary'` \| `'secondary'` \| `'outline'` \| `'ghost'` \| `'danger'`<br>`size`: `'xs'` \| `'sm'` \| `'md'` \| `'lg'`<br>`isLoading?: boolean`, `leftIcon?: ReactNode`, `rightIcon?: ReactNode` | Semua tombol aksi, submit, trigger modal, icon button, dan navigasi |
| `Card` | `Card` | `variant`: `'default'` \| `'interactive'` \| `'active'` | Container card panel, item list yang bisa diklik, kontainer hasil/preview |
| `Badge` | `Badge` | `variant`: `'neutral'` \| `'primary'` \| `'success'` \| `'warning'` \| `'error'` \| `'info'`<br>`size`: `'sm'` \| `'md'` | Label status step/pipeline, tag kategori, indikator model/metrik |
| `Input` | `Input` | `hasError?: boolean`, standard input HTML attributes | Input teks formulir, filter pencarian, parameter konfigurasi |
| `Select` | `Select` | `hasError?: boolean`, standard select HTML attributes | Dropdown pilihan strategi, target kolom, parameter kategori |
| `Modal` | `Modal` (Compound)<br>`Modal.Root`<br>`Modal.Header`<br>`Modal.Title`<br>`Modal.Description`<br>`Modal.Body`<br>`Modal.Footer`<br>`Modal.CloseButton` | `isOpen: boolean`, `onClose: () => void`<br>`size?: 'sm' \| 'md' \| 'lg' \| 'xl' \| 'full'`<br>`closeOnBackdropClick?: boolean`<br>`closeOnEscape?: boolean` | **Semua dialog modal/popup.** Otomatis mengelola Portal `document.body`, backdrop blur, focus trap (`useFocusTrap`), Esc key, body scroll lock, dan ARIA `role="dialog"`. |

### Frontend Settings Domain

```
src/features/settings/
├── components/
│   ├── SettingsModal.tsx         # Modal shell, dynamic header & tabpanel containers
│   ├── SettingsFooter.tsx        # Footer actions (Batal/Simpan) & dirty indicator
│   ├── DiscardChangesModal.tsx   # Unsaved changes alert dialog
│   ├── ProviderTabPanel.tsx      # Provider panel orchestrator
│   ├── ProviderPicker.tsx        # 3-grid AI provider cards selector
│   ├── ProviderConfigForm.tsx    # API key, model selection & custom endpoint inputs
│   ├── MemorySettingsSection.tsx # Memory settings tab panel
│   └── LibraryPlaceholder.tsx    # Library settings placeholder tab panel
├── hooks/
│   └── useProviderSettings.ts    # Provider draft state, dirty checking & IPC load/save
├── services/
│   └── providerApi.ts            # Tauri IPC API client for provider configurations
├── providers.config.ts           # Provider metadata & models (9Router, DeepSeek, OpenAI Compatible)
├── settings.types.ts             # SettingsPanelHandle, ProviderConfig & tab types
└── index.ts                      # Public barrel export
```

### Frontend Workspace & Editor Domain

```
src/features/workspace/
├── components/
│   ├── ActivityBar.tsx           # Primary vertical navigation bar (Files, Data, Profile, Graphics, Pipeline)
│   ├── SidebarHeader.tsx         # Primary sidebar container header
│   ├── FilesView.tsx             # Files and dataset explorer panel
│   ├── DataPreviewView.tsx       # Tabular dataset preview panel
│   ├── DatasetProfile.tsx        # Column metadata and statistics profile panel
│   ├── GraphicView.tsx           # Generated plots and visualizations tab
│   ├── PipelineOutline.tsx       # Pipeline steps outline navigation
│   ├── MenuBar.tsx               # Application top menu bar
│   └── index.ts                  # Workspace components barrel export
└── index.ts                      # Feature public barrel export

src/features/editor/
├── components/
│   ├── PythonEditor.tsx          # Standalone CodeMirror Python script editor
│   └── PythonEditor.css          # CodeMirror editor styles and themes
└── index.ts                      # Editor public barrel export
```

---

## 3. Keputusan Teknis Locked

|Keputusan|Nilai|
|---|---|
|AI calls|Dari Rust saja, bukan Python|
|Active Provider|Dynamic selection dari SQLite `ai_config`: `9router`, `deepseek`, `openai`|
|Primary AI|9Router `http://localhost:20128/v1`, model auto-select via `MODEL_RANKING`|
|Fallback AI|Urutan `9router` → `deepseek` → `openai` (skip provider aktif)|
|API key storage|SQLite `ai_config` dengan AES-GCM machine-isolated encryption (prefix `enc:v1:<base64>`)|
|Custom Provider Base URL|Disimpan di kolom `base_url` pada SQLite `ai_config`, router client dikonfigurasi dinamis|
|Sidecar port|`47821` / `http://127.0.0.1:47821`|
|Vite dev port|`51421`|
|DB path|`AppData\Roaming\com.mlflowstudio.app\app.db`|
|Stateful StepCard exec|Jupyter kernel per session, AST validated, timeout/restart & rollback|
|Stateless script exec|Python subprocess sandbox, timeout 30s, AST validated dulu|
|Python packaging|PyInstaller `--onefile`|
|Design system|Sage green `#3D7A5F`, Sienna, Geist Variable, Tailwind v4 semantic tokens|
|Dark mode variant|Terkunci ke class selector `.dark` via `@custom-variant dark (&:where(.dark, .dark *));` di `App.css`|
|UI Primitives|**Wajib pakai `src/shared/components/ui/` (`Button`, `Card`, `Badge`, `Input`, `Select`, `Modal`)**. Dilarang membuat tombol manual, styling card ad-hoc, atau modal portal/backdrop manual jika primitive sudah tersedia.|
|UI Icons|**Dilarang pakai emoji teks (💡, ✨). Wajib pakai React Icons (`IoBulbSharp` warna `#eab308` untuk bulb)**|
|State frontend|Zustand only|
|Tauri import TS|`@tauri-apps/api/core`|
|Kontrak SettingsPanelHandle|Wajib implementasi `validate(): Promise<boolean>`, `save(): Promise<void>`, dan `onDirtyChange(isDirty)` via `forwardRef` + `useImperativeHandle`|
|Multi-Tab Two-Phase Save|SettingsModal validasi semua panel dirty terlebih dahulu sebelum memanggil save paralel|
|Discard Changes Guard|Modal konfirmasi muncul jika user menutup modal saat salah satu tab berstatus dirty|
|Settings Tabpanel Style|Panel non-aktif wajib menyertakan inline style `display: none` bersama utility `hidden`|
|Settings Sidebar Navigation|Navigasi tab disederhanakan dengan event click tanpa keyboard roving tabindex/arrow keys|
|Frontend Unit Testing|Vitest + React Testing Library + JSDOM (`npm test` / `npm run test:watch`, 22 test suites, 186 passing)|
|Backend Pytest Suite|Pytest di `python-engine/tests/` (281 passing, cutover 2026-10-29)|
|Protokol Eksperimen (`DEC-050`, sinkron Bab III v6)|100 dataset klasifikasi terbuka (numerik/kategorikal/teks + TF-IDF berbatas, LODO terisolasi, penulisan memori dibekukan selama rotasi); 4 tahap berkode (`initial_preprocessing`, `split_data` 80:20 seed 42, `feature_preprocessing` train-only, `model_training` bersama 3 algoritma tetap RF/GB/SVC `try/except`) = 200 pipeline / 600 pelatihan model (100 pasangan token, 300 pasangan kualitas); `evaluation` 4 metrik uji deterministik di luar zona berkode (0 token AI, tanpa `plot_*`); AI `DeepSeek V4.1 Flash`; AST identik + bounded retry maks 5× (`TICK-952`); total token $T$ mencakup perencanaan + kode awal + perbaikan ulang AST + pemeriksaan parameter AI tanpa penjelasan/wawancara/plot (jalur desktop); utama: $\Delta T = T_A - T_M$ & $P$ (median, IQR, Wilcoxon signed-rank berpasangan dua sisi); sekunder: deskriptif $\Delta_m$ pada Accuracy, F1 makro, F1 berbobot, recall makro tanpa ambang noninferioritas; skor gagal tidak diganti nol|

---

## 4. Cara Run & Verify

> **Jangan jalankan project sendiri.** Selesai coding → bilang ke user untuk ngecek.

```bash
# Terminal 1 — Python engine
cd C:\projectCoding\Machine-learning-AI-Generation\python-engine && python main.py

# Terminal 2 — Tauri dev
cd C:\projectCoding\Machine-learning-AI-Generation && npm run tauri dev
```

```bash
# Verify setelah edit
cd C:\projectCoding\Machine-learning-AI-Generation\src-tauri && cargo check
cd C:\projectCoding\Machine-learning-AI-Generation && npx tsc --noEmit
cd C:\projectCoding\Machine-learning-AI-Generation && npm test -- --run
cd C:\projectCoding\Machine-learning-AI-Generation && pytest python-engine/tests
```

---

## 5. Referensi File Obsidian

|Butuh apa|File|
|---|---|
|Struktur file, naming, split triggers|`File_Structure.md`|
|Master Roadmap|`09-Roadmap.md`|
|Phase 0|`Roadmap/Phase-0-Foundation.md`|
|Phase 1|`Roadmap/Phase-1-Ingestion-Profiling.md`|
|Phase 2|`Roadmap/Phase-2-Preprocessing-Engine.md`|
|Phase 3|`Roadmap/Phase-3-Architecture-Refactor.md`|
|Phase 4|`Roadmap/Phase-4-Training-Evaluation.md`|
|Phase 5|`Roadmap/Phase-5-Memory-SelfLearning.md`|
|Phase 6|`Roadmap/Phase-6-MultiProvider-ChatBridge.md`|
|Phase 7|`Roadmap/Phase-7-Polish-Distribution.md`|
|Progress log|`10-Progress-Log.md`|
|Bug & ad-hoc tracker|`11-Bug-Feature-Tracker.md`|
|Coding patterns|`Context/02-Coding-Patterns.md`|
|Troubleshooting gotchas|`Context/03-Troubleshooting.md`|
|Codebase quick reference|`Context/00-Quick-Reference.md`|
|Decision log|`Decisions/00-Decision-Log.md`|
|Visual design system|`DESIGN.md`|

---

## 6. Issue Tracker

GitHub repo: `muhammadRidha-15/Machine-learning-AI-Generation`

Labels: `needs-triage` · `needs-info` · `ready-for-agent` · `ready-for-human` · `wontfix`

Docs: `docs/agents/issue-tracker.md` · `docs/agents/triage-labels.md` · `docs/agents/domain.md`
