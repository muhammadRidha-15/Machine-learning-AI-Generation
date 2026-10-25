# Design Document

## Overview

Dokumen ini merancang MCP server lokal berbasis Streamable HTTP di dalam proses Tauri MLFlow Studio. Server menggunakan `AppState` aplikasi yang sama, menyediakan operasi baca pipeline dan proposal mutasi asynchronous, serta menerapkan perubahan hanya setelah persetujuan pengguna melalui UI.

Server hanya menerima koneksi loopback pada `/mcp`, memakai port aktual yang diumumkan aplikasi, dan mengautentikasi setiap request dengan Bearer token sesi yang hanya berlaku selama proses server berjalan. Header `Host` juga harus bernilai `127.0.0.1` atau `localhost` untuk mencegah DNS rebinding. Proposal dan metadata terminal disimpan di SQLite sesuai masa retensinya. Kegagalan operasi dikembalikan melalui `CallToolResult` dengan error JSON terstruktur di dalam `TextContent` pada array `content`; JSON-RPC protocol error hanya dipakai untuk kegagalan protokol.

Pekerjaan dipecah menjadi tiket Kanban 10.1–10.10 sesuai dependensi pada Requirements Document. Dokumen ini tidak mendispatch atau mengimplementasikan tiket.

## Architecture

```mermaid
flowchart TD
    Client["MCP client"] -->|"Streamable HTTP ke URL aktual"| Transport["Transport MCP pada /mcp"]
    Transport -->|"Validasi loopback dan Bearer token"| Auth["Autentikasi sesi"]
    Auth -->|"tools/call atau resources/read"| Router["Router operasi MCP"]
    Router -->|"Operasi baca"| Read["Layanan baca pipeline"]
    Router -->|"Operasi mutasi"| Proposal["Layanan proposal"]
    Read --> State["AppState bersama"]
    Proposal --> Store["Penyimpanan proposal SQLite"]
    Proposal -->|"Commit atomik setelah approval"| State
    UI["UI Tauri"] -->|"Invoke command approval, rejection, atau cancellation"| Commands["Command Tauri"]
    Commands --> Proposal
    Proposal -->|"proposal:created dan proposal:updated"| UI
    State -->|"Event perubahan pipeline setelah commit"| UI
    Lifecycle["Lifecycle aplikasi"] --> Transport
    Lifecycle --> Proposal
```

### Request dan data flow

```mermaid
sequenceDiagram
    participant C as Client
    participant M as MCP server
    participant P as Proposal store
    participant U as UI
    participant T as Commands
    participant A as AppState

    C->>M: Request dengan Bearer token
    M->>M: Validasi alamat, Host, path, dan token
    M->>A: Baca data atau validasi operasi
    M->>P: Simpan proposal mutasi
    M-->>C: CallToolResult sukses dengan proposalId dan status awal
    M-->>U: proposal:created
    U->>T: Invoke proposal_approve, proposal_reject, atau proposal_cancel
    T->>P: Validasi status, expiry, dan versi
    T->>A: Commit atomik jika approval valid
    T-->>U: Status terbaru
    T-->>U: proposal:updated
    A-->>U: Event perubahan pipeline setelah commit berhasil
    C->>M: proposal_get_status
    M->>P: Baca status dan metadata hasil
    M-->>C: CallToolResult status atau error operasi terstruktur
```

### Lifecycle dan pemulihan

MCP server dimulai dan dihentikan bersama aplikasi. Setiap start membuat token sesi baru; stop membatalkan token. Restart tidak boleh meninggalkan listener atau task server duplikat. Kegagalan bind tidak menghentikan aplikasi dan harus menghasilkan status serta error yang dapat ditindaklanjuti.

Saat startup, backend memulihkan proposal dari SQLite sebelum memprosesnya. Proposal `generating` atau `executing` ditandai `failed` dengan error `operation_interrupted`; payload sementara yang tidak diperlukan dihapus dan `terminalAt` dicatat. Proposal `pending` yang sudah kedaluwarsa ditandai `expired`; proposal yang belum kedaluwarsa tetap tersedia.

