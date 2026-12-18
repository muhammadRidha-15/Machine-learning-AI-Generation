# SQLite — Semua Tabel, Kolom, Tipe, dan Contoh Data

Dokumen ini menyalin penjelasan dari percakapan sebelumnya. Contoh nilai bersifat ilustratif, bukan hasil pembacaan baris database aktual. Skema dan perilaku penyimpanan belum diverifikasi ulang saat dokumen ini dibuat.

Database: WAL mode. File di app data dir (Tauri). Penjelasan berikut mencakup **10 tabel** (angka 9 pada pembuka jawaban sebelumnya merupakan salah hitung).

---

## 1. `sessions`

Satu baris = satu workspace/eksperimen ML.

| Kolom | Tipe SQLite | Nullable | Contoh Nilai |
|---|---|---|---|
| `id` | TEXT PK | NO | `"a3f2c1d0-7e14-4b2a-9f3e-123456789abc"` |
| `created_at` | DATETIME | YES | `"2026-11-15 08:30:00"` |
| `dataset_name` | TEXT | NO | `"titanic.csv"` |
| `dataset_path` | TEXT | YES | `"C:/Users/user/Downloads/titanic.csv"` |
| `problem_type` | TEXT | YES | `"classification"` |
| `algorithm` | TEXT | YES | `"random_forest"` |
| `algorithm_mode` | TEXT | YES | `"auto"` |
| `status` | TEXT | NO (default `'active'`) | `"active"` / `"done"` |
| `final_accuracy` | REAL | YES | `0.8742` |
| `export_path` | TEXT | YES | `"C:/Users/user/exports/model.pkl"` |
| `objective_spec` | TEXT | YES *(migration)* | JSON blob `{"target":"Survived","metric":"f1"}` |
| `training_started` | INTEGER | YES *(migration, default 0)* | `0` / `1` |
| `artifacts_invalidated` | INTEGER | NO *(migration, default 0)* | `0` / `1` |

> `objective_spec` = JSON string dari ObjectiveSpec form. `training_started` = boolean latch. `artifacts_invalidated` = flag saat algoritma/parameter berubah setelah training.

---

## 2. `pipeline_steps`

Satu baris = satu step di pipeline (scaling, imputation, training, dst).

| Kolom | Tipe SQLite | Nullable | Contoh Nilai |
|---|---|---|---|
| `id` | TEXT PK | NO | `"step-uuid-001"` |
| `session_id` | TEXT FK → sessions | YES | `"a3f2c1d0-..."` |
| `step_order` | INTEGER | YES | `1`, `2`, `3` |
| `step_type` | TEXT | YES | `"scaling"` / `"imputation"` / `"training"` |
| `step_name` | TEXT | YES | `"Standarisasi Fitur"` |
| `status` | TEXT | NO (default `'pending'`) | `"pending"` / `"approved"` / `"rejected"` / `"done"` |
| `generated_script` | TEXT | YES | Python script lengkap (multi-line string) |
| `execution_output` | TEXT | YES | JSON output eksekusi dari python-engine |
| `user_decision` | TEXT | YES | `"approved"` / `"rejected"` / `null` |
| `decided_at` | DATETIME | YES | `"2026-11-15 09:00:00"` |
| `memory_used` | TEXT | YES | JSON array memory yang dipakai AI saat generate |
| `reason` | TEXT | YES *(migration)* | `"Dataset memiliki outlier signifikan"` |
| `technique_reason` | TEXT | YES *(migration)* | `"RobustScaler tahan terhadap outlier"` |
| `recommended_technique` | TEXT | YES *(migration)* | `"RobustScaler"` |

> `execution_output` **tidak** persisted di DB (menurut penjelasan sebelumnya yang merujuk workspace memory — ini by design; hilang saat reload). `generated_script` = full Python code yang dieksekusi.

---

## 3. `step_parameters`

Parameter UI untuk tiap step (slider, dropdown, dll). Composite PK.

| Kolom | Tipe SQLite | Nullable | Contoh Nilai |
|---|---|---|---|
| `step_id` | TEXT FK → pipeline_steps | NO | `"step-uuid-001"` |
| `param_key` | TEXT | NO | `"n_estimators"` |
| `param_label` | TEXT | NO | `"Jumlah Pohon"` |
| `param_description` | TEXT | NO | `"Banyaknya decision tree dalam random forest"` |
| `param_type` | TEXT | NO | `"integer"` / `"float"` / `"select"` / `"boolean"` |
| `value` | TEXT | NO | `"100"` |
| `default_value` | TEXT | NO | `"100"` |
| `options` | TEXT | YES | JSON array: `["linear","rbf","poly"]` |
| `min_value` | REAL | YES | `10.0` |
| `max_value` | REAL | YES | `500.0` |
| `step_value` | REAL | YES | `10.0` |
| `unit` | TEXT | YES | `"trees"` / `null` |

> Nilai parameter pada `value` dan `default_value` disimpan sebagai TEXT; parsing ke angka dilakukan di aplikasi layer.

