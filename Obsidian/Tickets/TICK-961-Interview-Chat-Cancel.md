# TICK-961 — Cancel / Stop In-Flight Objective Interview Chat

**Status:** Implementasi selesai di commit `473c38b`; UI follow-up di `0ebbb68`; verifikasi desktop/provider nyata belum tercatat terpisah  
**Prioritas:** High  
**Domain:** Frontend UI / Rust Backend / Objective Interview  
**Tanggal dibuat:** 2026-12-18  
**Terkait:** `ADHOC-034`, [[TICK-958-Training-Timeout-Sync-And-Cancel]] (pola `CancelRegistry` / `run_cancellable`)

## Tujuan

Ikat `ADHOC-034`: pengguna dapat menghentikan panggilan AI `cmd_interview_chat` yang sedang berjalan lewat tombol Stop di bubble loading. Permintaan AI yang sedang menunggu provider langsung diputus (future di-drop), tanpa mencatat token usage, tanpa mutasi session/spec, dan tanpa menampilkan error palsu.

## Perilaku

- Tombol **Hentikan** (`LuSquare`, label aksesibel `Hentikan respons AI`) tampil di bubble loading `ObjectiveInterview`.
- Klik Stop: kirim `cmd_cancel_interview_chat` best-effort, loading langsung hilang, input kembali aktif. Pesan user tetap tampil dengan caption kecil italic `Pesan dibatalkan` beropacity rendah; bubble AI menampilkan teks `Pesan dibatalkan`. Respons/rejection telat diabaikan (tidak append, tidak `finalizeObjectiveSpec`, tidak ubah spec/quick reply/loading).
- Reset Chat saat loading, unmount, dan perubahan `projectGeneration` otomatis membatalkan request aktif.
- History yang dikirim ke AI hanya `{ role, content }`.

## Implementasi

### Rust Backend

- `src-tauri/src/state.rs`: generik `CancelRegistry<M>` / `CancelGuard<M>` (watch channel + RAII cleanup `same_channel`), dipakai bersama step (`StepCancelMeta`, API `register_step_cancel`/`cancel_step`/`has_step_cancel` dipertahankan) dan interview (`register_interview_cancel`, `cancel_interview`). Tanpa dependency baru.
- `src-tauri/src/commands/pipeline/interview.rs`:
  - `cmd_interview_chat(..., interview_id: String)` — guard didaftarkan sebelum AI, `router.route(...)` dibungkus `run_cancellable`; saat batal return `Err("EXECUTION_CANCELLED: Permintaan interview dibatalkan oleh pengguna.")`, tanpa parse spec/usage/session mutation.
  - `cmd_cancel_interview_chat(interview_id)` → `{ interview_id, signalled }`; ID kosong/unknown mengembalikan `signalled: false` (race benign).
  - Helper `interview_chat_core` sebagai seam tes; guard drop selalu membersihkan registry.
- `src-tauri/src/commands/registry.rs`: registrasi `cmd_cancel_interview_chat`.

### Frontend

- `src/features/objective/interview.service.ts`: `sendInterviewMessage(message, history, interviewId)`; `cancelInterviewMessage(interviewId)`; history hanya `{ role, content }`.
- `src/features/objective/interview.types.ts`: field opsional `cancelled?: boolean` pada `InterviewChatMessage`.
- `src/features/objective/components/ObjectiveInterview.tsx`: `activeInterviewIdRef`, `cancelledIdsRef`, `mountedRef`; guard respons telat; tombol Stop; caption `Pesan dibatalkan`; bubble `Pesan dibatalkan`; cancel saat Reset/unmount/`projectGeneration` berubah. Follow-up `0ebbb68` merapikan posisi tombol Stop.
- Tes: `ObjectiveInterview.test.tsx` (15 tes) + `interview.service.test.ts` (2 tes).
- Commit: `473c38b` (`feat: Stop send massage to AI in Interview`) untuk main implementation; `0ebbb68` untuk penyesuaian UI Stop.

### Verifikasi

- Worker backend OpenCode: `cargo check` 0 error (3 warning dead-code baseline), `cargo test --lib commands::pipeline::interview::tests` 10 lulus, `state::tests` 7 lulus, `cargo test --lib` **395 lulus**; termasuk tes provider hanging yang dibatalkan tanpa usage/session mutation.
- Worker frontend OpenCode: Vitest terarah 17 lulus, `npx tsc --noEmit` bersih.
- Koordinator: `npx tsc --noEmit` bersih, `npx vitest run` **56 file / 454 tes lulus**, `cargo check` 0 error, `npm run build` sukses (warning ukuran chunk baseline), `graphify update .` jalan.
- Uji desktop dengan provider nyata belum tercatat terverifikasi terpisah; konfirmasi GUI pengguna 2026-12-24 mencakup alur TICK-951/TICK-962, bukan verifikasi khusus Stop interview.

## Di Luar Ruang Lingkup

Streaming token, pembatalan Chat Panel/planning, refund billing provider-side.