Saat runtime, task Tokio background menjalankan expiry check dan cleanup dengan interval satu menit. Task menandai proposal `pending` yang `expiresAt`-nya telah lewat sebagai `expired`. Jika proposal `generating` mencapai `expiresAt`, task membatalkan worker AI, menandai proposal `failed` dengan error `-32004` (`Proposal expired`), mencatat `terminalAt`, dan menghapus payload sementara yang tidak diperlukan. Worker memeriksa cancellation token pada batas kerja yang tersedia; hasil terlambat dibuang. Task juga menghapus payload proposal terminal yang usianya mencapai 10 menit, serta metadata terminal yang usianya mencapai 24 jam. Semua transisi dan operasi cleanup aman untuk dijalankan berulang kali. Saat shutdown, task cleanup dihentikan bersama lifecycle server; startup recovery menangani retensi yang terlewat selama aplikasi berhenti.

```mermaid
stateDiagram-v2
    [*] --> pending
    [*] --> generating
    pending --> approved
    pending --> rejected
    pending --> expired
    pending --> conflict
    pending --> executing
    pending --> failed: cancellation
    generating --> pending
    generating --> failed: error, cancellation, or expiry
    executing --> succeeded
    executing --> failed
```

`approved`, `rejected`, `expired`, `conflict`, `succeeded`, dan `failed` adalah status terminal. `approved` hanya menandai proposal non-execute yang berhasil diterapkan. Approval proposal execute langsung mengubah status `pending` menjadi `executing`; tidak ada status terminal `approved` di antara keduanya. Eksekusi yang berhasil berakhir dengan `succeeded`; kegagalan atau pembatalan berakhir dengan `failed`. Status `rejected` hanya berlaku untuk proposal `pending`, setelah payload tersedia untuk ditinjau.

Pembatalan proposal `pending` mengubah status menjadi `failed` dengan error `-32010` (`Operation cancelled`). Pembatalan saat `generating` atau `executing` menghentikan worker dan mengubah status menjadi `failed` dengan error `-32010`. Pembatalan generation sebelum payload tersedia tidak menggunakan status `rejected`. Jika proposal `generating` mencapai `expiresAt` tanpa lebih dulu terminal, worker AI dibatalkan dan proposal menjadi `failed` dengan error `-32004`; status `expired` hanya digunakan untuk proposal `pending`. Approval atau rejection terhadap proposal aktif yang statusnya bukan `pending` menghasilkan validation error `-32016` dan tidak mengubah status. Proposal terminal yang di-approve, di-reject, atau di-cancel mengembalikan status terminal saat ini tanpa perubahan. Status terminal dan hasil/error dipertahankan selama 24 jam. Payload sementara dihapus paling lambat 10 menit setelah terminalisasi.

### Operasi dan persetujuan

Operasi baca tidak membuat proposal dan tidak mengubah pipeline. Operasi mutasi—create, update, delete, regenerate, dan execute—membuat proposal dan segera mengembalikan `proposalId` serta status awal. Request mutasi tidak menunggu persetujuan atau inferensi AI.

Pengguna menyetujui, menolak, atau membatalkan proposal melalui command Tauri. Backend membaca payload proposal dari penyimpanan; command UI tidak menerima payload perubahan pipeline. Persetujuan memvalidasi status, expiry, target, dan versi sebelum commit. Approval atau rejection pada proposal aktif dengan status selain `pending` menghasilkan validation error `-32016`; status proposal tidak berubah. Pembatalan hanya berlaku selama proposal aktif. Pembatalan proposal `pending`, `generating`, atau `executing` membatalkan worker terkait bila ada dan mengubah status menjadi `failed` dengan error `-32010`. Proposal yang sudah terminal tidak berubah.

Create proposal tidak memakai hash seluruh database sebagai project scope. Saat proposal dibuat, backend memvalidasi bahwa ID dan nama yang diminta belum digunakan. Sebelum commit, backend memeriksa kembali keunikan ID dan nama secara atomik. Benturan ID atau nama menyebabkan status `conflict`. Perubahan pipeline lain yang tidak memakai ID atau nama tersebut tidak menyebabkan konflik.

