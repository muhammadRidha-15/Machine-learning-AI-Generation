# TICK-953 — Dynamic Step Catalog, 4 Jangkar & 3 Zona Fase (`Constrained Dynamic Orchestration`)

**Status:** ✅ Selesai di commit `d8bbe3c` (2026-12-11) — audit dua-sumbu (`Standards` + `Spec`) dan seluruh perbaikan ditutup; `cargo check` bersih, `cargo test --lib` 300 lulus, `tsc --noEmit` bersih, Vitest 51 file / 419 tes lulus; verifikasi desktop opsional untuk `Settings → Memory` & `CustomStepModal`.  
**Prioritas:** High  
**Domain:** Rust Workspace / SQLite / AI Prompt Engine / Pipeline UI  
**Tanggal dibuat:** 2026-12-11  
**Dependency:** [[TICK-934-Step-Parameter-Contract]], [[TICK-937-Per-Step-Template-Fallback]], [[TICK-944-Text-Column-Detection]]. Keputusan arsitektur: [[Decisions/00-Decision-Log|DEC-051]]. Terkait `ADHOC-027`.

## Tujuan

Mengganti daftar `step_type` hardcoded yang tersebar di 5 file dan 12 angka rank kaku dengan **satu katalog step terpusat (`step_catalog`)**, **4 jangkar wajib**, dan **3 zona fase semantik (`phase`)**. AI dapat merancang urutan StepCard secara fleksibel (termasuk membuat jenis step baru bila dataset membutuhkannya), sambil **tetap memprioritaskan `step_type` kanonik dari katalog** agar Experience Memory/template tetap *hit*, **menjamin anti-leakage secara deterministik**, dan **mencegah polusi menu** lewat gerbang *promote-after-success*.

## Latar Masalah

1. Saat ini definisi `step_type` tersebar di `pipeline_semantics.rs`, `prompt_engine.rs`, `step_parameters.rs`, `plan-pipeline-steps.system.md`, dan `src/types/index.ts`, dengan nama yang tumpang tindih (`imputation` vs `missing_values`, `drop_columns` vs `drop_irrelevant`, `clean_text` vs `text_cleaning`).
2. `template_retrieval.rs` mencocokkan template dengan *exact match* pada `step_type`; variasi nama atau step baru yang dibuat liar merusak *hit rate* Experience Memory dan penghematan token.
3. Jika dataset membutuhkan langkah baru di luar daftar hardcoded (mis. pembersihan domain khusus atau teks), planner cenderung ragu membuatnya atau tidak memiliki penempatan zona yang jelas.
4. `validate_pipeline_order` di `pipeline_semantics.rs` belum aktif menegakkan urutan hasil planner Step A/B (bahkan contoh JSON di `plan-pipeline-steps.system.md` masih menaruh `imputation` sebelum `split_data`).

## Ruang Lingkup

### 1. Satu Katalog Step Terpusat (`step_catalog`)
- Buat modul registry terpusat di Rust (mis. `src-tauri/src/workspace/step_catalog.rs`) yang menggabungkan:
  - **Built-in canonical entries:** `load_data`, `drop_columns`, `split_data`, `imputation`, `encoding`, `outlier_removal`, `feature_engineering`, `feature_selection`, `dimensionality_reduction`, `scaling`, `class_balancing`, `train_test_data`, `training`, `model_comparison`, `evaluation`, serta plot evaluasi klasifikasi (`plot_confusion_matrix`, `plot_roc_curve`, `plot_feature_importance`). *(Step teks `text_cleaning` & `text_vectorization` didaftarkan pada [[TICK-945-Text-Step-Types]].)*
  - **Alias kompatibilitas mundur (canonicalization):** peta alias deterministik untuk nama lama (`missing_values`/`missing_numeric`/`missing_categorical` → `imputation`, `drop_irrelevant` → `drop_columns`, `categorical_encoding` → `encoding`, `scaling_normalization` → `scaling`, `outlier`/`outlier_handling` → `outlier_removal`, `data_splitting` → `split_data`, `train_test_split`/`data_splitting_leakage` → `train_test_data`, `model_training` → `training`, `model_evaluation` → `evaluation`, `clean_text` → `text_cleaning`) agar arsip `.mlflow` lama dan template lama tetap terbaca dan terpetakan ke satu slug kanonik.
  - **Tabel SQLite dinamis global (`custom_step_catalog`) & katalog lokal sesi (`session_step_catalog`):** migrasi aditif idempoten di `src-tauri/src/db/schema.rs` & `connection.rs`:
    - `custom_step_catalog` (global lintas sesi, hanya berisi entri yang sudah lolos gerbang kualitas & dikonfirmasi user):
      - `step_type TEXT PRIMARY KEY` (slug `snake_case` unik, divalidasi regex `^[a-z][a-z0-9_]{1,48}$`)
      - `display_name TEXT NOT NULL`
      - `phase TEXT NOT NULL CHECK (phase IN ('pre_split', 'post_split_feature', 'post_training'))`
      - `description TEXT NOT NULL` (ringkas 1 kalimat)
      - `default_technique TEXT`
      - `status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived'))`
      - `usage_count INTEGER NOT NULL DEFAULT 1`
      - `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL`
    - `session_step_catalog` (terikat `session_id REFERENCES sessions(id) ON DELETE CASCADE`, menyimpan definisi step `candidate` yang dibuat AI di sesi ini sebelum dipromosikan atau diverifikasi, serta salinan metadata step non-builtin yang dipakai sesi agar tetap terbaca mandiri):
      - `session_id TEXT NOT NULL`, `step_type TEXT NOT NULL`, `display_name TEXT NOT NULL`, `phase TEXT NOT NULL`, `description TEXT NOT NULL`, `default_technique TEXT`, `origin TEXT NOT NULL DEFAULT 'candidate' CHECK (origin IN ('candidate', 'promoted_snapshot'))`, `PRIMARY KEY (session_id, step_type)`

