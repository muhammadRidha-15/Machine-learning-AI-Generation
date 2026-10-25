# Requirements Document

## Introduction

Dokumen ini menetapkan kebutuhan untuk membangun MCP server lokal berbasis Streamable HTTP dalam proses Tauri yang sama dengan aplikasi MLFlow Studio. Server memakai `AppState` yang sama, menyediakan operasi baca dan pipeline, serta mensyaratkan persetujuan UI sebelum menerapkan operasi yang mengubah pipeline. Request mutasi memakai alur asynchronous proposal agar tidak tertahan menunggu persetujuan UI atau proses AI, dan tidak melampaui timeout MCP client. Pekerjaan disusun sebagai tiket Kanban bertahap; tidak ada tiket yang didispatch atau diimplementasikan dalam dokumen ini.

## Assumptions

- Server hanya bind ke `127.0.0.1`. Server mencoba port pilihan konfigurasi terlebih dahulu; bila port bentrok, server mencoba port ephemeral yang tersedia. Jika keduanya gagal, server melaporkan kegagalan tanpa menghentikan aplikasi.
- Endpoint Streamable HTTP menggunakan path tetap `/mcp`. URL lengkap berbentuk `http://127.0.0.1:<port>/mcp`; port aktual diumumkan aplikasi dan tidak boleh ditebak oleh client.
- Server membuat token sesi kriptografis acak saat server dimulai. Token hanya berlaku selama proses server tersebut berjalan, disimpan di memori, tidak dipersistenkan, dan dirotasi saat setiap server start/restart. Saat server berhenti, token dibatalkan. Aplikasi menampilkan token hanya melalui konfigurasi/status lokal yang dapat dibaca pengguna; token tidak dicatat di log. MCP client memakai `Authorization: Bearer <token>` pada setiap request.
- Server mengekspos operasi melalui MCP `tools/call` dan resource melalui `resources/read`. Nama tool, URI resource, dan skema input ditetapkan dalam Requirement 3–6 dan 11.
- Kegagalan operasi tool, termasuk rejection, expiry, conflict, dan kegagalan operasi, dikembalikan sebagai MCP `CallToolResult` dengan `isError: true` dan `content` yang memuat JSON error terstruktur `{ "code": number, "message": string, "data": object }`. Ini bukan JSON-RPC protocol error envelope. JSON-RPC protocol errors hanya digunakan untuk kegagalan protokol seperti request malformed atau method tidak dikenal. `proposal_get_status` untuk proposal terminal mengembalikan status dan metadata terminal sebagai `CallToolResult` sukses; jika operasi berakhir dengan error, hasil menyertakan `isError: true` dan JSON error terstruktur tersebut. Dengan demikian client dapat membaca status terminal sekaligus menerima error operasi.
- Semua operasi yang mengubah pipeline—CRUD, regenerate, execute—membuat proposal approval di UI. Request mutasi langsung mengembalikan ID proposal dan status awal; client mengambil status dan hasil melalui tool `proposal_get_status`. Perubahan baru diterapkan setelah disetujui.
- Proposal berlaku selama 10 menit sejak dibuat. Backend membersihkan payload sementara proposal paling lambat 10 menit setelah proposal memasuki status terminal. Metadata terminal dan hasil/error operasi dipertahankan selama 24 jam setelah terminalisasi.
- Proposal dan metadata terminal disimpan di SQLite agar tetap tersedia setelah restart aplikasi selama masa retensinya. Payload sementara proposal juga disimpan di SQLite ketika diperlukan untuk melanjutkan review/commit. Database memakai tabel proposal melalui migrasi skema yang dicakup Ticket 10.4. Saat startup, sebelum proposal dapat diproses, backend mengubah proposal berstatus `generating` atau `executing` menjadi `failed` dengan error terstruktur berkode `operation_interrupted`, menghapus payload sementara yang tidak lagi diperlukan, mencatat `terminalAt`, dan menerbitkan `proposal:updated`. Proposal `pending` yang belum kedaluwarsa tetap tersedia; proposal `pending` yang telah kedaluwarsa ditandai `expired`. Cleanup metadata terminal mengikuti retensi 24 jam.
- Payload sementara mencakup `requestedChange`, `generatedChange`, `executionParameters`, dan data temporer lain yang hanya diperlukan untuk review atau commit. Data tersebut dihapus saat cleanup. Metadata terminal yang dipertahankan mencakup `proposalId`, `operation`, `targetId` bila ada, `status`, `createdAt`, `expiresAt`, `terminalAt`, serta `result` atau `error` terstruktur. Metadata terminal tidak boleh menyimpan salinan perubahan atau parameter sementara.
- Project scope untuk operasi `pipeline_create` adalah kumpulan seluruh pipeline di database aplikasi yang sama. Scope version/hash dihitung dari snapshot pipeline yang diurutkan leksikografis berdasarkan `pipelineId`, lalu diserialisasi sebagai JSON kanonis dengan key terurut dan di-hash menggunakan SHA-256. Snapshot mencakup `pipelineId` dan `name` setiap pipeline. Create proposal menyimpan hash snapshot ini; sebelum commit, backend membaca ulang snapshot dan membandingkan hash secara atomik dalam transaksi yang juga memastikan ID dan nama belum digunakan. Perubahan pada daftar ID atau nama mana pun menyebabkan conflict.
- Proposal update, delete, regenerate, dan execute menyimpan versi/hash target saat dibuat; backend membandingkannya secara atomik dengan versi/hash terbaru sebelum commit. Untuk operasi create yang belum memiliki target, backend menyimpan ID dan nama yang diminta serta versi/hash ruang lingkup proyek saat proposal dibuat. Sebelum commit, backend memeriksa secara atomik bahwa ID dan nama belum digunakan dan versi/hash ruang lingkup proyek belum berubah. Jika ID/nama sudah digunakan atau ruang lingkup proyek berubah, proposal ditolak sebagai conflict.
- Rejection, expiry, dan conflict menghasilkan `CallToolResult` dengan `isError: true` dan `content` JSON error terstruktur. Rejection memakai code `-32003`, message `Proposal rejected by user`, dan `data` berisi `proposalId` serta `status: "rejected"`. Proposal kedaluwarsa memakai code `-32004`, message `Proposal expired`, dan `data` berisi `proposalId` serta `status: "expired"`. Konflik memakai code `-32009`, message `Proposal target changed`, dan `data` berisi `proposalId` serta `status: "conflict"`.
- Operasi baca tidak memerlukan approval.