Proposal update, delete, regenerate, dan execute menyimpan nilai `version` integer target saat dibuat. Backend membandingkannya secara atomik dengan nilai `version` terbaru sebelum commit. Perubahan target menyebabkan status `conflict`. Setiap commit pipeline yang mengubah data menaikkan `version` secara atomik.

Untuk mencegah eksekusi bersamaan pada target yang sama, approval memperoleh kunci eksklusif per pipeline secara atomik sebelum mengubah proposal menjadi `executing`. Jika pipeline sedang dieksekusi, approval proposal execute kedua ditolak dan proposal kedua menjadi `conflict` dengan error `execution_in_progress`. Kunci dilepas setelah eksekusi mencapai `succeeded` atau `failed`, termasuk cancellation dan kegagalan runtime. Saat startup, recovery menandai proposal `executing` sebagai `failed` sebelum server menerima operasi baru; kunci in-memory tidak dipertahankan melewati restart. Setelah eksekusi pertama berakhir, pengguna dapat membuat proposal execute baru. Pipeline berbeda tetap dapat dieksekusi secara paralel.

## Components and Interfaces

### Transport dan autentikasi MCP

Transport menyediakan Streamable HTTP pada path tetap `/mcp` dan bind hanya ke `127.0.0.1`. Server mencoba port pilihan konfigurasi, lalu port ephemeral bila terjadi bentrok. Aplikasi mengumumkan URL lengkap `http://127.0.0.1:<port>/mcp`, port aktual, token sesi, dan status server melalui status/koneksi MCP lokal yang dapat dibaca pengguna.

Setiap request memerlukan `Authorization: Bearer <token>`. Server menolak alamat non-loopback, header `Host` yang bukan `127.0.0.1` atau `localhost`, path selain `/mcp`, token yang hilang, dan token tidak valid sebelum memproses operasi. Validasi `Host` berlaku untuk request IPv4 maupun nama host loopback. Token kriptografis dibuat saat start, disimpan hanya di memori, tidak dicatat di log, dan dibatalkan saat stop.

### Router MCP

Operasi diekspos melalui `tools/call`; resource pipeline melalui `resources/read`.

| Tool | Input |
|---|---|
| `pipeline_list` | `{}` |
| `pipeline_get` | `{ "pipelineId": "string non-empty" }` |
| `pipeline_create` | `{ "pipeline": { "pipelineId": "string non-empty", "name": "string non-empty", "description": "string optional", "steps": "array of valid step objects" } }` |
| `pipeline_update` | `{ "pipelineId": "string non-empty", "changes": { "name": "string non-empty optional", "description": "string optional", "steps": "array of valid step objects optional; at least one changes field required" } }` |
| `pipeline_delete` | `{ "pipelineId": "string non-empty" }` |
| `pipeline_regenerate` | `{ "pipelineId": "string non-empty", "parameters": { "prompt": "string non-empty", "constraints": "object optional with only supported constraint fields" } }` |
| `pipeline_execute` | `{ "pipelineId": "string non-empty", "parameters": { "inputs": "object required and validated against pipeline input schema", "environment": "object optional and validated against supported runtime configuration" } }` |
| `proposal_get_status` | `{ "proposalId": "string non-empty" }` |
| `proposal_cancel` | `{ "proposalId": "string non-empty" }` |

Semua object input menolak field yang tidak dikenal. Validasi domain pipeline berlaku selain JSON Schema. Ketidakcocokan argumen terhadap tool schema maupun kegagalan validasi domain dikembalikan sebagai tool error dalam `CallToolResult` dengan `isError: true` dan error JSON `-32602` di `TextContent`. JSON-RPC protocol error envelope hanya digunakan untuk request yang malformed pada tingkat protokol atau method protokol yang tidak dikenal. `pipeline_create` tidak menerima project ID.

`proposal_cancel` meminta pembatalan proposal aktif. Untuk proposal `generating` atau `executing`, backend membatalkan worker terkait. Proposal `pending`, `generating`, atau `executing` yang dibatalkan menjadi `failed` dengan error `-32010` (`Operation cancelled`). Proposal terminal tidak berubah; tool mengembalikan status terminal saat ini.

