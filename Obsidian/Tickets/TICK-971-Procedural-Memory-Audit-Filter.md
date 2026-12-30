# TICK-971 — Audit & Filter Procedural Memory dan `pipeline_templates` (Tanpa Backfill Otomatis)

**Status:** Planned
**Prioritas:** High
**Domain:** AI Memory / Procedural Memory / Templates / DB Schema
**Tanggal dibuat:** 2026-12-27
**Dependency:** Tidak ada untuk filter awal. Promosi memori dan template ditahan sampai [[TICK-969-Test-Set-Integrity-Dan-Metrik-Terpercaya]] dan [[TICK-970-Enforcement-Leakage-Kandidat]] selesai.

## Tujuan

Memastikan hanya script/template berstatus audit `verified` yang diinjeksikan/dirender, dengan jejak audit; semua data verified lama diturunkan menjadi `unverified` tanpa backfill otomatis. Filter dikerjakan lebih awal tanpa menunggu TICK-969; promosi memori dan template ditahan sampai TICK-969 dan TICK-970 selesai.

## Jalur Aktif UI (Acuan Wajib)

Memory diinjeksikan saat persiapan prompt `cmd_run_step`: `execution.rs:1177-1240` `run_step_core` → `prepare_phase` → `render_step_prompt_with_memory` (`execution.rs:615`) → `retrieve_relevant_memories` (`src-tauri/src/ai/memory/memory_retriever.rs:20-38`). Template dipakai `generation::try_template` (`execution.rs:496`; `generation.rs:15-103`) → `retrieve_step_template` (`ai/memory/template_retrieval.rs:17-32`) → `db/memory/templates.rs:42-70` (`status = 'active'`).

Promosi memori/template terjadi saat finalisasi otomatis: `execution.rs:1088` `finalize_current_session` → `evaluation_service.rs:232-262` (procedural) dan `:275-287` (`promote_eligible_session_candidates`). `trainer.py`/`trainer_cv.py`/`trainer_diagnostics.py` tidak terlibat jalur ini.

## Masalah

- `memory_retriever.rs:29-38` mengambil procedural memory tanpa filter audit.
- `db/memory/procedural.rs:85-118` query tidak memfilter audit/verified.
- `db/schema.rs:200-215` tabel procedural tanpa kolom audit; `pipeline_templates` (`schema.rs:121-133`) tidak punya kolom audit/verified.
- `db/memory/templates.rs:42-70` retrieval template hanya `status = 'active'` tanpa status audit; `template_retrieval.rs:17-32` tidak memeriksa audit.
- `evaluation_service.rs:232-262` menulis procedural saat verified tanpa provenance audit.

## Bukti

| File:baris | Bukti |
| --- | --- |
| `src-tauri/src/ai/memory/memory_retriever.rs:29-38` | Retrieval procedural tanpa filter audit. |
| `src-tauri/src/db/memory/procedural.rs:85-118` | Query procedural tanpa filter audit. |
| `src-tauri/src/db/schema.rs:200-215` | Skema procedural tanpa kolom audit. |
| `src-tauri/src/db/schema.rs:121-133` | `pipeline_templates` tanpa kolom audit. |
| `src-tauri/src/db/memory/templates.rs:42-70` | Retrieval template hanya `status = 'active'`. |
| `src-tauri/src/workspace/evaluation_service.rs:232-262` | Upsert procedural tanpa provenance audit. |

Status verifikasi: **TERBUKTI**.

## Dampak

- Script/template dari model yang lolos palsu atau belum direview tersuntik ke prompt/dirender di sesi berikutnya.
- Tidak bisa membedakan memori/template tervalidasi vs eksperimental.

## Ruang Lingkup

1. Tambahkan kolom audit aditif (migrasi SQLite aman) pada `procedural_memory` **dan** `pipeline_templates`: `audit_status` (`unverified`/`verified`/`rejected`), `verified_at`, provenance (`source_evaluation_id`/ringkasan).
2. **Semua data verified lama** (procedural memory `is_library_validated = 1`/status verified lama dan `pipeline_templates` active/verified lama) dimigrasikan menjadi `unverified`. **Tanpa backfill otomatis.**
3. Filter dikerjakan lebih awal (tidak menunggu TICK-969):
   - `memory_retriever.rs` dan `procedural.rs` hanya mengambil `audit_status = 'verified'` (policy user custom eksplisit bila ada).
   - `db/memory/templates.rs` retrieval dan `template_retrieval.rs` hanya memakai template `status = 'active' AND audit_status = 'verified'`.