### Requirement 1

**User Story:** As a pengguna MLFlow Studio, I want MCP server berjalan di proses Tauri yang sama, so that server dapat memakai `AppState` aplikasi tanpa membuat instance state terpisah.

#### Acceptance Criteria

1. WHEN aplikasi Tauri memulai MCP server, THEN server SHALL menggunakan `AppState` yang sama dengan command aplikasi.
2. WHEN MCP server memerlukan resource aplikasi, THEN server SHALL mengakses resource melalui helper `AppState` yang fallible.
3. IF resource yang diperlukan tidak tersedia, THEN server SHALL mengembalikan error MCP yang sesuai tanpa panic.

### Requirement 2

**User Story:** As a pengguna MCP client, I want mengakses MCP server melalui Streamable HTTP lokal, so that saya dapat menggunakan operasi pipeline dari client yang kompatibel.

#### Acceptance Criteria

1. WHEN server berjalan, THEN server SHALL bind ke `127.0.0.1` pada port pilihan konfigurasi; jika port tersebut bentrok, server SHALL memilih port ephemeral yang tersedia.
2. WHEN server berhasil bind, THEN aplikasi SHALL menampilkan URL endpoint lengkap `http://127.0.0.1:<port>/mcp`, port aktual, dan token sesi melalui status/koneksi MCP lokal yang dapat dibaca pengguna untuk konfigurasi client.
3. WHEN server dimulai, THEN server SHALL membuat token sesi kriptografis acak baru, menyimpannya hanya di memori selama proses berjalan, dan menerima token itu melalui header `Authorization: Bearer <token>`.
4. WHEN request diterima di path `/mcp`, THEN server SHALL memvalidasi token sesi dari header `Authorization: Bearer <token>` sebelum memproses operasi.
5. IF request berasal dari alamat non-loopback, path bukan `/mcp`, atau token tidak valid/hilang, THEN server SHALL menolak request tanpa memproses operasi.
6. WHEN server berhenti atau dimulai ulang, THEN server SHALL membatalkan token sebelumnya; token sesi SHALL tidak dipersistenkan dan SHALL tidak dicatat di log.
7. IF port pilihan dan port ephemeral tidak dapat digunakan, THEN aplikasi SHALL tetap berjalan dan menampilkan status server serta error yang dapat ditindaklanjuti.
8. WHEN server dimulai atau gagal dimulai, THEN aplikasi SHALL menampilkan status server yang dapat dipahami pengguna.

### Requirement 3

**User Story:** As a pengguna MCP client, I want membaca daftar dan detail pipeline, so that saya dapat memeriksa pipeline tanpa mengubah data.

#### Acceptance Criteria

1. WHEN client meminta daftar pipeline, THEN server SHALL menyediakan MCP tool `pipeline_list`, dipanggil melalui `tools/call`, dengan input `{}` dan hasil berupa daftar pipeline yang tersedia.
2. WHEN client meminta detail pipeline, THEN server SHALL menyediakan MCP tool `pipeline_get`, dipanggil melalui `tools/call`, dengan input JSON Schema `{ "type": "object", "properties": { "pipelineId": { "type": "string", "minLength": 1 } }, "required": ["pipelineId"], "additionalProperties": false }`.
3. WHEN client membaca resource daftar pipeline, THEN server SHALL menyediakan resource URI `mlflow://pipelines`, yang dibaca melalui `resources/read`, dan mengembalikan daftar pipeline.
4. WHEN client membaca resource detail pipeline, THEN server SHALL menyediakan resource URI template `mlflow://pipelines/{pipelineId}`, yang dibaca melalui `resources/read`, dan mengembalikan detail pipeline dengan ID tersebut.
5. IF ID pipeline tidak ditemukan, THEN server SHALL mengembalikan error not-found yang terstruktur.
6. WHEN operasi baca dijalankan, THEN server SHALL tidak membuat proposal approval atau mengubah data pipeline.

### Requirement 4

**User Story:** As a pengguna MCP client, I want mengajukan operasi CRUD pipeline, so that perubahan pipeline dapat ditinjau sebelum diterapkan.

#### Acceptance Criteria