Resource yang disediakan:

- `mlflow://pipelines`: daftar pipeline.
- `mlflow://pipelines/{pipelineId}`: detail pipeline berdasarkan ID.

ID pipeline yang tidak ditemukan menghasilkan error not-found terstruktur.

### Layanan proposal dan command Tauri

Layanan proposal menangani pembuatan proposal, transisi status, expiry, cancellation, pengambilan status, dan commit atomik. Layanan memakai helper `AppState` yang fallible; resource yang tidak tersedia menghasilkan error MCP yang sesuai tanpa panic.

Command Tauri:

- `proposal_approve(proposal_id: String) -> Result<ProposalStatusDto, String>`
- `proposal_reject(proposal_id: String) -> Result<ProposalStatusDto, String>`
- `proposal_cancel(proposal_id: String) -> Result<ProposalStatusDto, String>`

Ketiganya memvalidasi `proposalId`, memakai helper `AppState` fallible, didaftarkan di `commands/registry.rs`, dan mengembalikan status terbaru. Jika proposal sudah terminal, command mengembalikan status terminal tanpa mengubahnya. Approval atau rejection pada proposal aktif dengan status selain `pending` mengembalikan validation error `-32016`.

Event Tauri:

- `proposal:created`: ID, sumber MCP, operasi, target, ringkasan perubahan, status, `createdAt`, dan `expiresAt`.
- `proposal:updated`: ID, status terbaru, waktu perubahan, serta hasil/error terminal bila tersedia.
- Event perubahan pipeline: identitas pipeline dan informasi perubahan yang diperlukan; hanya diterbitkan setelah commit berhasil.

Frontend menggunakan event tersebut untuk memperbarui status proposal, state Zustand, dan tampilan StepCard. Sinkronisasi tidak menggunakan polling DB.

### Worker asynchronous

Worker regenerasi membuat proposal `generating` sebelum memulai inferensi. Hasil yang berhasil disimpan sebagai payload sementara dan mengubah status menjadi `pending`; kegagalan mengubah status menjadi `failed`. Cancellation token diperiksa sebelum kerja dimulai dan pada batas kerja yang tersedia. Saat expiry proposal `generating`, task expiry membatalkan cancellation token worker dan menandai proposal `failed` dengan error `-32004`. Hasil terlambat setelah cancellation atau expiry dibuang.

Worker execute baru dimulai setelah approval dan perubahan status atomik menjadi `executing`. Worker meminta Python engine menghentikan process group/job terkait saat cancellation atau shutdown. Cancellation execution mengubah status menjadi `failed` dengan error `-32010`. Jika commit terminal berhasil sebelum cancellation menang atas transisi atomik, hasil terminal tetap dipertahankan dan kunci execution dilepas.

## Data Models

### Proposal

| Field | Peran |
|---|---|
| `proposalId` | Identitas proposal |
| `operation` | Operasi pipeline yang diminta |
| `targetId` | ID target bila ada |
| `status` | Status lifecycle proposal |
| `createdAt` | Waktu pembuatan |
| `expiresAt` | Waktu kedaluwarsa, 10 menit setelah pembuatan |
| `terminalAt` | Waktu proposal memasuki status terminal |
| `result` | Hasil terminal terstruktur bila tersedia |
| `error` | Error terminal terstruktur bila tersedia |
| `requestedChange` | Payload sementara untuk review atau commit |
| `generatedChange` | Payload sementara hasil generasi AI |
| `executionParameters` | Payload sementara untuk eksekusi |
| `targetVersion` | Nilai `version` integer target saat proposal dibuat |

Proposal dan metadata terminal disimpan di SQLite melalui migrasi skema. Tabel pipeline memiliki kolom integer `version` yang dimulai dari `1`; setiap perubahan pipeline yang berhasil menaikkan nilainya secara atomik. `targetVersion` proposal menyimpan nilai kolom tersebut saat proposal dibuat. Create proposal tidak memiliki `targetVersion`, karena target pipeline belum ada.

