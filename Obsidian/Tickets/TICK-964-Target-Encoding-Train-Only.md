# TICK-964 — Encoding Kategorikal Wajib Train-Only (Target & Frequency Encoding Anti-Leakage)

**Status:** 🟡 Implementasi selesai (verifikasi otomatis lulus; commit menunggu review pengguna)
**Prioritas:** High
**Domain:** Preprocessing / Anti-Leakage / Prompt & Guide
**Tanggal dibuat:** 2026-12-27
**Dependency:** Tidak ada (tiket pertama urutan kerja). Terkait [[TICK-968-Preprocessing-Pipeline-Terdeterminasi]] dan [[TICK-970-Enforcement-Leakage-Kandidat]].

## Tujuan

Menghilangkan kebocoran data uji pada encoding kolom kategorikal: **target encoding dan frequency encoding sama-sama di-fit dari data latih saja**, dan fitur hasil encoding tidak berubah saat label/baris data uji diubah.

## Jalur Aktif UI (Acuan Wajib)

UI menjalankan step lewat jalur bebas-AI di kernel Jupyter, bukan `/trainer/train`:

`src/features/pipeline/pipeline.service.ts:177` (`cmd_run_step`) → `src-tauri/src/commands/pipeline/execution.rs:1447` → `run_step_core` (`:1168`) → `execute_step_script` (`:1303`, sesi `:871`) → `python-engine/routers/session.py:40-51` → `python-engine/core/engine.py:28-42` → `python-engine/core/session_manager.py:68-100` → `python-engine/core/jupyter_kernel_adapter.py:390-556` (kode dieksekusi di kernel) → metrik dibaca dari stdout (`execution.rs:905-921`) → finalisasi (`execution.rs:1088`) → gerbang (`evaluation_service.rs:142-151`).

`python-engine/core/trainer.py`, `trainer_cv.py`, `trainer_diagnostics.py` **tidak dilewati** oleh jalur UI ini (hanya dipanggil command terpisah `src-tauri/src/commands/model.rs:7` → `sidecar/client.rs:591-608` → `routers/trainer.py:9`, tanpa pemanggil frontend). Semua perubahan dan tes tiket ini harus lewat jalur `cmd_run_step` di atas.

## Masalah

- `ai-reference/prompts/pipeline/run-step.system.md:67` mengajarkan target encoding `df.groupby(col)[target_column].mean()` pada `df` penuh sebelum `split_data`.
- `ai-reference/preprocessing/categorical-encoding-guide.md:21` dan `safe-execution-guide.md:91-106` memuat pola sama; tidak ada aturan bahwa **frequency encoding** juga harus dihitung dari data latih saja.
- Frequency encoding dari `df[col].value_counts(normalize=True)` pada seluruh `df` memasukkan distribusi baris test ke fitur train (leakage distribusi).

## Bukti

| File:baris | Bukti |
| --- | --- |
| `ai-reference/prompts/pipeline/run-step.system.md:67` | Anjuran `df.groupby(col)[target_column].mean()` di `df` penuh. |
| `ai-reference/preprocessing/categorical-encoding-guide.md:21` | Target encoding pada `df` penuh; frequency encoding tanpa batas train. |
| `ai-reference/preprocessing/safe-execution-guide.md:91-106` | Contoh `CORRECT` menghitung map pada seluruh `df`. |
| `python-engine/core/jupyter_kernel_adapter.py:390-556` | Eksekusi step kategorikal berjalan sebagai skrip bebas di kernel. |

Status verifikasi: **TERBUKTI**.

## Dampak

- Skor evaluasi terlalu optimis; label/distribusi test bocor ke fitur train.
- Mengubah label baris test mengubah hasil target encoding fitur train — melanggar invarian anti-leakage.
- Model bisa lolos gerbang palsu dan masuk procedural memory.

## Ruang Lingkup

1. Panduan encoding (`run-step.system.md`, `categorical-encoding-guide.md`, `safe-execution-guide.md`):
   - Default high-cardinality: **Frequency Encoding yang di-fit dari data latih saja** (`split_set == "train"`), lalu transform ke test dengan map train (`fillna(0)` atau nilai train).
   - Bila target encoding dipakai: fit map hanya pada baris train atau out-of-fold untuk train; test memakai map train. Larang `groupby(col)[target].mean()` pada `df` penuh.
   - Larang `df[col].value_counts(normalize=True)` pada `df` penuh untuk frequency encoding; wajib dihitung dari train.
2. Guard eksekusi di `python-engine/utils/step_guards.py`:
   - Tolak skrip step encoding/preprocessing yang menghitung agregasi target atau frekuensi pada `df`/`X` penuh tanpa gerbang train (`split_set == 'train'`, `X_train`, `is_train`).
   - Pastikan `step_type` diteruskan ke `/validate` (pola `SidecarClient::validate_script` sudah ada) untuk step encoding/preprocessing.
3. Tes end-to-end lewat jalur aktif `cmd_run_step` (script hasil generate/template → kernel Jupyter → stdout metrik → finalisasi): ubah label baris test → fitur train hasil encoding identik.

## Di Luar Ruang Lingkup