1. WHEN client meminta create pipeline, THEN server SHALL menyediakan MCP tool `pipeline_create`, dipanggil melalui `tools/call`, dengan input JSON Schema berikut; semua field wajib, string tidak boleh kosong, dan `additionalProperties` SHALL bernilai `false`:

   ```json
   {
     "type": "object",
     "properties": {
       "pipeline": {
         "type": "object",
         "properties": {
           "pipelineId": { "type": "string", "minLength": 1 },
           "name": { "type": "string", "minLength": 1 },
           "description": { "type": "string" },
           "steps": { "type": "array", "items": { "type": "object" } }
         },
         "required": ["pipelineId", "name", "steps"],
         "additionalProperties": false
       }
     },
     "required": ["pipeline"],
     "additionalProperties": false
   }
   ```

   `steps` SHALL berisi objek step dengan field yang valid sesuai model pipeline aplikasi; setiap objek step SHALL menolak field yang tidak dikenali. Input create mencakup `pipelineId` dan `name`, tetapi tidak menerima project ID karena project scope adalah seluruh kumpulan pipeline dalam database aplikasi.
2. WHEN client meminta update pipeline, THEN server SHALL menyediakan MCP tool `pipeline_update`, dipanggil melalui `tools/call`, dengan input JSON Schema berikut; `changes` SHALL berisi sedikitnya satu field yang dapat diubah dan menolak field yang tidak dikenal:

   ```json
   {
     "type": "object",
     "properties": {
       "pipelineId": { "type": "string", "minLength": 1 },
       "changes": {
         "type": "object",
         "properties": {
           "name": { "type": "string", "minLength": 1 },
           "description": { "type": "string" },
           "steps": { "type": "array", "items": { "type": "object" } }
         },
         "minProperties": 1,
         "additionalProperties": false
       }
     },
     "required": ["pipelineId", "changes"],
     "additionalProperties": false
   }
   ```

   Setiap objek step SHALL divalidasi terhadap model pipeline aplikasi dan menolak field yang tidak dikenali.
3. WHEN client meminta delete pipeline, THEN server SHALL menyediakan MCP tool `pipeline_delete`, dipanggil melalui `tools/call`, dengan input JSON Schema `{ "type": "object", "properties": { "pipelineId": { "type": "string", "minLength": 1 } }, "required": ["pipelineId"], "additionalProperties": false }`.
4. IF validasi gagal, THEN server SHALL menolak permintaan tanpa membuat proposal atau mengubah pipeline. Validasi SHALL memeriksa field wajib, tipe, string kosong, field yang tidak dikenal, bentuk `steps`, dan aturan domain pipeline sebelum proposal disimpan.
5. WHEN proposal update, delete, regenerate, atau execute dibuat, THEN proposal SHALL memuat versi/hash target saat dibuat.
6. WHEN proposal create dibuat, THEN proposal SHALL memuat ID dan nama yang diminta serta versi/hash ruang lingkup proyek saat dibuat. Project scope SHALL berarti seluruh kumpulan pipeline dalam database aplikasi, dengan hash sesuai formula dalam Assumptions.
7. WHEN proposal dibuat, THEN server SHALL segera mengembalikan MCP `CallToolResult` sukses dengan `isError: false` berisi `proposalId` dan status awal; server SHALL tidak menahan request sampai pengguna memberi keputusan.
8. WHEN client meminta status proposal, THEN server SHALL menyediakan MCP tool `proposal_get_status`, dipanggil melalui `tools/call`, dengan input JSON Schema `{ "type": "object", "properties": { "proposalId": { "type": "string", "minLength": 1 } }, "required": ["proposalId"], "additionalProperties": false }`. Untuk proposal non-terminal, tool SHALL mengembalikan `CallToolResult` sukses dengan `isError: false`, status `pending`, `generating`, atau `executing`, serta metadata yang tersedia. Untuk proposal terminal sukses, tool SHALL mengembalikan `CallToolResult` sukses dengan `isError: false`, status terminal, dan metadata hasil. Untuk proposal terminal yang berakhir dengan rejection, expiry, conflict, atau kegagalan operasi, tool SHALL mengembalikan `CallToolResult` dengan `isError: true` dan `content` berupa JSON error terstruktur yang mencakup `proposalId`, status terminal, code, message, serta hasil/error terstruktur jika tersedia. Tool SHALL tidak menggunakan JSON-RPC protocol error envelope untuk kegagalan operasi.
9. WHEN pengguna membatalkan proposal, THEN sistem SHALL menandainya sebagai `rejected` tanpa mengubah pipeline; `proposal_get_status` SHALL mengembalikan `CallToolResult` dengan `isError: true` dan JSON error terstruktur berkode `-32003`, message `Proposal rejected by user`, serta `data` berisi `proposalId` dan `status: "rejected"`.
10. IF proposal kedaluwarsa sebelum disetujui, THEN `proposal_get_status` SHALL mengembalikan `CallToolResult` dengan `isError: true` dan JSON error terstruktur berkode `-32004`, message `Proposal expired`, serta `data` berisi `proposalId` dan `status: "expired"`.

### Requirement 5

**User Story:** As a pengguna MCP client, I want meminta regenerasi AI untuk pipeline, so that perubahan hasil generasi dapat saya setujui sebelum diterapkan.

#### Acceptance Criteria

