# TICK-975 — Perbaiki Path Patch Prompt Self-Learning & Tolak Approval Tanpa File Target

**Status:** Planned
**Prioritas:** Medium
**Domain:** AI Memory / Self-Learning / Prompt Patch
**Tanggal dibuat:** 2026-12-27
**Dependency:** [[TICK-971-Procedural-Memory-Audit-Filter]] (koordinasi file memory; boleh dikerjakan paralel dengan TICK-972/973/974).

## Tujuan

Memperbaiki self-learning agar menulis patch ke file prompt yang benar, dan menolak/menggagalkan approval bila file target tidak ada (tidak menandai approved diam-diam).

## Masalah

- `src-tauri/src/ai/memory/self_learning.rs:110` membentuk path `ai-reference/prompts/run-step-{step_type}.system.md`, padahal prompt aktual berada di `ai-reference/prompts/pipeline/run-step.system.md` (dan guide per-step di `ai-reference/preprocessing/`). Path hampir selalu tidak ada.
- `src-tauri/src/commands/memory.rs:94-110` hanya menulis file bila `target_file_path.exists()`; `review_prompt_patch` dipanggil di luar blok `if approved` dan tetap menandai approved meski file target tidak ada/tidak ditulis.

## Bukti

| File:baris | Bukti |
| --- | --- |
| `src-tauri/src/ai/memory/self_learning.rs:110` | Path `ai-reference/prompts/run-step-{step_type}.system.md` (salah lokasi). |
| `src-tauri/src/commands/memory.rs:94-110` | Tulis hanya jika `exists()`; `review_prompt_patch` tetap dipanggil dan menandai approved. |

Status verifikasi: **TERBUKTI**.

## Dampak

- Fitur self-learning prompt patch tidak pernah memperbarui prompt; patch "approved" palsu tercatat di DB.
- User mengira perbaikan prompt diterapkan padahal tidak ada file berubah.

## Ruang Lingkup

1. Pemetaan target eksplisit:
   - Step umum → `ai-reference/prompts/pipeline/run-step.system.md` (atau guide domain sesuai step, mis. `ai-reference/preprocessing/<guide>.md`).
   - Tidak ada interpolasi nama file yang tidak terverifikasi; pakai allowlist/pemetaan step_type → path relatif di dalam `ai-reference/`.
2. Validasi path:
   - Tolak path traversal/absolut di luar root `ai-reference/`.
   - Bila file target tidak ada, kembalikan error dan JANGAN panggil `review_prompt_patch`/menandai approved.
3. `commands/memory.rs`: panggil `review_prompt_patch` hanya di dalam blok `if approved` setelah penulisan berhasil (atau transaksi DB/status konsisten).
4. Tes: path step dikenal → file benar ditulis; file tidak ada → error + status tidak approved; path asing ditolak.

## Di Luar Ruang Lingkup

- Mengubah format/isi prompt self-learning atau mekanisme review UI.
- Menambah UI baru untuk approval patch.
- Audit procedural memory/template (TICK-971).

## Rancangan Solusi & File Diubah

- `src-tauri/src/ai/memory/self_learning.rs` — pemetaan path target benar + validasi root.
- `src-tauri/src/commands/memory.rs` — urutan tulis → `review_prompt_patch` hanya bila sukses/approved; error bila file target hilang.
- Tes: `src-tauri/src/ai/memory/self_learning.rs` (tes modul), `src-tauri/src/commands/memory.rs` (tes command/DB).

## Acceptance Criteria (Teruji Otomatis)

1. Step yang dipetakan menulis patch ke `ai-reference/prompts/pipeline/run-step.system.md` atau guide domain yang benar (path teruji).
2. Tidak ada lagi path `ai-reference/prompts/run-step-{step_type}.system.md` yang dibuat untuk step yang tidak ada filenya.
3. Approval dengan file target tidak ada menghasilkan error dan status patch tidak menjadi approved (tidak ada `review_prompt_patch` terpanggil).
4. Path traversal/absolut di luar root `ai-reference/` ditolak.
5. `cargo test --lib` lulus.

## Test yang Harus Ditambahkan

- Tes Rust: pemetaan step_type → path benar; tulis file di direktori temp/terkontrol dan verifikasi isi; file target dihapus → error & status tidak berubah; path `../` ditolak.
- Tes command: approved menulis lalu menandai approved; gagal tulis → status tetap pending/tidak approved.

## Risiko, Pengaruh Data Lama, Rollback

- **Risiko:** patch otomatis ke `run-step.system.md` mengubah prompt global; pertahankan review manusia/approval dan backup/atomic write.
- **Data lama:** record patch lama yang sudah "approved" palsu tetap ada; tidak diubah otomatis.
- **Rollback:** revert pemetaan/urutan command; tidak ada perubahan skema.

## Ketergantungan & Ukuran

- Dependency: TICK-971 (koordinasi file memory/audit).
- Ukuran: **S** (pemetaan path + urutan command + tes).