### 2. 4 Jangkar Wajib & 3 Zona Fase (`pipeline_semantics.rs` & `planning.rs`)
- **4 Jangkar Wajib:**
  1. `load_data` (selalu indeks 0)
  2. `split_data` (batas zona stateless vs stateful)
  3. `training` *(single)* atau `model_comparison` *(multi)*
  4. `evaluation` *(diikuti plot evaluasi klasifikasi dari `task_registry`)*
  *(Jembatan `train_test_data` tetap dipastikan tepat sebelum `training`/`model_comparison` selama kontrak skrip runtime membutuhkannya.)*
- **3 Zona Semantik (`StepPhase`):**
  - `pre_split`: transformasi stateless baris-per-baris (ditempatkan setelah `load_data`, sebelum `split_data`).
  - `post_split_feature`: transformasi stateful yang wajib `fit` hanya pada `split_set == 'train'` (ditempatkan setelah `split_data`, sebelum `train_test_data`/`training`).
  - `post_training`: evaluasi, diagnostik, dan visualisasi model (setelah `training`/`model_comparison`).
- Perbarui `prepare_pipeline` di `src-tauri/src/commands/pipeline/planning.rs`:
  - Kanonisasi `step_type` hasil AI lewat peta alias `step_catalog`.
  - Pastikan setiap step menempati zona yang sah terhadap 4 jangkar (menegakkan anti-leakage secara deterministik; jika AI menaruh step `post_split_feature` sebelum `split_data`, pindahkan otomatis ke zona `post_split_feature` dan catat peringatan diagnostik).
  - Step baru di luar katalog wajib menyertakan `phase`; bila `phase` hilang atau tidak valid, fallback aman ke `post_split_feature` (tidak pernah diam-diam menaruh transformasi tak dikenal sebelum `split_data`).

### 3. Prompt Orkestrasi *Reuse-First* (`ai-reference/prompts/pipeline/`)
- Tambahkan placeholder `{{step_catalog_index}}` pada `plan-pipeline-steps.user.md` yang diisi Rust secara ringkas (format padat 1 baris per entri: `step_type | phase | deskripsi singkat`, menjaga anggaran token tetap hemat).
- Perbarui `plan-pipeline-steps.system.md`:
  - **Aturan 1 (*Reuse-First*):** WAJIB memilih `step_type` dari `{{step_catalog_index}}` apabila semantiknya sudah tercakup, agar template Experience Memory dapat digunakan ulang.
  - **Aturan 2 (*Controlled New Step*):** hanya boleh membuat `step_type` baru (`snake_case`) bila benar-benar belum ada di indeks katalog, dengan menyertakan field opsional `phase` (`pre_split` | `post_split_feature` | `post_training`) dan `catalog_description` (1 kalimat).
  - Perbaiki contoh JSON `plan-pipeline-steps.system.md` agar `imputation` berada **setelah** `split_data` (konsisten dengan aturan anti-leakage).
- Selaraskan `prompt_engine.rs` (`read_preprocessing_guide`) dan `step_parameters.rs` agar membaca slug kanonik (termasuk fallback aman `preprocessing-guide.md` & `ParameterPolicy::Optional` untuk step baru di luar built-in).