1. WHEN client meminta regenerasi AI, THEN server SHALL menyediakan MCP tool `pipeline_regenerate`, dipanggil melalui `tools/call`, dengan input JSON Schema `{ "type": "object", "properties": { "pipelineId": { "type": "string", "minLength": 1 }, "parameters": { "type": "object", "properties": { "prompt": { "type": "string", "minLength": 1 }, "constraints": { "type": "object" } }, "required": ["prompt"], "additionalProperties": false } }, "required": ["pipelineId", "parameters"], "additionalProperties": false }`. `constraints` SHALL divalidasi terhadap field constraint yang didukung model pipeline; field tidak dikenal SHALL ditolak.
2. WHEN permintaan diterima, THEN server SHALL memvalidasi pipeline dan parameter, membuat proposal berstatus `generating`, menyimpan versi/hash target, dan segera mengembalikan `proposalId` serta `status: "generating"` tanpa menunggu inferensi AI.
3. WHEN generasi AI selesai, THEN sistem SHALL menyimpan hasil sebagai payload sementara proposal dan mengubah status menjadi `pending`; proses ini SHALL memberi tahu UI melalui event `proposal:updated`.
4. IF generasi AI gagal, THEN sistem SHALL mengubah proposal menjadi `failed`, menyimpan error terstruktur, menghapus payload sementara yang tidak diperlukan, dan memberi tahu UI melalui event `proposal:updated`. Server SHALL tidak mengubah pipeline.
5. WHEN client meminta status proposal selama atau setelah generasi, THEN `proposal_get_status` SHALL mengembalikan status terbaru dan hasil/error yang tersedia sesuai format `CallToolResult` pada Requirement 4.8.
6. WHEN pengguna membatalkan proposal regenerasi berstatus `generating`, THEN sistem SHALL secara atomik menandai proposal `rejected`, membatalkan token cancellation worker AI, dan menghentikan inferensi secepat mungkin. Worker SHALL memeriksa token cancellation sebelum memulai dan pada batas kerja yang tersedia; hasil yang tiba setelah rejection SHALL dibuang dan tidak boleh mengubah status atau pipeline. Jika provider inference tidak mendukung pembatalan langsung, sistem SHALL menghentikan task lokal dan mengabaikan hasil provider yang terlambat. Client SHALL menerima error rejection melalui `proposal_get_status` sesuai Requirement 4.9.
7. IF proposal regenerasi kedaluwarsa, THEN sistem SHALL membatalkan worker AI dengan aturan cancellation yang sama; client SHALL menerima error expiry melalui `proposal_get_status` sesuai Requirement 4.10.

### Requirement 6

**User Story:** As a pengguna MCP client, I want menjalankan atau mengeksekusi pipeline, so that eksekusi tetap mengikuti alur persetujuan aplikasi.

#### Acceptance Criteria

1. WHEN client meminta execute pipeline, THEN server SHALL menyediakan MCP tool `pipeline_execute`, dipanggil melalui `tools/call`, dengan input JSON Schema `{ "type": "object", "properties": { "pipelineId": { "type": "string", "minLength": 1 }, "parameters": { "type": "object", "properties": { "inputs": { "type": "object" }, "environment": { "type": "object" } }, "required": ["inputs"], "additionalProperties": false } }, "required": ["pipelineId", "parameters"], "additionalProperties": false }`. `inputs` dan `environment` SHALL divalidasi terhadap input dan konfigurasi runtime yang didefinisikan model pipeline; field tidak dikenal SHALL ditolak.
2. WHEN permintaan execute valid, THEN sistem SHALL membuat proposal approval berstatus `pending` dengan expiry 10 menit dan versi/hash target sebelum menjalankan operasi yang dapat mengubah pipeline, lalu segera mengembalikan `proposalId` serta `status: "pending"`.
3. WHEN pengguna menyetujui proposal execute, THEN sistem SHALL mengubah status menjadi `executing` sebelum memulai eksekusi, lalu menyimpan hasil atau error terstruktur untuk diambil client melalui `proposal_get_status`.
4. WHILE eksekusi berlangsung, THEN status proposal SHALL tetap `executing`; status ini non-terminal dan client SHALL dapat mengambilnya tanpa menerima hasil terminal prematur.
5. WHEN eksekusi selesai berhasil, THEN sistem SHALL mengubah status menjadi `approved` dan menyimpan hasil eksekusi.
6. WHEN pengguna membatalkan proposal execute berstatus `executing`, THEN backend SHALL secara atomik menandai proposal `rejected`, membatalkan token cancellation eksekusi, dan meminta Python engine menghentikan proses yang terkait. Engine SHALL menghentikan process group/job yang menjalankan pipeline dan membersihkan resource proses; hasil yang tiba setelah rejection SHALL dibuang dan tidak boleh mengubah status atau pipeline. Jika proses telah menyelesaikan commit sebelum cancellation menang atas transisi status atomik, proposal tidak boleh ditandai `rejected`; backend SHALL mempertahankan hasil terminal yang sudah committed. Client SHALL menerima hasil akhir melalui `proposal_get_status`.
7. WHEN pengguna membatalkan proposal execute sebelum eksekusi dimulai, THEN sistem SHALL menandai proposal `rejected` dan memastikan operasi tidak dijalankan.
8. IF eksekusi gagal, THEN sistem SHALL mengubah proposal menjadi `failed`, mempertahankan konsistensi data, dan melaporkan kegagalan tanpa menandai operasi sebagai berhasil. Worker SHALL melepaskan atau menghentikan process group/job yang masih berjalan.
9. IF proposal execute kedaluwarsa sebelum disetujui, THEN `proposal_get_status` SHALL mengembalikan error expiry melalui format `CallToolResult` pada Requirement 4.10.
10. WHEN client meminta status proposal execute yang berakhir dengan rejection, THEN `proposal_get_status` SHALL mengembalikan error rejection melalui format `CallToolResult` pada Requirement 4.9.