Payload sementara hanya disimpan bila diperlukan untuk melanjutkan review atau commit, lalu dihapus paling lambat 10 menit setelah terminalisasi. Metadata terminal bertahan 24 jam dan tidak menyimpan salinan payload sementara. Task cleanup runtime menandai proposal `pending` yang kedaluwarsa sebagai `expired`, membatalkan dan menandai proposal `generating` yang kedaluwarsa sebagai `failed`, menghapus payload terminal sesuai masa retensi, dan menghapus metadata terminal setelah 24 jam.

### Status dan hasil MCP

Request mutasi menghasilkan `CallToolResult` sukses dengan `isError: false`, `proposalId`, dan status awal. `proposal_get_status` mengembalikan status aktif atau terminal. Status terminal yang berhasil (`approved` atau `succeeded`) adalah hasil sukses; rejection, expiry, conflict, cancellation, dan kegagalan operasi menghasilkan `isError: true`. Error JSON diserialisasi sebagai teks dalam array `content` berisi `TextContent`:

```json
{
  "isError": true,
  "content": [
    {
      "type": "text",
      "text": "{\"code\":-32003,\"message\":\"Proposal rejected by user\",\"data\":{\"proposalId\":\"string\",\"status\":\"rejected\"}}"
    }
  ]
}
```

Kode dan pesan error operasi yang ditetapkan:

| Kegagalan | Code | Message |
|---|---:|---|
| `rejected` | `-32003` | `Proposal rejected by user` |
| Proposal `pending` kedaluwarsa | `-32004` | `Proposal expired` |
| `conflict` karena target atau keunikan create berubah | `-32009` | `Proposal target changed` |
| Proposal aktif dibatalkan | `-32010` | `Operation cancelled` |
| `conflict` karena pipeline sedang dieksekusi | `-32011` | `Pipeline execution already in progress` |
| Kegagalan AI | `-32012` | `AI generation failed` |
| Kegagalan runtime execution | `-32013` | `Pipeline execution failed` |
| Startup recovery untuk operasi in-flight | `-32014` | `Operation interrupted by application restart` |
| Resource `AppState` tidak tersedia | `-32015` | `Application resource unavailable` |
| Approval atau rejection pada proposal aktif non-`pending` | `-32016` | `Proposal is not pending` |
| Validasi input atau domain gagal | `-32602` | `Invalid operation input` |
| Pipeline ID tidak ditemukan | `-32001` | `Pipeline not found` |
| Proposal ID tidak ditemukan | `-32002` | `Proposal not found` |

Expiry pada proposal `generating` menghasilkan status terminal `failed` dengan error `-32004`. `data` memuat `proposalId` dan status terminal bila proposal sudah dibuat. Error validasi dan not-found memuat identifier yang tersedia serta detail field atau target yang gagal. Error runtime menyimpan detail internal yang aman untuk pengguna; detail sensitif tidak dikirim ke client. JSON-RPC protocol error envelope hanya digunakan untuk kegagalan protokol, seperti request malformed atau method tidak dikenal.

## Error Handling

