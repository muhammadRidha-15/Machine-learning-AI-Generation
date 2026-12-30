# TICK-933 — Skema dan Migrasi Experience Memory

**Status:** ✅ Done — implementasi di commit `7ab1ee5`. `cargo test --lib` dan `cargo check` lulus menurut konfirmasi pengguna.
**Prioritas:** High  
**Domain:** Rust DB / SQLite  
**Tanggal dibuat:** 2026-11-25  
**Dependency:** tidak ada

> Perubahan keputusan pengguna 2026-11-25: database `app.db` lama beserta WAL/SHM dihapus; skema Experience dibuat untuk database baru, tanpa migrasi TICK-933 bagi database lama. Kriteria migrasi dan pelestarian baris lama di bawah tidak lagi berlaku untuk tiket ini. Folder proyek dan artefak tidak dihapus.

## Tujuan

Menyediakan fondasi persistensi untuk template per step, provenance eksekusi, token, dan record evaluasi. Ticket ini hanya menambah skema baru; belum ada perilaku baru.

## Ruang Lingkup

- Tabel `pipeline_templates`:
  - `id`, `step_type`, `version`, `status` (`draft`/`active`/`superseded`), `code_template`, `params_schema`, `capabilities`, `fingerprint`, `created_at`, `activated_at`.
  - Unik pada (`step_type`, `version`).
  - Isi template tidak boleh diubah lewat UPDATE; versi baru dibuat dengan INSERT.
- Tabel `experience_evaluations` append-only:
  - Identitas: `origin` (`interactive`/`seed`/`benchmark`), `arm` (`ai_only`/`memory_fallback`/NULL), `dataset_fp`, `dataset_name`, `problem_type`, `candidate_id`.
  - Template: `template_id`, `template_version`, `render_mode`, `fallback_used`, `fallback_reason`.
  - Protokol: `feature_version`, `split_kind`, `test_size_bucket`, `cv_folds`, `seed`, `metric_name`, `metric_direction`.
  - Hasil: `cv_score`, `test_score`, `status`.
  - Token: `token_input`, `token_output`, `llm_calls`, `token_explain_input`, `token_explain_output`, `explain_calls`.
  - `created_at`.
- Kolom provenance pada `pipeline_steps`: `render_mode`, `template_id`, `template_version`, `fallback_used`, `fallback_reason`, `token_input`, `token_output`, `llm_calls`.
- Index minimal:
  - `pipeline_templates(step_type, status)`.
  - `experience_evaluations(dataset_fp, arm)`.
  - `experience_evaluations(template_id, template_version)`.
- Skema awal di `src-tauri/src/db/schema.rs`; pembukaan ulang database baru tetap didukung.

## Di Luar Ruang Lingkup

- CRUD template, renderer, retrieval, dan pemilihan template.
- Penulisan record evaluasi.
- Perubahan UI.
- Rename kolom lama.

## Acceptance Criteria

1. Database baru dapat dibuka ulang tanpa kehilangan data.
2. Tabel dan index baru ada setelah `Database::open`.
3. Provenance yang tidak diisi bernilai `NULL`.
4. `pipeline_templates` menolak duplikasi (`step_type`, `version`).
5. Tidak ada UPDATE/DELETE pada `experience_evaluations` di jalur kode mana pun.
6. `cargo test` memuat tes pembukaan ulang dan round-trip kolom baru.

## Catatan Teknis

- Jangan menambah alat migrasi baru; database lama dihapus sesuai keputusan pengguna.
- Jangan memakai ulang `episodic_memory` atau `procedural_memory` untuk record eksperimen.
- `experience_evaluations` menyimpan angka hasil pengukuran; `procedural_memory.avg_improvement` tetap bukan sumber kebenaran.
- Konteks desain: [[Memory/03-Memory-System]] §Experience Memory, DEC-048.

## Batas konfigurasi parameter

- Skema `params_schema` menyimpan metadata template; TICK-933 tidak membuat UI atau mengubah hyperparameter secara langsung.
- Rencana TICK-934 menghapus panel parameter dari UI, dengan data parameter dan kode step tetap dipertahankan. Perubahan tersebut belum diterapkan pada HEAD.
- Implementasi sebelumnya dibatalkan; skema dan tes kini diterapkan kembali secara lokal. Immutability template dan append-only evaluasi dijaga oleh jalur kode tiket berikutnya, bukan trigger SQLite.