4. Promosi baru (procedural dan template) **ditahan/dinonaktifkan** sampai TICK-969 dan TICK-970 selesai: `evaluation_service.rs`/`step_catalog_service.rs` tidak menandai `verified` dan tidak mempromosikan template/procedural baru selama metrik terpercaya di luar kernel dan penanganan leakage belum selesai; tulis sebagai `unverified` atau skip promosi.
5. Setelah TICK-969 dan TICK-970 selesai, jalur verified baru mengisi audit + provenance.
6. Tes: unverified tidak muncul di retrieval/render; migrasi menurunkan data lama; promosi ditahan.

## Di Luar Ruang Lingkup

- Mengubah format prompt injeksi memori.
- Menghapus fitur self-learning (path patch di TICK-975).
- UI manajemen memori.

## Rancangan Solusi & File Diubah

- `src-tauri/src/db/schema.rs` — migrasi aditif kolom audit untuk `procedural_memory` dan `pipeline_templates` + UPDATE data lama → `unverified`.
- `src-tauri/src/db/memory/procedural.rs` — insert/update/query dengan status audit.
- `src-tauri/src/db/memory/templates.rs` + `src-tauri/src/ai/memory/template_retrieval.rs` — filter `audit_status='verified'`.
- `src-tauri/src/ai/memory/memory_retriever.rs` — filter audit.
- `src-tauri/src/workspace/evaluation_service.rs` + `step_catalog_service.rs` — tahan promosi memori dan template sampai TICK-969/970; set provenance.
- `src-tauri/src/ai/memory/self_learning.rs` / `commands/memory.rs` — status audit sesuai sumber.
- Tes: `db/memory` tes, `evaluation_service/tests.rs`, `memory_retriever` tes, `template_retrieval`/`templates` tes, tes E2E `cmd_run_step` prompt assembly.

## Acceptance Criteria (Teruji Otomatis)

1. **Tes end-to-end jalur aktif (`cmd_run_step` prepare → prompt):** procedural memory `unverified`/`rejected` tidak masuk prompt; hanya `verified` masuk.
2. **Tes end-to-end jalur aktif (`try_template`):** template `unverified` tidak dirender/dipilih; template `verified` aktif tetap dirender.
3. Migrasi DB dari skema lama menurunkan semua data verified lama (procedural dan template) menjadi `unverified` tanpa backfill otomatis.
4. Filter berjalan tanpa menunggu TICK-969 (tes lulus dengan skema/state saat ini).
5. Promosi memori dan template ditahan sampai TICK-969 dan TICK-970 selesai: finalisasi/evaluasi tidak menandai verified dan tidak mempromosikan procedural/template baru (tes assert tidak ada penambahan verified).
6. `cargo test --lib` lulus.

## Test yang Harus Ditambahkan

- Tes DB: migrasi skema lama → kolom audit ada, baris lama `unverified`; insert unverified/verified/rejected; query filter.
- Tes E2E prompt assembly `cmd_run_step`: campur verified + unverified → hanya verified di prompt.
- Tes retrieval template: active+unverified → NoMatch/Incompatible (bukan Match); active+verified → Match.
- Tes finalisasi: promosi memori dan template ditahan sampai TICK-969/970; tidak menulis verified.

## Risiko, Pengaruh Data Lama, Rollback

- **Risiko:** semua memori/template lama berhenti terpakai sampai diverifikasi manual; disengaja (fail-closed).
- **Data lama:** kolom aditif + UPDATE status ke `unverified`; tidak ada drop tabel. Rollback kode tetap bisa membaca kolom ekstra.
- **Rollback:** revert filter/promotion hold; status audit tetap tersimpan.

## Ketergantungan & Ukuran

- Dependency: tidak ada untuk filter awal. Promosi memori dan template ditahan sampai TICK-969 + TICK-970 selesai.
- Ukuran: **M** (migrasi DB + query/retrieval Rust + tes E2E prompt).