### Requirement 7

**User Story:** As a pengguna MLFlow Studio, I want menyetujui atau membatalkan proposal MCP melalui UI, so that saya mengendalikan kapan perubahan diterapkan.

#### Acceptance Criteria

1. WHEN proposal baru diterima, THEN backend SHALL emit event Tauri `proposal:created` dengan `proposalId`, sumber MCP, jenis operasi, target, ringkasan perubahan, status, `createdAt`, dan `expiresAt`. UI SHALL mendengarkan event ini dan menampilkan informasi proposal.
2. WHEN status proposal berubah, termasuk selesai generasi, approval, rejection, expiry, conflict, atau kegagalan, THEN backend SHALL emit event Tauri `proposal:updated` dengan `proposalId`, status terbaru, waktu perubahan, serta hasil/error terminal bila tersedia.
3. WHEN pengguna menyetujui proposal, THEN backend SHALL memvalidasi ulang status, expiry, target, dan versi/hash target sebelum commit.
4. WHEN proposal create disetujui, THEN backend SHALL secara atomik memastikan ID dan nama belum digunakan serta versi/hash ruang lingkup proyek masih sama dengan saat proposal dibuat. Jika salah satu pemeriksaan gagal, backend SHALL menandainya `conflict` dan menolak commit.
5. IF proposal telah kedaluwarsa, backend SHALL menandainya `expired`, menolak commit, dan memberi tahu UI serta client melalui `proposal:updated` dan status proposal.
6. IF target atau ruang lingkup proyek telah berubah sejak proposal dibuat, backend SHALL menandainya `conflict`, menolak commit secara atomik, dan memberi tahu UI serta client. Rejection conflict SHALL dikirim oleh `proposal_get_status` sebagai `CallToolResult` dengan `isError: true` dan JSON error berkode `-32009`, message `Proposal target changed`, serta `data` berisi `proposalId` dan `status: "conflict"`.
7. WHEN pengguna menolak proposal, UI SHALL memanggil command Tauri `proposal_reject` dengan input `{ proposalId: string }`; command SHALL mengembalikan `Result<ProposalStatusDto, String>` yang berisi status terbaru. Penolakan SHALL mengubah status secara atomik menjadi `rejected`, membatalkan worker aktif sesuai Requirement 5 dan 6, serta memastikan proposal tidak dapat diterapkan kemudian. Jika proposal telah terminal, command SHALL mengembalikan status terminal tanpa mengubahnya.
8. WHEN pengguna menyetujui proposal, UI SHALL memanggil command Tauri `proposal_approve` dengan input `{ proposalId: string }`; command SHALL mengembalikan `Result<ProposalStatusDto, String>` yang berisi status terbaru. Command SHALL menjalankan validasi dan mekanisme commit backend yang sama dengan Requirement 7.3–7.6. Jika proposal berada dalam status selain `pending`, telah kedaluwarsa, atau gagal pemeriksaan target/scope, command SHALL tidak melakukan commit dan mengembalikan status terminal yang sesuai.
9. Command `proposal_approve` dan `proposal_reject` SHALL didaftarkan di `commands/registry.rs`. Kedua command SHALL memvalidasi `proposalId`, menggunakan helper `AppState` fallible, dan tidak menerima payload perubahan pipeline dari UI; payload proposal hanya dibaca dari penyimpanan backend.
10. WHEN proposal memasuki status terminal, THEN sistem SHALL menghapus payload sementara—`requestedChange`, `generatedChange`, `executionParameters`, dan data temporer lain yang diperlukan hanya untuk review atau commit—paling lambat dalam 10 menit. Sistem SHALL mempertahankan metadata terminal dan hasil/error terstruktur selama 24 jam setelah terminalisasi; data yang dipertahankan tidak boleh mencakup salinan payload sementara.
11. WHEN approval atau pembatalan selesai, THEN UI SHALL memperbarui status proposal melalui event `proposal:updated`.

### Requirement 8

**User Story:** As a pengguna MLFlow Studio, I want perubahan pipeline yang berhasil disetujui memperbarui UI melalui event, so that tampilan Zustand dan StepCard tetap konsisten tanpa polling DB.

#### Acceptance Criteria

1. WHEN perubahan pipeline berhasil di-commit, THEN backend SHALL emit event Tauri yang memuat identitas pipeline dan informasi perubahan yang diperlukan.
2. WHEN frontend menerima event perubahan pipeline, THEN Zustand SHALL memperbarui state terkait pipeline.
3. WHEN perubahan memengaruhi langkah pipeline, THEN StepCard SHALL memperbarui tampilannya berdasarkan state terbaru.
4. WHEN tidak ada perubahan yang berhasil di-commit, THEN backend SHALL tidak emit event sukses.
5. WHILE MCP server aktif, THEN sinkronisasi UI untuk proposal SHALL menggunakan event `proposal:created` dan `proposal:updated`; sinkronisasi perubahan pipeline SHALL menggunakan event perubahan pipeline. Sistem SHALL tidak melakukan polling DB untuk mendeteksi proposal atau perubahan MCP.