### 4. Gerbang Promosi Pasca-Evaluasi & Manajemen Katalog di Settings → Memory
- Step baru buatan AI awalnya disimpan di **`session_step_catalog` (`origin = 'candidate'`)** — **tidak** langsung ditulis ke `custom_step_catalog` global saat planning maupun saat *Approve* step preprocessing di tengah pipeline (karena kualitas model akhir belum diketahui).
- **Promosi terintegrasi dengan validasi & penyimpanan memori (`cmd_finalize_session`):** saat sesi difinalisasi/disimpan ke memori (setelah evaluasi & validasi memori berjalan), backend otomatis memeriksa setiap `candidate` di `session_step_catalog` yang step-nya berstatus `approved` & `success` menggunakan gerbang kualitas (*fail-closed*):
  1. Step lolos validasi AST (`POST /validate`) dan eksekusi sukses di kernel,
  2. Pipeline mencapai tahap **`evaluation` dengan skor uji valid yang melampaui *majority-class baseline*** pada metrik yang cocok (selaras `DEC-051` & [[TICK-939-Experience-Evaluation-Records]]), dan
  3. Bukan mode `FrozenBenchmark` serta lolos validasi slug & anti-duplikat/alias.
  Jika lolos, kandidat langsung dipromosikan berbarengan ke `custom_step_catalog` global; jika belum lolos, kandidat tetap aman di `session_step_catalog` tanpa menggagalkan finalisasi sesi. Command `cmd_promote_session_catalog_step` juga tetap tersedia untuk promosi eksplisit satuan.
- **Daftar Katalog & Tombol Arsipkan di `Settings → Memory`:** tampilkan daftar katalog step (`cmd_list_step_catalog`) di panel `Settings → Memory` (`StepCatalogSection.tsx` di dalam `MemorySettingsSection.tsx`) beserta badge `phase` dan asal (`Bawaan` / `Kustom` / `Kandidat Sesi`), serta tombol **`Arsipkan`** pada entri kustom aktif (`cmd_archive_step_catalog_entry` → `status = 'archived'`) agar entri yang tidak berguna tidak lagi muncul di `{{step_catalog_index}}` maupun menu sisip step tanpa merusak arsip `.mlflow` lama.
- Tambahkan command Tauri tipis `cmd_list_step_catalog` (terdaftar di `commands/registry.rs`, dipanggil lewat `src/shared/utils/tauri.ts`) untuk menyuplai daftar step kanonik (`builtin` + `custom_step_catalog` aktif + `session_step_catalog` sesi aktif) ke menu sisip step & Settings → Memory tanpa hardcode ulang.
- Di `src/types/index.ts`, ubah `StepType` agar mendukung slug built-in kanonik + ekstensi string katalog (`BuiltInStepType | (string & {})`) tanpa memecahkan `STEP_TECHNIQUES` dan `PLOT_STEP_TYPES`.

### 5. Persistensi Save File `.mlflow` (Portabilitas Sesi & Backward Compatibility)
- Pastikan step `candidate` yang **belum dipromosikan atau belum diverifikasi** tetap bertahan penuh ketika proyek disimpan dan dilanjutkan kemudian (termasuk jika file `.mlflow` dibuka di sesi baru atau mesin lain):
  - **`src-tauri/src/models/project.rs`:** tambahkan field aditif opsional pada `ProjectSession`:
    `#[serde(default, skip_serializing_if = "Vec::is_empty")] pub session_step_catalog: Vec<ProjectSessionCatalogStep>`
    (tanpa menaikkan `PROJECT_SCHEMA_VERSION`, mengikuti pola `dataset_access_mode` pada `TICK-932`).
  - **Saat Simpan (`cmd_export_project` / `src-tauri/src/workspace/project_archive.rs` / `commands/pipeline/export.rs`):** sertakan seluruh entri `session_step_catalog` sesi aktif (plus snapshot definisi step `custom_step_catalog` apa pun yang direferensikan `steps` proyek ini) ke `project.json` di dalam arsip `.mlflow`.
  - **Saat Buka (`cmd_import_project` / `src-tauri/src/workspace/project_import.rs` / `db/sessions.rs`):** pulihkan `session_step_catalog` dari `project.json` ke tabel `session_step_catalog` milik `session_id` hasil impor — **JANGAN** otomatis mempromosikannya ke `custom_step_catalog` global saat buka file! Dengan begitu:
    - StepCard dengan ID baru tetap terbaca lengkap (nama, `phase`, deskripsi, aturan anti-leakage, dan replay kernel sukses).
    - Jika user menyimpan proyek di tengah preprocessing lalu melanjutkan esok hari sampai `evaluation`, kandidat tersebut tetap muncul untuk ditinjau & dikonfirmasi promosinya setelah evaluasi selesai.
    - Membuka `.mlflow` lama tanpa `session_step_catalog` tetap sukses dengan daftar kosong (`#[serde(default)]`).