---

## 4. `chat_history`

Pesan chat AI ↔ user per sesi.

| Kolom | Tipe SQLite | Nullable | Contoh Nilai |
|---|---|---|---|
| `id` | INTEGER PK AUTOINCREMENT | NO | `1`, `2`, `3` |
| `session_id` | TEXT FK → sessions | YES | `"a3f2c1d0-..."` |
| `created_at` | DATETIME | YES | `"2026-11-15 08:35:00"` |
| `role` | TEXT | NO | `"user"` / `"assistant"` / `"system"` |
| `content` | TEXT | NO | `"Tolong jelaskan kenapa RobustScaler dipilih"` |
| `related_step_id` | TEXT | YES | `"step-uuid-001"` / `null` |
| `provider_used` | TEXT | YES | `"9router"` / `"deepseek"` / `"openai"` |

---

## 5. `ai_config`

Konfigurasi provider AI. 3 baris seed (9router, deepseek, openai); baris legacy `gemini`/`claude` lama dibiarkan sebagai orphan.

| Kolom | Tipe SQLite | Nullable | Contoh Nilai |
|---|---|---|---|
| `id` | INTEGER PK | NO | `1` |
| `provider` | TEXT UNIQUE | YES | `"9router"` / `"deepseek"` / `"openai"` |
| `is_active` | BOOLEAN (INTEGER) | NO (default 0) | `1` (active) / `0` |
| `api_key_hint` | TEXT | YES | `"7abc"` ← 4 char terakhir key |
| `api_key` | TEXT | YES | `"enc:v1:dGhpcyBpcyBhIHRlc3Q..."` ← ilustrasi AES-GCM encrypted |
| `selected_model` | TEXT | YES | `"deepseek-chat"` / `"gpt-4o"` |
| `base_url` | TEXT | YES | `"http://localhost:20128/v1"` / `"https://api.deepseek.com/v1"` / `"https://api.openai.com/v1"` |
| `last_used` | DATETIME | YES | `"2026-11-15 10:00:00"` |
| `total_calls` | INTEGER | NO (default 0) | `142` |

> Format penyimpanan key terenkripsi adalah `enc:v1:<base64(nonce+ciphertext)>`. Key lama (plaintext legacy) auto-migrate ke encrypted saat save berikutnya. Karena adanya pengecualian legacy ini, pernyataan sebelumnya bahwa key di DB “tidak pernah plaintext” tidak berlaku mutlak untuk data lama yang belum disimpan ulang.

---

## 6. `episodic_memory`

Ringkasan eksperimen lengkap per sesi — dipakai AI untuk pembelajaran lintas sesi.

| Kolom | Tipe SQLite | Nullable | Contoh Nilai |
|---|---|---|---|
| `id` | INTEGER PK AUTOINCREMENT | NO | `1` |
| `created_at` | DATETIME | YES | `"2026-11-14 20:00:00"` |
| `session_id` | TEXT FK → sessions CASCADE | YES | `"a3f2c1d0-..."` |
| `dataset_name` | TEXT | NO | `"titanic.csv"` |
| `dataset_hash` | TEXT | YES | `"sha256:a1b2c3d4..."` |
| `dataset_profile` | TEXT | NO | JSON: `{"rows":891,"cols":12,"missing_pct":0.2}` |
| `problem_type` | TEXT | NO | `"classification"` |
| `algorithm` | TEXT | YES | `"random_forest"` |
| `steps_taken` | TEXT | NO | JSON array step yang dijalankan |
| `final_accuracy` | REAL | YES | `0.8742` |
| `final_score_metric` | TEXT | YES | `"f1_weighted"` |
| `user_feedback` | TEXT | YES | `"Model bagus, lanjutkan"` |
| `notes` | TEXT | YES | `"Outlier di Age menyebabkan drop 3%"` |

---

## 7. `procedural_memory`

Script Python yang terbukti berhasil — template reuse oleh AI.

| Kolom | Tipe SQLite | Nullable | Contoh Nilai |
|---|---|---|---|
| `id` | INTEGER PK AUTOINCREMENT | NO | `1` |
| `created_at` | DATETIME | YES | `"2026-11-10 14:00:00"` |
| `step_type` | TEXT | NO | `"scaling"` / `"imputation"` / `"training"` |
| `step_name` | TEXT | YES | `"RobustScaler untuk outlier"` |
| `trigger_condition` | TEXT | NO | `"outlier_ratio > 0.1 AND problem_type = classification"` |
| `dataset_pattern` | TEXT | YES | JSON: `{"has_outliers":true,"num_cols_ratio":0.7}` |
| `python_script` | TEXT | NO | Full Python script (multi-line) |
| `success_count` | INTEGER | NO (default 1) | `7` |
| `avg_improvement` | REAL | YES | `0.034` ← rata-rata delta akurasi |
| `last_used` | DATETIME | NO (default now) | `"2026-11-15 09:00:00"` |
| `is_user_created` | INTEGER | NO (default 0) | `0` / `1` |
| `source_session_id` | TEXT | YES | `"a3f2c1d0-..."` |
| `is_library_validated` | INTEGER | NO (default 0) | `0` / `1` |
| `validation_reasoning` | TEXT | YES | `"Script divalidasi: tidak ada leakage, import aman"` |