### Requirement 9

**User Story:** As a pengguna MLFlow Studio, I want server memiliki lifecycle yang mengikuti aplikasi, so that server tidak tertinggal berjalan setelah aplikasi berhenti.

#### Acceptance Criteria

1. WHEN aplikasi memulai, THEN lifecycle aplikasi SHALL memulai MCP server sesuai konfigurasi port dan membuat token sesi baru.
2. WHEN aplikasi ditutup, THEN sistem SHALL menghentikan server, membatalkan token sesi, membatalkan worker AI aktif, menghentikan process group/job Python engine yang terkait, dan melepaskan resource jaringan.
3. IF server gagal memulai atau berhenti secara tidak terduga, THEN aplikasi SHALL menampilkan status dan error yang dapat ditindaklanjuti.
4. WHEN server dimulai ulang, THEN sistem SHALL mencegah listener atau task server duplikat, membatalkan token sesi sebelumnya, membuat token baru, memulihkan proposal dari SQLite, menjalankan cleanup/terminalisasi startup sesuai Assumptions, dan SHALL memperbarui URL endpoint aktual jika port berubah.
5. WHEN server tidak aktif, THEN request MCP SHALL gagal dengan respons koneksi yang sesuai.

### Requirement 10

**User Story:** As a maintainer, I want tiket Kanban bertahap dan rinci, so that implementasi dapat dikerjakan dan diverifikasi dalam urutan yang jelas.

#### Acceptance Criteria