### 6. Kontrak *Frozen Catalog* untuk Benchmark (`DEC-050`)
- Tambahkan flag/opsi kontekstual (mis. `CatalogMode::Interactive` vs `CatalogMode::FrozenBenchmark`) sehingga saat harness `experience_bench` (`TICK-940`) berjalan, katalog bersifat **read-only / beku**: tidak memuat promosi baru dan tidak mempromosikan `candidate` ke katalog global.

## Di Luar Ruang Lingkup

- Penambahan guide khusus teks `text_cleaning` & `text_vectorization` (dikerjakan di [[TICK-945-Text-Step-Types]]).
- Panduan grafik diagnostik inline & galeri tab Graphics (dikerjakan di [[TICK-954-Inline-Preprocessing-Diagnostic-Plots]]).
- Perubahan protokol eksperimen `DEC-050` atau harness `TICK-940`.
- Penghapusan alur Review Privasi Kolom (`TICK-932`) atau Objective Interview.

## Acceptance Criteria

1. `step_catalog` menjadi satu sumber kanonik untuk daftar step, `phase`, dan alias kompatibilitas mundur; seluruh alias lama terpetakan deterministik tanpa merusak `.mlflow` / tes eksisting.
2. Prompt Step A (`plan-pipeline-steps.user.md`) menerima `{{step_catalog_index}}` ringkas dari `step_catalog` (built-in + promoted) dan menyuruh AI mengutamakan reuse sebelum membuat `step_type` baru.
3. Pipeline hasil planning selalu menegakkan 4 jangkar (`load_data` di indeks 0, `split_data`, `training`/`model_comparison`, `evaluation` + plot) dan 3 zona fase; step `post_split_feature` (dan step baru tanpa `phase`) tidak pernah berakhir sebelum `split_data`.
4. Step baru buatan AI tersimpan di `session_step_catalog` (`candidate`) dan **tidak** masuk `custom_step_catalog` global saat planning maupun saat *Approve* di tengah pipeline; promosi ke `custom_step_catalog` global berjalan otomatis secara fail-closed saat validasi & penyimpanan memori (`cmd_finalize_session`) — atau melalui `cmd_promote_session_catalog_step` — hanya setelah lolos AST, eksekusi sukses, dan `evaluation` menghasilkan skor uji valid di atas *majority-class baseline* pada metrik yang cocok (dengan validasi slug & anti-duplikat), serta mendukung status `archived`.
5. **Round-trip save/load `.mlflow`:** menyimpan proyek yang memuat step `candidate` (belum dipromosikan/diverifikasi) lalu membukanya kembali (termasuk pada DB baru/mesin lain) memulihkan definisi step ke `session_step_catalog` sesi baru sehingga StepCard, urutan fase, dan replay tetap utuh **tanpa** mencemari `custom_step_catalog` global; arsip `.mlflow` lama tanpa `session_step_catalog` tetap dapat dibuka tanpa error.
6. `CatalogMode::FrozenBenchmark` menolak promosi baru, tidak menulis `session_step_catalog`, dan hanya membaca katalog beku built-in.
7. Menu sisip step UI (`CustomStepModal`) menerima daftar katalog melalui `cmd_list_step_catalog`, dan panel `Settings → Memory` (`StepCatalogSection.tsx`) menampilkan daftar katalog step beserta tombol `Arsipkan` untuk entri kustom aktif; TypeScript (`tsc --noEmit`), Vitest, dan `cargo test --lib` lulus.
8. Template retrieval (`TICK-938`) dan fallback per step (`TICK-937`) tetap bekerja mulus: step kanonik mencari template, step baru jatuh ke AI dengan `fallback_reason = no_match`.

## Catatan Teknis

- Titik utama: `src-tauri/src/workspace/pipeline_semantics.rs`, `src-tauri/src/workspace/project_archive.rs`, `src-tauri/src/workspace/project_import.rs`, `src-tauri/src/models/project.rs`, `src-tauri/src/commands/pipeline/{planning,decisions,export}.rs`, `src-tauri/src/ai/engine/prompt_engine.rs`, `src-tauri/src/models/step_parameters.rs`, `src-tauri/src/db/{schema,connection,sessions}.rs`, `ai-reference/prompts/pipeline/plan-pipeline-steps.{system,user}.md`, `src/types/index.ts`.
- Ikuti `File_Structure.md`: buat `src-tauri/src/workspace/step_catalog.rs` untuk registry + phase ordering, dan `src-tauri/src/db/step_catalog.rs` untuk query SQLite tabel `custom_step_catalog` & `session_step_catalog`.
- Pastikan tidak ada duplikasi konsep dengan `procedural_memory` / `LibraryStep`: `custom_step_catalog` & `session_step_catalog` menyimpan **definisi jenis step** (`step_type`, `phase`, deskripsi), bukan skrip atau template eksekusi (skrip/template tetap di `pipeline_templates` / `procedural_memory`).