- Resource `AppState` yang tidak tersedia menghasilkan error `-32015` tanpa panic.
- Kegagalan bind pada port pilihan maupun port ephemeral dilaporkan ke status aplikasi tanpa menghentikan aplikasi.
- Request dengan alamat non-loopback, header `Host` yang tidak diizinkan, path, atau token yang tidak valid ditolak sebelum dispatch operasi.
- Ketidakcocokan argumen tool terhadap schema dan validasi input gagal sebelum proposal dibuat dan sebelum pipeline berubah; MCP mengembalikan `CallToolResult` tool error dengan code `-32602`. JSON-RPC protocol error envelope digunakan hanya untuk request yang malformed pada tingkat protokol atau method protokol yang tidak dikenal.
- ID pipeline yang tidak ditemukan menghasilkan error `-32001`; proposal ID yang tidak ditemukan menghasilkan error `-32002`.
- Rejection, expiry, conflict, cancellation, kegagalan AI, kegagalan runtime, dan interruption saat restart mengembalikan error melalui `CallToolResult` dengan `isError: true` dan error JSON di dalam `TextContent` pada array `content`.
- Approval atau rejection terhadap proposal aktif yang statusnya bukan `pending` mengembalikan validation error `-32016` tanpa mengubah status proposal. Proposal terminal mengembalikan status terminal saat ini tanpa perubahan.
- Kegagalan AI atau execute mengubah proposal menjadi `failed`, menyimpan error terstruktur dengan code `-32012` atau `-32013`, membersihkan payload yang tidak diperlukan, dan tidak menandai operasi berhasil.
- Persetujuan memeriksa expiry, status, `targetVersion`, dan keunikan ID serta nama create secara atomik. Kegagalan pemeriksaan menolak commit dan menghasilkan status terminal yang sesuai.
- Approval execute memperoleh kunci eksklusif per pipeline. Jika target sedang dieksekusi, proposal kedua menjadi `conflict` dengan code `-32011`; tidak ada queue atau eksekusi paralel untuk target yang sama.
- Kunci execution dilepas setelah proposal mencapai `succeeded` atau `failed`, termasuk cancellation dan kegagalan runtime. Saat startup, proposal `executing` yang dipulihkan menjadi `failed` sebelum operasi baru diterima; kunci in-memory yang tersisa dari proses sebelumnya tidak dipulihkan.
- Pembatalan proposal aktif mengubah status menjadi `failed` dengan error `-32010` dan membatalkan worker terkait. Proposal terminal tidak berubah. Proposal `generating` yang mencapai expiry membatalkan worker dan menjadi `failed` dengan error `-32004`; proposal `pending` yang mencapai expiry menjadi `expired`.
- Task Tokio background memeriksa dan menandai proposal `pending` yang kedaluwarsa setiap menit, membatalkan dan menandai proposal `generating` yang kedaluwarsa sebagai `failed`, membersihkan payload terminal setelah 10 menit, dan metadata terminal setelah 24 jam. Startup recovery menangani expiry dan cleanup yang terlewat saat aplikasi berhenti.
- Shutdown menghentikan server, task cleanup, membatalkan token sesi dan worker AI, menghentikan process group/job Python terkait, dan melepaskan resource jaringan.
- Token sesi tidak pernah dicatat di log. Server tidak mencatat token, dan client tidak boleh membagikannya secara tidak aman.

## Testing Strategy

Setiap tiket perubahan kode mencantumkan tujuan, dependensi, area file yang diperkirakan, validasi, acceptance criteria, serta unit dan integration tests yang dijalankan test-first. Nama file konkret ditentukan setelah struktur codebase diverifikasi.

1. **Tiket 10.1 — Protokol, port, dan autentikasi**
   - Unit: pemilihan port dan fallback ephemeral; token baru saat start/restart; pembatalan token saat stop; penerimaan token valid; penolakan token hilang/salah, alamat non-loopback, header `Host` yang tidak diizinkan, dan path selain `/mcp`.
   - Integration: URL aktual dapat dihubungi; request tanpa token dan dari luar loopback ditolak; request dengan header `Host` tidak valid ditolak; token tidak dipersistenkan atau dicatat.

2. **Tiket 10.2 — Lifecycle MCP server dan akses `AppState`**
   - Unit: kegagalan helper tanpa panic; status lifecycle dan kegagalan bind; startup recovery proposal in-flight dan expired; expiry check proposal pending dan generating saat runtime; cleanup metadata terminal saat startup dan runtime; penghentian task cleanup saat shutdown.
   - Integration: start/stop/restart melepaskan port; kegagalan server tidak menghentikan aplikasi; proposal pending kedaluwarsa ditandai expired dalam satu interval cleanup; proposal generating kedaluwarsa membatalkan worker dan menjadi failed; payload terminal dihapus paling lambat 10 menit dan metadata terminal bertahan hingga 24 jam sesuai retensi.

3. **Tiket 10.3 — Operasi baca dan kontrak MCP**
   - Unit: schema `pipeline_list` dan `pipeline_get`; URI resource dan template; daftar/detail valid; not-found dan resource tidak tersedia.
   - Integration: data baca sesuai penyimpanan dan tidak membuat proposal atau mengubah DB.