1. WHEN tiket disiapkan, THEN setiap tiket SHALL mencantumkan tujuan, dependensi, file atau area yang terlibat, validasi, acceptance criteria, serta unit dan integration tests yang dijalankan test-first.
2. WHEN pekerjaan dipecah, THEN tiket SHALL mencakup tugas konkret berikut dalam urutan dependensi:

   **Tiket 10.1 — Protokol, port, dan autentikasi**
   - Tujuan: tetapkan bentuk request/response Streamable HTTP pada `/mcp`, discovery URL lengkap, fallback port, pembuatan/rotasi token sesi, penyimpanan token di memori, dan autentikasi.
   - Area: modul konfigurasi/status MCP, transport, dokumentasi koneksi.
   - Unit tests: pemilihan port pilihan dan fallback ephemeral; pembuatan token baru saat start/restart; pembatalan token saat stop; penolakan token hilang/salah; penerimaan `Authorization: Bearer <token>` yang valid; penolakan alamat non-loopback dan path selain `/mcp`.
   - Integration tests: server dapat dihubungi pada URL aktual yang diumumkan; request tanpa token dan dari luar loopback ditolak; token tidak dipersistenkan atau dicatat di log.

   **Tiket 10.2 — Lifecycle MCP server dan akses `AppState`**
   - Dependensi: 10.1.
   - Tujuan: mulai, hentikan, dan mulai ulang server tanpa task/listener duplikat; gunakan helper `AppState` fallible; pulihkan proposal dari SQLite dan terminalisasi operasi in-flight saat startup.
   - Area: lifecycle aplikasi Tauri, registry command/state, modul server, startup recovery.
   - Unit tests: error helper resource dipetakan tanpa panic; status lifecycle dan kegagalan bind tercatat; proposal `generating`/`executing` menjadi `failed`; proposal `pending` expired menjadi `expired`; cleanup metadata terminal sesuai retensi.
   - Integration tests: start/stop/restart melepaskan port; kegagalan server tidak menghentikan aplikasi; proposal terminal tetap tersedia setelah restart selama retensi.

   **Tiket 10.3 — Operasi baca dan kontrak MCP**
   - Dependensi: 10.2.
   - Tujuan: implementasikan operasi baca melalui tool dan resource MCP.
   - Area: modul MCP read operations dan akses domain yang sudah ada.
   - Unit tests: skema input `pipeline_list` dan `pipeline_get`; URI `mlflow://pipelines` dan template `mlflow://pipelines/{pipelineId}`; daftar/detail valid; ID tidak ditemukan; resource tidak tersedia.
   - Integration tests: operasi baca mengembalikan data yang sesuai dan tidak membuat proposal atau mengubah DB.

   **Tiket 10.4 — Model proposal, status asynchronous, penyimpanan, dan commit backend**
   - Dependensi: 10.2.
   - Tujuan: sediakan model proposal dan tabel SQLite melalui migrasi; ID, status, expiry 10 menit, status terminal 24 jam, pemisahan payload sementara dan metadata terminal, cleanup, startup recovery, pengambilan status, transisi `generating` dan `executing`, serta mekanisme backend approval/rejection dan commit atomik tanpa dependensi UI.
   - Area: model dan migrasi tabel proposal, penyimpanan SQLite, backend status, startup recovery, operasi commit, kontrak MCP `CallToolResult`.
   - Unit tests: transisi status valid; request langsung mengembalikan status awal; expiry dan cleanup; payload sementara dihapus sementara metadata/hasil terminal dipertahankan; startup terminalisasi proposal in-flight; rejection menghasilkan `CallToolResult` `isError: true` berkode `-32003`; expiry menghasilkan `-32004`; conflict menghasilkan `-32009`; commit dan rejection atomik.
   - Integration tests: client membuat proposal lalu mengambil status terminal tanpa request mutasi menunggu approval; proposal dan metadata terminal bertahan setelah restart sesuai retensi; backend dapat menyetujui atau menolak proposal melalui mekanisme non-UI untuk pengujian.

   **Tiket 10.5 — Proposal CRUD dan commit backend**
   - Dependensi: 10.4.
   - Tujuan: validasi create, update, delete; membuat proposal tanpa commit sebelum approval; menerapkan commit melalui backend approval dari 10.4.
   - Area: modul MCP CRUD, validasi schema/domain pipeline, adapter operasi pipeline, pemeriksaan optimistic locking dan project scope hash.
   - Unit tests: payload valid/tidak valid; field hilang/tidak dikenal; string kosong; bentuk `steps`; target hilang; tidak ada perubahan sebelum approval; pemeriksaan versi/hash untuk update/delete; pemeriksaan atomik ID, nama, dan project scope hash untuk create.
   - Integration tests: create/update/delete membuat proposal pending; reject/expiry tidak mengubah pipeline; approval menerapkan perubahan sekali; create dengan ID/nama duplikat atau project scope berubah menghasilkan conflict. Semua tests dapat dijalankan tanpa approval UI.

   **Tiket 10.6 — Proposal regenerasi AI asynchronous**
   - Dependensi: 10.4 dan 10.5.
   - Tujuan: membuat proposal `generating` segera, menjalankan regenerasi di background, menyimpan hasil sebagai payload sementara proposal, lalu mengubah status menjadi `pending` atau `failed`; membatalkan inferensi saat rejection, expiry, atau shutdown.
   - Area: adapter AI yang ada, worker generasi background, cancellation token, modul MCP proposal.
   - Unit tests: validasi parameter; pembuatan proposal sebelum inferensi selesai; transisi `generating` ke `pending`/`failed`/`rejected`; cancellation dan pembuangan hasil terlambat; versi/hash target; cleanup payload.
   - Integration tests: request segera mengembalikan `proposalId`; client dapat mengambil status selama generasi; cancellation menghentikan task lokal dan mengabaikan hasil provider terlambat; kegagalan dan rejection tidak mengubah pipeline; approval backend menerapkan hasil sekali. Semua tests dapat dijalankan tanpa approval UI.

   **Tiket 10.7 — Proposal execute**
   - Dependensi: 10.4 dan 10.5.
   - Tujuan: meminta approval sebelum operasi execute yang dapat mengubah pipeline dan melaporkan status eksekusi asynchronous; membatalkan process group/job Python engine saat rejection atau shutdown.
   - Area: adapter execute yang ada, cancellation token, kontrol process group/job, modul MCP proposal.
   - Unit tests: validasi ID/parameter; execute tidak dijalankan sebelum approval; status berubah ke `executing` sebelum eksekusi; rejection membatalkan proses; hasil terlambat dibuang; error execute tersimpan sebagai hasil gagal.
   - Integration tests: rejection/expiry tidak menjalankan execute; approval menjalankan sekali; client melihat status `executing`; cancellation menghentikan proses dan membersihkan resource; kegagalan menjaga konsistensi data. Semua tests dapat dijalankan tanpa approval UI.

   **Tiket 10.8 — Approval UI dan event lifecycle proposal**
   - Dependensi: 10.4, 10.5, 10.6, dan 10.7.
   - Tujuan: tampilkan proposal serta status lifecycle melalui event Tauri; panggil command Tauri `proposal_approve` dan `proposal_reject` yang terdaftar di `commands/registry.rs`.
   - Kontrak command:
     - `proposal_approve(proposal_id: String) -> Result<ProposalStatusDto, String>`.
     - `proposal_reject(proposal_id: String) -> Result<ProposalStatusDto, String>`.
     - Kedua command memakai `AppState` dan helper resource fallible; `ProposalStatusDto` memuat `proposalId`, `status`, `updatedAt`, serta hasil/error terminal bila tersedia. Command tidak menerima payload perubahan pipeline dari UI.
   - Area: UI approval MCP, command Tauri, registry command, listener event proposal.
   - Unit tests: event `proposal:created` menampilkan proposal; event `proposal:updated` memperbarui status; command menerima ID dan mengembalikan DTO status; UI mengirim approval/rejection; status expiry/conflict ditampilkan.
   - Integration tests: proposal masuk, diperbarui, disetujui, atau ditolak melalui UI dan status backend konsisten. Tiket ini SHALL tidak memiliki tanggung jawab implementasi atau pengujian logika commit backend.

   **Tiket 10.9 — Integrasi event perubahan pipeline dan state frontend**
   - Dependensi: 10.5, 10.8.
   - Tujuan: sinkronkan perubahan pipeline yang berhasil melalui event Tauri.
   - Area: event backend, listener frontend, Zustand, StepCard.
   - Unit tests: payload event memperbarui state terkait; status tanpa commit tidak menghasilkan event sukses.
   - Integration tests: perubahan hasil approval memperbarui UI; tidak ada polling DB untuk perubahan MCP.

   **Tiket 10.10 — Dokumentasi client dan verifikasi end-to-end**
   - Dependensi: 10.1–10.9.
   - Tujuan: dokumentasikan URL lengkap `/mcp`, port aktual, siklus hidup Bearer token, status server, nama tool dan resource, skema input, project scope create, operasi proposal asynchronous, polling status, event proposal, kontrak `CallToolResult` dan error, serta shutdown.
   - Area: dokumentasi pengguna dan test suite MCP.
   - Unit tests: validasi parser atau contoh konfigurasi jika dokumentasi memakai format yang dapat diuji.
   - Integration tests: alur konfigurasi client, operasi baca, approval/rejection, expiry, conflict, regenerasi asynchronous, cancellation, recovery setelah restart, eksekusi, dan shutdown terverifikasi terhadap server lokal.