---

## 8. `failure_memory`

Error runtime Python — peringatan AI agar tidak mengulangi pola gagal.

| Kolom | Tipe SQLite | Nullable | Contoh Nilai |
|---|---|---|---|
| `id` | INTEGER PK AUTOINCREMENT | NO | `1` |
| `created_at` | DATETIME | YES | `"2026-11-13 11:00:00"` |
| `session_id` | TEXT FK → sessions SET NULL | YES | `"a3f2c1d0-..."` / `null` |
| `step_type` | TEXT | NO | `"imputation"` |
| `trigger_condition` | TEXT | YES | `"high_missing_ratio AND categorical_cols"` |
| `failed_script` | TEXT | NO | Python script yang gagal |
| `error_type` | TEXT | NO | `"ValueError"` / `"ImportError"` |
| `error_message` | TEXT | NO | `"Input contains NaN, infinity or too large"` |
| `resolution` | TEXT | YES | `"Tambahkan SimpleImputer sebelum scaling"` |
| `dataset_profile` | TEXT | YES | JSON profil dataset saat error |
| `occurrence_count` | INTEGER | NO (default 1) | `3` |

---

## 9. `prompt_patches`

Draft perubahan system prompt oleh AI — butuh approval user (HITL).

| Kolom | Tipe SQLite | Nullable | Contoh Nilai |
|---|---|---|---|
| `id` | INTEGER PK AUTOINCREMENT | NO | `1` |
| `created_at` | DATETIME | YES | `"2026-11-15 10:30:00"` |
| `target_file` | TEXT | NO | `"src-tauri/resources/prompts/planning.md"` |
| `patch_type` | TEXT | NO | `"append"` / `"replace"` / `"insert"` |
| `reasoning` | TEXT | NO | `"Tambahkan instruksi untuk dataset imbalanced"` |
| `original_snippet` | TEXT | YES | Potongan teks asli yang akan diubah |
| `proposed_snippet` | TEXT | NO | Teks pengganti yang diusulkan |
| `status` | TEXT | NO (default `'pending'`) | `"pending"` / `"approved"` / `"rejected"` |
| `reviewed_at` | DATETIME | YES | `"2026-11-15 11:00:00"` / `null` |

---

## 10. `chat_context_memory`

Preferensi user yang diekstrak dari chat — Mem0-like, lintas sesi.

| Kolom | Tipe SQLite | Nullable | Contoh Nilai |
|---|---|---|---|
| `id` | INTEGER PK AUTOINCREMENT | NO | `1` |
| `created_at` | DATETIME | YES | `"2026-11-01 09:00:00"` |
| `updated_at` | DATETIME | YES | `"2026-11-15 08:00:00"` |
| `context_type` | TEXT | NO | `"preference"` / `"constraint"` / `"domain_knowledge"` |
| `context_key` | TEXT UNIQUE | NO | `"preferred_scaler"` |
| `context_value` | TEXT | NO | `"RobustScaler karena sering pakai data medis"` |
| `relevance_score` | REAL | NO (default 1.0) | `0.85` ← decay seiring waktu |
| `session_id` | TEXT | YES | `"a3f2c1d0-..."` ← sesi asal konteks ini diekstrak |

---

## Indexes

```text
idx_steps_session            → pipeline_steps(session_id)
idx_chat_session             → chat_history(session_id)
idx_episodic_problem_type    → episodic_memory(problem_type)
idx_episodic_hash             → episodic_memory(dataset_hash)
idx_procedural_step_type      → procedural_memory(step_type)
idx_procedural_user_created   → procedural_memory(is_user_created)
idx_procedural_library        → procedural_memory(is_library_validated)
idx_failure_step_error       → failure_memory(step_type, error_type)
idx_chat_context_type        → chat_context_memory(context_type)
idx_chat_context_key         → chat_context_memory(context_key)
```

---

## Catatan Penting

- Menurut penjelasan sebelumnya, `execution_output` di `pipeline_steps` **tidak** persisted — by design, hilang saat reload. Keberadaan kolom dan pemakaiannya oleh aplikasi perlu dibedakan; perilaku ini belum diverifikasi ulang dalam penyalinan dokumen ini.
- Format penyimpanan API key terenkripsi di disk adalah `enc:v1:<base64>`; plaintext tersedia di memory setelah decrypt. Data plaintext legacy dapat masih ada sampai save berikutnya, sebagaimana pengecualian pada bagian `ai_config`.
- Kolom `objective_spec`, `training_started`, `artifacts_invalidated`, `reason`, `technique_reason`, `recommended_technique` dijelaskan sebagai **migration columns** — ditambah via `ALTER TABLE` saat DB lama dibuka, bukan ada di `CREATE TABLE` awal.