4. **Tiket 10.4 — Model proposal, status asynchronous, penyimpanan, commit backend, dan registrasi command Tauri**
   - Unit: transisi status termasuk pembatalan `pending` dan expiry `generating`; `executing` ke `succeeded`; expiry; cleanup payload dan retensi metadata; startup recovery; format `CallToolResult` dengan array `content` berisi `TextContent`; kode error untuk seluruh kegagalan; rejection, expiry, conflict, cancellation; commit dan rejection atomik; registrasi handler di `commands/registry.rs`.
   - Integration: mutasi segera mengembalikan proposal; status terminal dapat diambil; retensi melewati restart; approval/rejection backend dapat diuji tanpa UI; command Tauri terdaftar dan memanggil layanan proposal.

5. **Tiket 10.5 — Proposal CRUD dan commit backend**
   - Unit: payload valid/tidak valid; field wajib dan tidak dikenal; string kosong; bentuk `steps`; target hilang; optimistic locking dengan kolom integer `version`; pemeriksaan atomik keunikan ID dan nama create tanpa hash global.
   - Integration: CRUD membuat proposal pending; reject/expiry tidak mengubah pipeline; approval menerapkan perubahan sekali dan menaikkan `version`; ID atau nama yang bentrok menyebabkan conflict; perubahan pipeline tidak terkait tidak menyebabkan conflict.

6. **Tiket 10.6 — Proposal regenerasi AI asynchronous**
   - Unit: validasi parameter; proposal dibuat sebelum inferensi selesai; transisi status; cancellation dan pembuangan hasil terlambat; `targetVersion`; expiry dan pembatalan worker; cleanup payload.
   - Integration: client dapat mengambil status selama generasi; cancellation atau expiry menghentikan task lokal dan menandai proposal failed; kegagalan/rejection tidak mengubah pipeline; approval menerapkan hasil sekali.

7. **Tiket 10.7 — Proposal execute**
   - Unit: validasi input; tidak ada eksekusi sebelum approval; `executing` sebelum kerja dimulai; transisi sukses ke `succeeded`; cancellation; pembuangan hasil terlambat; penyimpanan error cancellation; pelepasan kunci pada semua kondisi terminal; penolakan approval kedua saat target sedang dieksekusi.
   - Integration: rejection/expiry tidak menjalankan execute; approval menjalankan sekali; client melihat `executing` lalu `succeeded` atau `failed`; approval execute kedua pada target aktif menghasilkan conflict; cancellation menghentikan proses, melepas kunci, dan membersihkan resource; kegagalan menjaga konsistensi data.

8. **Tiket 10.8 — Approval UI dan event lifecycle proposal**
   - Unit: event proposal ditampilkan dan diperbarui; command menerima ID dan mengembalikan DTO; UI mengirim approval/rejection/cancellation melalui Tauri command; status expiry/conflict ditampilkan.
   - Integration: proposal masuk, diperbarui, disetujui, ditolak, atau dibatalkan melalui UI dengan status backend konsisten. Registrasi handler Tauri dimiliki Tiket 10.4; tiket ini menggunakan command yang sudah terdaftar dan tidak mengimplementasikan logika commit backend.

9. **Tiket 10.9 — Integrasi event perubahan pipeline dan state frontend**
   - Unit: payload event memperbarui state; tanpa commit tidak ada event sukses.
   - Integration: approval memperbarui UI tanpa polling DB.

10. **Tiket 10.10 — Dokumentasi client dan verifikasi end-to-end**
    - Unit: validasi parser atau contoh konfigurasi bila format dokumentasi dapat diuji.
    - Integration: koneksi client, baca, approval/rejection, cancellation, expiry pending dan generating saat runtime, conflict target dan keunikan create, penolakan execute bersamaan, regenerasi asynchronous, cancellation, cleanup runtime, recovery, execute sukses/gagal, validasi `Host`, dan shutdown diverifikasi terhadap server lokal.

Validasi keamanan dan data loss mencakup autentikasi token, batas loopback dan `Host`, validasi schema dan domain, cleanup payload, transisi atomik, cancellation, eksklusivitas execution per pipeline, pelepasan kunci, serta tidak adanya commit tanpa approval.