3. WHEN tiket memiliki perubahan kode, THEN tiket SHALL mencantumkan file yang diperkirakan terlibat tanpa mengasumsikan implementasi yang belum diverifikasi.
4. WHEN tiket menyebut validasi atau pengamanan, THEN tiket SHALL mencakup validasi input, otorisasi token, batas loopback, error handling, dan perlindungan commit sesuai lingkup tiket.
5. WHEN dokumen ini dibuat, THEN tidak ada tiket SHALL didispatch atau diimplementasikan.

### Requirement 11

**User Story:** As a pengguna yang mengonfigurasi MCP client, I want dokumentasi koneksi yang aman dan jelas, so that saya dapat menghubungkan client ke server lokal.

#### Acceptance Criteria

1. WHEN dokumentasi konfigurasi dibuat, THEN dokumentasi SHALL menjelaskan transport Streamable HTTP dan URL lengkap `http://127.0.0.1:<port>/mcp`, termasuk bahwa `<port>` adalah port aktual yang diumumkan aplikasi.
2. WHEN dokumentasi konfigurasi dibuat, THEN dokumentasi SHALL mencantumkan nama MCP tools dan skema inputnya:
   - `pipeline_list`: `{}`.
   - `pipeline_get`: `{ "pipelineId": "string non-empty" }`.
   - `pipeline_create`: `{ "pipeline": { "pipelineId": "string non-empty", "name": "string non-empty", "description": "string optional", "steps": "array of valid step objects" } }`.
   - `pipeline_update`: `{ "pipelineId": "string non-empty", "changes": { "name": "string non-empty optional", "description": "string optional", "steps": "array of valid step objects optional; at least one changes field required" } }`.
   - `pipeline_delete`: `{ "pipelineId": "string non-empty" }`.
   - `pipeline_regenerate`: `{ "pipelineId": "string non-empty", "parameters": { "prompt": "string non-empty", "constraints": "object optional with only supported constraint fields" } }`.
   - `pipeline_execute`: `{ "pipelineId": "string non-empty", "parameters": { "inputs": "object required and validated against pipeline input schema", "environment": "object optional and validated against supported runtime configuration" } }`.
   - `proposal_get_status`: `{ "proposalId": "string non-empty" }`.
   - Semua object input SHALL menolak field yang tidak dikenal; validasi domain pipeline berlaku selain JSON Schema.
   - `pipeline_create` memakai seluruh kumpulan pipeline dalam database aplikasi sebagai project scope; input tidak menerima project ID.
3. WHEN dokumentasi konfigurasi dibuat, THEN dokumentasi SHALL mencantumkan resource URI `mlflow://pipelines` dan template `mlflow://pipelines/{pipelineId}`, yang dibaca melalui `resources/read`.
4. WHEN token sesi digunakan, THEN dokumentasi SHALL menjelaskan bahwa token kriptografis baru dibuat saat server start/restart, disimpan hanya di memori, dibatalkan saat server berhenti, diperoleh dari status/koneksi lokal aplikasi, dan dikirim menggunakan `Authorization: Bearer <token>` tanpa mencatat atau membagikan token secara tidak aman.
5. WHEN operasi mutasi digunakan, THEN dokumentasi SHALL menjelaskan bahwa request mengembalikan `CallToolResult` sukses dengan `isError: false`, `proposalId`, dan status awal tanpa menunggu approval atau generasi AI; status awal dapat berupa `pending` atau `generating`, status aktif eksekusi `executing`, dan status terminal dapat diambil melalui `proposal_get_status`.
6. WHEN proposal ditolak, kedaluwarsa, atau target berubah, THEN dokumentasi SHALL menjelaskan bahwa `proposal_get_status` mengembalikan `CallToolResult` dengan `isError: true` dan `content` JSON error terstruktur, bukan JSON-RPC protocol error envelope. Dokumentasi SHALL mencantumkan code `-32003`, `-32004`, dan `-32009`, message masing-masing `Proposal rejected by user`, `Proposal expired`, dan `Proposal target changed`, serta `data` berisi `proposalId` dan status terminal terkait.
7. WHEN dokumentasi menjelaskan event, THEN dokumentasi SHALL menjelaskan event Tauri `proposal:created` dan `proposal:updated` untuk lifecycle proposal serta event perubahan pipeline untuk commit yang berhasil.
8. IF konfigurasi atau client tidak kompatibel, THEN dokumentasi SHALL menjelaskan cara memeriksa status server dan menemukan error konfigurasi.
9. WHEN dokumentasi diterbitkan, THEN instruksi SHALL sesuai dengan perilaku server yang telah diverifikasi melalui tests.