- Mengubah `split_data`/format `split_set`.
- Menulis ulang trainer endpoint yang tidak dipakai UI.
- Menghapus dukungan script encoding lama yang tersimpan.

## Rancangan Solusi & File Diubah

- `ai-reference/prompts/pipeline/run-step.system.md` — aturan frequency & target encoding train-only.
- `ai-reference/preprocessing/categorical-encoding-guide.md` — contoh dan tabel encoding diperbarui.
- `ai-reference/preprocessing/safe-execution-guide.md` — bagian 5 diperbaiki (train-only untuk frequency dan target).
- `python-engine/utils/step_guards.py` — guard `encoding_train_only` (target/frequency encoding tanpa gerbang train).
- `python-engine/routers/validate.py` / `src-tauri/src/sidecar/client.rs` — pastikan `step_type` step encoding dikirim ke guard.
- Tes: `python-engine/tests/test_step_guards.py`, tes end-to-end `cmd_run_step`/kernel.

## Acceptance Criteria (Teruji Otomatis)

1. Ketiga file panduan tidak memuat contoh target/frequency encoding pada `df` penuh; tes teks/grep memastikan pola lama tidak ada.
2. Guard menolak `df.groupby(col)[target].mean()` dan `df[col].value_counts(normalize=True)` pada `df` penuh tanpa gerbang train.
3. Guard menerima skrip train-gated (`split_set == 'train'`, `X_train`, `is_train`, termasuk keyword arg).
4. **Tes end-to-end jalur aktif:** `cmd_run_step` untuk step encoding pada dataset kecil menjalankan script di kernel; setelah label baris test diubah, nilai fitur train dan test hasil encoding identik (`assert_frame_equal`).
5. Step non-encoding tidak berubah perilakunya.
6. `pytest python-engine/tests -q`, `cargo test --lib`, `npx tsc --noEmit`, `npm test -- --run` lulus.

## Test yang Harus Ditambahkan

- `python-engine/tests/test_step_guards.py`: matriks tolak/lolos target & frequency encoding train-gated.
- Tes end-to-end jalur `cmd_run_step` (kernel/session): pipeline encoding → split; ubah label test → fitur train identik. Tes harus memakai jalur `execute_step_script`/session kernel, bukan memanggil `trainer.py`.
- Tes prompt/guide: contoh lama tidak muncul.

## Risiko, Pengaruh Data Lama, Rollback

- **Risiko:** guard heuristik false positive pada kode valid; pesan error menyebut gerbang train yang diterima dan fallback frequency train-only.
- **Data lama:** script tersimpan tetap bisa dibuka; hanya eksekusi/regenerasi baru kena guard. Tidak ada migrasi DB.
- **Rollback:** revert prompt/guide/guard; tidak ada perubahan skema.

## Ketergantungan & Ukuran

- Dependency: tidak ada.
- Ukuran: **M** (guide/prompt + guard + tes E2E jalur aktif).

## Verifikasi

**2026-12-28 — implementasi lokal selesai, belum di-commit (`local/uncommitted`, 7 file):**

- Panduan/prompt train-only: `ai-reference/prompts/pipeline/run-step.system.md`, `ai-reference/preprocessing/categorical-encoding-guide.md`, dan `ai-reference/preprocessing/safe-execution-guide.md` kini menjadikan frequency encoding train-only sebagai default high-cardinality dan target encoding train/OOF-only; tidak ada lagi contoh `df.groupby(...)[target].mean()` atau `df[col].value_counts(normalize=True)` pada `df` penuh.
- Guard: `python-engine/utils/step_guards.py` mengenali step `encoding` dan alias `categorical_encoding`; menolak agregasi `groupby` target tanpa gerbang train serta frequency encoding `value_counts` tanpa gerbang train (termasuk alias variabel full-data, `X`, map/assign/div); menerima `split_set == 'train'`, `X_train`/`y_train`, `is_train`, dan variabel mask turunan. Step non-encoding tidak berubah.
- Jalur aktif: `src-tauri/src/commands/pipeline/execution/generation_tests.rs` membuktikan `run_step_core` mengirim `step_type: "encoding"` dan skrip train-only ke `/validate` lalu `/session/{id}/execute`. `python-engine/tests/test_encoding_train_only_e2e.py` menguji `/validate` dan kernel Jupyter nyata; mengubah label baris test tidak mengubah fitur train maupun test (`assert_frame_equal`).
- Tes guard: `python-engine/tests/test_step_guards.py` menambah matriks tolak/lolos target & frequency encoding, alias/route, dan non-encoding.
- Verifikasi otomatis: `python -m pytest tests -q` **264 lulus** (26 warning non-fatal), `cargo test --lib --quiet` **447 lulus**, `npx tsc --noEmit` bersih, `npm test -- --run` **59 file / 481 tes lulus**, `graphify update .` selesai.
- Belum dijalankan: panggilan literal command Tauri `cmd_run_step` (butuh `AppHandle`/runtime desktop); cakupan jalur aktif dibuktikan lewat `run_step_core` + sidecar/kernel nyata. Review dan commit pengguna belum dilakukan.
