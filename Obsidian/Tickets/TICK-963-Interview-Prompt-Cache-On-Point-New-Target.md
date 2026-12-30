# TICK-963 — Cache Prompt Interview, Jawaban On-Point, Analisis Tujuan Klasifikasi, dan Dukungan Target Baru Berlabel

**Status:** 🟡 Implementasi selesai (verifikasi otomatis lulus; verifikasi desktop/provider nyata menunggu konfirmasi pengguna)
**Prioritas:** High
**Domain:** Objective Interview / AI Prompt Engine / Rust Backend / Frontend UI
**Tanggal dibuat:** 2026-12-24
**Dependency:** [[TICK-956-Data-Labeling-Step]] (engine `data_labeling` + `LabelTransform`), [[TICK-960-Single-Source-Algorithm-Catalog-And-Interview-Guard]] (guard katalog algoritma), [[TICK-961-Interview-Chat-Cancel]] (alur cancel/Stop interview)
**Terkait:** `ADHOC-035`

## Tujuan

Meningkatkan kualitas Objective Interview tanpa membangun ulang engine pelabelan yang sudah ada:

1. Template prompt `.md` interview dibaca dari disk **sekali** lalu di-cache di memori proses; invalidasi saat prompt patch disetujui.
2. Riwayat interview dikirim sebagai **native multi-turn messages** ke provider, bukan JSON di dalam satu user prompt.
3. Balasan AI lebih **on-point** terhadap pesan terakhir, tidak dipaksa mengulang empat pilar di setiap jawaban.
4. Mode discovery tujuan klasifikasi memberi **3–5 kandidat tujuan yang jelas**, berbasis bukti profil dataset, termasuk opsi target baru.
5. Target klasifikasi boleh berupa **kolom baru yang belum ada di dataset**, dengan `target_label_transform` wajib dan tervalidasi sebelum objective disimpan.
6. Chip pertanyaan awal dan pesan sambutan statis di UI disesuaikan dengan aplikasi yang **klasifikasi-only** dan mendukung target baru.

## Latar Masalah (Kondisi Saat Ini)

1. **Prompt `.md` dibaca ulang setiap pesan**
   - `src-tauri/src/commands/pipeline/interview.rs`: `build_interview_system_prompt()` memanggil `render_step_prompt("chat/interview.system.md", "engineering", ...)`; `build_interview_user_prompt()` memanggil `render_prompt("chat/interview.user.md", ...)`.
   - `src-tauri/src/ai/engine/prompt_engine.rs`: `render_prompt()` → `load_prompt()` → `std::fs::read_to_string(...)` tanpa cache. `render_step_prompt_with_memory()` juga membaca `ai-reference/skills/engineering-ai-engineer.md` dan `ai-reference/preprocessing/preprocessing-guide.md` tiap panggilan, padahal `interview.system.md` tidak memakai `{{skill_reference}}`.
2. **Riwayat bukan percakapan native**
   - `interview_chat_core()` menserialisasi `history: Vec<InterviewChatMessage>` menjadi `history_json`, lalu memasukkannya ke `interview.user.md` lewat `{{history_json}}`.
   - `src-tauri/src/ai/providers/router.rs` hanya punya `route(prompt, system)`; `router9_client.rs` dan `openai.rs` selalu mengirim dua message: `system` + satu `user`.
   - Model melihat riwayat sebagai data JSON, bukan giliran percakapan, sehingga konteks lanjutan mudah hilang.
3. **Prompt memaksa format template**
   - `ai-reference/prompts/chat/interview.system.md` mewajibkan empat pilar analisis, heading `###`, numbered/nested bullet, bold, backtick, dan blok `json:spec` di setiap balasan.
   - `ai-reference/prompts/chat/interview.user.md` meminta AI “menganalisis riwayat percakapan” dan menulis analisis Markdown, sehingga balasan cenderung panjang dan berulang.
4. **Discovery tujuan belum kuat**
   - Prompt belum memberi format kandidat tujuan klasifikasi yang konkret saat user bertanya “apa yang bisa diklasifikasi?”.
   - Aturan target baru sudah ada di `interview.system.md`, tetapi belum menjadi alur utama dan belum divalidasi backend.
5. **Target baru belum tervalidasi di backend**
   - `src-tauri/src/commands/pipeline/objective.rs`: `normalize_objective_spec()` hanya menormalisasi/memvalidasi algoritma. `cmd_finalize_objective()` menyimpan `ObjectiveSpec` tanpa memeriksa apakah `target_column` ada di profil atau apakah transform label untuk target baru lengkap.
6. **Starter prompt tidak sesuai domain aplikasi**
   - `src/features/objective/components/ObjectiveInterview.tsx`: `STARTER_PROMPTS` masih menawarkan clustering (“mengelompokkan data”) dan “faktor/kolom paling berpengaruh”, padahal aplikasi hanya mendukung klasifikasi.
   - Pesan sambutan awal belum menjelaskan bahwa target boleh kolom baru dengan pelabelan lokal.

## Keputusan Desain yang Disepakati

Pendekatan yang dipilih adalah perubahan sedang tanpa menyimpan state interview ke SQLite:

- Cache template prompt di memori proses.
- Native multi-turn messages di router/provider.
- Rewrite prompt interview agar ringkas, on-point, dan discovery-oriented.
- Validasi target baru/label transform di backend.
- Perbarui starter prompt + pesan sambutan statis di frontend.
- **Reuse** `LabelTransform`, `data_labeling`, dan `build_label_transform_instruction()` dari TICK-956; jangan membuat engine pelabelan baru.
- Tidak menambah dependency baru.

## Ruang Lingkup Implementasi

### 1. Cache Template Prompt (`src-tauri/src/ai/engine/prompt_engine.rs`)

- Tambah cache in-memory process-level untuk hasil `load_prompt()` (template yang sudah di-strip frontmatter), key = path relatif prompt, misalnya `OnceLock<RwLock<HashMap<String, String>>>`.
- `load_prompt(relative_path)`:
  1. Cek cache; jika ada, kembalikan clone tanpa menyentuh disk.
  2. Jika belum ada, baca lewat `prompt_paths()` seperti sekarang, strip frontmatter, simpan ke cache, lalu kembalikan.
  3. Jika semua path gagal, kembalikan error yang sama (`Prompt tidak ditemukan: ...`); jangan menyimpan hasil gagal ke cache.
- `render_prompt()` tetap melakukan interpolasi variabel per panggilan; yang di-cache hanya isi template mentah, bukan hasil render dengan variabel dinamis.
- Tambah fungsi publik internal (mis. `pub(crate) fn invalidate_prompt_cache()` / `clear_prompt_cache()`) untuk mengosongkan cache.
- `src-tauri/src/commands/memory.rs`: panggil invalidasi cache setelah `cmd_review_prompt_patch()` menulis file prompt yang disetujui (dan juga aman dipanggil saat approve/reject selesai). Tujuannya agar perubahan prompt dari UI langsung terbaca pada panggilan berikutnya.
- `src-tauri/src/commands/pipeline/interview.rs`: ganti `build_interview_system_prompt()` dari `render_step_prompt(...)` menjadi `render_prompt("chat/interview.system.md", &[("supported_algorithms", ...)])` agar tidak ikut membaca skill/guide yang tidak dipakai interview.

Catatan penting: provider HTTP bersifat stateless, jadi system prompt tetap dikirim pada setiap request. Cache ini menghemat pembacaan file `.md` dari disk, bukan menghilangkan pengiriman prompt ke provider.

### 2. Native Multi-Turn Messages (`router.rs`, provider clients, `interview.rs`)

- Tambah tipe pesan provider yang sederhana, misalnya `ProviderMessage { role: String, content: String }` atau enum role `system | user | assistant`, di `src-tauri/src/ai/providers/router.rs` (jangan mengikat lapisan provider ke model pipeline interview).
- Tambah method router, misalnya `route_messages(&self, _task: TaskType, system: &str, messages: &[ProviderMessage]) -> anyhow::Result<RouterResponse>`:
  - Susun array final: `[system (jika tidak kosong), ...messages]`.
  - Pertahankan perilaku fallback provider, pencatatan `usage`, `provider`, `prompt_tokens`, `completion_tokens`, dan klasifikasi error yang sama seperti `route()`.
- Tambah `complete_messages(system, messages)` pada `NineRouterClient` (`router9_client.rs`) dan `OpenAIClient` (`openai.rs`):
  - Kirim array `messages` langsung ke endpoint `/chat/completions` dengan format OpenAI-compatible: `{ "role": "...", "content": "..." }`.
  - `complete(prompt, system)` yang lama boleh mendelegasikan ke `complete_messages` dengan satu user message agar caller lain tidak berubah.
  - Pertahankan `temperature: 0.2`, timeout, `max_tokens` OpenAI, dan penanganan error yang ada.
- `src-tauri/src/commands/pipeline/interview.rs`:
  - `interview_chat_core()` tidak lagi membuat `history_json`.
  - Susun `messages` dari `history` (hanya role `user`/`assistant`, abaikan role tidak valid) lalu tambahkan pesan user terbaru hasil render `interview.user.md` (berisi `profile_json` + pesan terbaru).
  - Panggil `router.route_messages(TaskType::DataAnalysis, &system_prompt, &messages)` dan tetap bungkus dengan `cancel_guard.run_cancellable(...)` agar Stop/Cancel TICK-961 tetap bekerja.
  - Pastikan `track_usage` hanya dipanggil saat respons sukses dan tidak berubah saat dibatalkan.
- `ai-reference/prompts/chat/interview.user.md`:
  - Hapus placeholder `{{history_json}}` dan instruksi “analisis riwayat percakapan” yang memaksa dump JSON.
  - Sederhanakan menjadi konteks `PROFIL DATASET: {{profile_json}}` + `PESAN PENGGUNA TERBARU: {{message}}` + instruksi singkat untuk menjawab pesan terbaru sesuai `interview.system.md`.

### 3. Rewrite Prompt Interview (`ai-reference/prompts/chat/interview.system.md`)

Naikkan versi prompt (mis. `version: 7`) dan tulis ulang dengan struktur:

- **Peran:** konsultan ML klasifikasi yang membantu user menemukan tujuan klasifikasi yang layak dan spesifik.
- **Aturan on-point:**
  - Jawab langsung pertanyaan/pesan terakhir user.
  - Jangan mengulang empat pilar analisis di setiap balasan; gunakan bagian yang relevan saja.
  - Hindari format kaku yang memaksa heading/bullet di semua jawaban; gunakan Markdown seperlunya.
  - Ajukan maksimal satu pertanyaan lanjutan yang benar-benar diperlukan.
  - Jangan mengklaim user setuju sebelum user benar-benar menyatakan setuju.
  - Jangan mengarang statistik, korelasi, proporsi kelas, atau nama kolom; kutip hanya bukti dari `profile_json`.
- **Mode discovery tujuan klasifikasi:** jika user bertanya “apa yang bisa diklasifikasi?”, “belum tahu targetnya”, atau meminta rekomendasi, berikan **3–5 kandidat tujuan klasifikasi**. Setiap kandidat minimal memuat:
  - tujuan klasifikasi yang jelas dan spesifik;
  - target: kolom yang sudah ada **atau** nama kolom target baru;
  - alasan berbasis bukti nyata dari `profile_json` (nama kolom, tipe, distribusi/contoh yang tersedia);
  - risiko (imbalance, kelas terlalu kecil, leakage, label noise, atau data tidak cukup);
  - jika target baru: metode pelabelan lokal yang disarankan dan sumber kolomnya.
- **Aturan target baru (first-class):**
  - Tegaskan `target_column` **boleh nama kolom baru yang belum ada** di dataset.
  - Jika target baru, `target_label_transform` **wajib** diisi, bukan `null`/`none`.
  - `transform_type` yang didukung: `binary_threshold`, `mapping`, `keyword_rules`, `lexicon_sentiment`.
  - Isi `column` dengan kolom sumber yang benar-benar ada di dataset, `classes` berisi minimal 2 kelas unik, dan `rule_summary` yang menjelaskan aturan/kata kunci/lexicon yang disepakati; isi field pendukung seperti `threshold`, `operator`, `label_true`, `label_false` bila relevan.
  - Jangan menjadikan teks bebas/kolom fitur mentah sebagai target tanpa rencana pelabelan yang jelas.
  - Larang kandidat buruk: kolom ID, timestamp unik, kolom near-unique, kolom yang membocorkan target lain, atau teks bebas tanpa rencana labeling.
- **Batasan klasifikasi:** `problem_type` hanya `binary_classification` atau `multiclass_classification`; jangan menyarankan clustering/regresi.
- **Katalog algoritma:** pertahankan injeksi `{{supported_algorithms}}` dan larangan menyarankan algoritma di luar daftar.
- **Kontrak metadata:** pertahankan blok `json:spec` di akhir balasan, tepat satu blok, tanpa teks setelahnya. `parse_markdown_and_meta()` tetap menjadi parser kontrak ini.
- Contoh `json:spec` untuk target baru harus menunjukkan `target_label_transform` yang lengkap, bukan hanya contoh target lama.

### 4. Validasi Backend Target Baru & Label Transform (`objective.rs` / `interview.rs`)

- Tambah helper validasi murni (mis. `validate_objective_target(spec: &ObjectiveSpec, profile: &DatasetProfile) -> Result<(), String>`) yang dapat diuji tanpa Tauri state.
- Aturan validasi:
  1. `target_column` setelah trim tidak boleh kosong.
  2. Tentukan apakah `target_column` sudah ada di `profile.columns`.
  3. Jika **target baru** (tidak ada di `profile.columns`):
     - `target_label_transform` wajib `Some`.
     - `transform_type` setelah trim harus salah satu dari `binary_threshold`, `mapping`, `keyword_rules`, `lexicon_sentiment`; tolak kosong, `none`, atau tipe tidak dikenal.
     - `transform.column` wajib non-kosong dan harus ada di `profile.columns`.
     - Jumlah label kelas minimal 2 unik dan non-kosong. Ambil dari `classes` bila diisi; untuk `binary_threshold` boleh dari pasangan `label_true` + `label_false` bila `classes` kosong. Jika kurang dari 2, tolak.
     - `rule_summary` wajib non-kosong agar rencana pelabelan dapat diteruskan ke planner.
     - Untuk `binary_threshold`, `threshold` harus angka valid dan `operator` harus salah satu `>=`, `>`, `<=`, `<`; `label_true` dan `label_false` tidak boleh sama/ kosong bila dipakai sebagai sumber kelas.
  4. Jika **target sudah ada**:
     - Tanpa `target_label_transform` atau `transform_type = none`: valid.
     - Jika transform aktif diberikan, validasi `transform_type` yang didukung, `column` ada di profil, dan bila `classes` diisi minimal 2 kelas unik.
  5. Pesan error harus jelas dalam Bahasa Indonesia, menyebut field yang bermasalah (mis. “Target baru `sentiment` membutuhkan `target_label_transform`”, “Kolom sumber `ulasan` tidak ada di dataset”, “Transformasi label membutuhkan minimal 2 kelas”).
- Integrasi:
  - `cmd_finalize_objective()` di `objective.rs`: ambil `DatasetProfile` aktif dari session, jalankan `normalize_objective_spec()` lalu `validate_objective_target()` sebelum menyimpan ke DB/session. Tolak dengan `Err(String)` bila tidak valid; jangan menyimpan spec parsial.
  - `interview_chat_core()` di `interview.rs`: bila `meta.spec` ada, lakukan validasi yang sama sebelum mengembalikan respons selesai; bila `is_complete` dan spec tidak valid, kembalikan error yang dapat ditindaklanjuti (atau jangan tandai selesai) sehingga UI tidak menyimpan spec invalid. Minimal `cmd_finalize_objective` tetap menjadi gerbang keras terakhir.
- Jangan mengubah kontrak `ObjectiveSpec`/`LabelTransform` yang sudah ada kecuali field opsional yang memang diperlukan; engine `data_labeling` TICK-956 tidak diubah.

### 5. Starter Prompt & Pesan Sambutan (`ObjectiveInterview.tsx`)

- Ganti `STARTER_PROMPTS` agar sesuai klasifikasi-only dan target baru, misalnya:
  1. “Apa saja yang bisa saya klasifikasikan dari dataset ini?” → minta 3–5 kandidat tujuan klasifikasi.
  2. “Saya belum tahu targetnya, sarankan tujuan klasifikasi yang paling masuk akal.”
  3. “Saya ingin membuat target baru dari kolom yang ada.” → minta saran target baru + aturan pelabelan.
  4. “Saya sudah punya tujuan, bantu tentukan target dan kelasnya.”
  5. “Bantu saya menentukan kelas dan aturan pelabelan untuk target baru.”
- Hapus chip yang menyebut clustering/pengelompokan dan “faktor atau kolom paling berpengaruh”.
- Perbarui pesan sambutan statis (tanpa panggilan AI) saat `history.length === 0` agar menjelaskan:
  - dataset siap dianalisis;
  - target boleh kolom yang sudah ada **atau kolom target baru**;
  - target baru akan memakai pelabelan lokal deterministik.
- Jangan mengubah perilaku Stop/Cancel, reset chat, transfer history ke chat utama, atau guard `projectGeneration` dari TICK-961.
- Perbarui tes frontend yang masih mengklik label starter lama.

## Acceptance Criteria

1. Setelah `load_prompt()` pertama kali untuk suatu path, panggilan berikutnya mengembalikan template dari cache tanpa membaca disk; `invalidate_prompt_cache()` memaksa pembacaan ulang.
2. `cmd_review_prompt_patch()` yang menyetujui patch prompt menginvalidasi cache sehingga perubahan prompt langsung terlihat.
3. `build_interview_system_prompt()` memakai `render_prompt()` dan tidak membaca `engineering-ai-engineer.md`/`preprocessing-guide.md` per pesan interview.
4. Request interview ke provider berisi array native `messages` dengan urutan `system`, riwayat `user`/`assistant`, lalu pesan user terbaru; tidak ada dump `history_json` di prompt.
5. `interview.system.md` tidak lagi mewajibkan empat pilar/format kaku di setiap balasan; balasan on-point dan maksimal satu pertanyaan lanjutan.
6. Pertanyaan discovery (“apa yang bisa diklasifikasi?”) menghasilkan 3–5 kandidat tujuan yang memuat target lama/baru, alasan dari profil, risiko, dan metode labeling untuk target baru.
7. `target_column` baru yang belum ada di dataset diterima hanya jika `target_label_transform` lengkap dan valid; target baru tanpa transform, dengan kolom sumber tidak ada, atau dengan kelas < 2 ditolak dengan pesan jelas.
8. `cmd_finalize_objective()` tidak menyimpan `ObjectiveSpec` invalid ke DB/session.
9. Starter prompt dan pesan sambutan UI tidak menyebut clustering/faktor berpengaruh, serta menjelaskan opsi target baru dan pelabelan.
10. Alur Stop/Cancel TICK-961, transfer history ke chat utama, dan kontrak blok `json:spec` tetap berfungsi.
11. Tidak ada dependency baru; command Tauri yang sudah ada tidak berubah nama/kontraknya.

## Rencana Tes

### Rust

- `prompt_engine.rs`: tes cache hit (file hanya dibaca sekali) dan invalidasi cache; tes `render_prompt` tetap menginterpolasi variabel berbeda dari template yang sama.
- `interview.rs`:
  - tes `interview_chat_core` dengan fake provider yang menangkap body request: pastikan `messages` berisi system + history + pesan terbaru dengan role benar, dan tidak ada `history_json`.
  - tes existing cancel/Stop tetap lulus tanpa usage/session mutation.
  - tes build prompt tidak memuat konten skill/guide yang tidak dipakai (bila relevan).
- `objective.rs`:
  - target lama tanpa transform valid;
  - target baru dengan `keyword_rules`/`lexicon_sentiment`/`binary_threshold` lengkap valid;
  - target baru tanpa transform ditolak;
  - target baru dengan `transform_type = "none"` ditolak;
  - kolom sumber transform tidak ada di profil ditolak;
  - kelas < 2 ditolak;
  - `binary_threshold` dengan `label_true`/`label_false` valid.
- `router.rs` / provider client: tes `route_messages` mengirim array native messages dan fallback tetap menghitung calls/usage.

### Frontend

- `ObjectiveInterview.test.tsx`: starter prompt baru tampil, klik chip mengirim pesan, pesan sambutan menyebut target baru/pelabelan, tidak ada teks clustering/faktor berpengaruh; tes lama disesuaikan tanpa menghapus cakupan Stop/Cancel dan transfer history.
- `interview.service.test.ts`: tetap memastikan history hanya `{ role, content }` dan `interviewId` dikirim.

### Verifikasi yang Diharapkan

```bash
cargo test --manifest-path src-tauri/Cargo.toml --lib
npx tsc --noEmit
npm test
npm run build
graphify update .
```

Uji manual desktop/provider nyata: kirim pertanyaan discovery, lanjutkan beberapa turn, minta target baru, pastikan spec final memuat `target_label_transform` dan pipeline planner mengusulkan `data_labeling` sebelum `split_data`.

## Di Luar Ruang Lingkup

- Persistensi/resume state interview ke SQLite atau `.mlflow` setelah reload.
- Integrasi long-term memory (`chat_context_memory`/`memory_retriever`) ke interview.
- Streaming token respons interview.
- Perubahan engine `data_labeling` atau format `LabelTransform` dari TICK-956.
- Perubahan katalog algoritma atau planner pipeline di luar konsumsi `target_label_transform` yang sudah ada.
- Perubahan global temperature/provider di luar kebutuhan native messages.
- Perubahan resolusi path/bundling `ai-reference` atau fallback path hardcoded di `prompt_paths()`.

## Catatan Risiko

- System prompt tetap dikirim setiap request karena API provider stateless; cache hanya menghilangkan pembacaan disk.
- Cache harus diinvalidasi setiap kali file prompt diubah lewat jalur aplikasi; jika ada jalur patch lain di masa depan, panggil invalidasi yang sama.
- Validasi target baru harus menerima format lama yang valid dari TICK-956 (mis. `binary_threshold` dengan `label_true`/`label_false`) agar tidak memecahkan spec yang sudah ada.
- Perubahan prompt harus menjaga kontrak `json:spec` agar `parse_markdown_and_meta()` tidak rusak.

## Verifikasi

**2026-12-27 — selesai di commit `179bf3c` (`feat(interview): cache prompts, native multi-turn, validate new targets`, 11 file):**

- Cache prompt: `OnceLock<RwLock<HashMap<String, String>>>` di `prompt_engine.rs`, hanya hasil sukses di-cache, `invalidate_prompt_cache()` dipanggil dari `cmd_review_prompt_patch()`; tes cache hit/invalidasi/interpolasi lulus.
- Native multi-turn: `ProviderMessage`, `Router9::route_messages()`, `complete_messages()` di `NineRouterClient`/`OpenAIClient`; `route()` lama tetap delegasi satu user message. `interview_chat_core()` mengirim system + history valid + user terbaru tanpa `history_json`, tetap dibungkus `cancel_guard.run_cancellable`; tes body request native dan cancel tetap lulus.
- Prompt: `interview.system.md` v7 (on-point, discovery 3–5 kandidat, target baru first-class, katalog algoritma via `{{supported_algorithms}}`, kontrak `json:spec`) dan `interview.user.md` v3 (`profile_json` + `message` saja); `build_interview_system_prompt()` memakai `render_prompt()`.
- Validasi: `validate_objective_target()` di `objective.rs` dipanggil `cmd_finalize_objective()` dan `interview_chat_core()`; target lama/lama+none valid, target baru wajib transform didukung + kolom sumber ada + `rule_summary` + >=2 kelas unik (termasuk pasangan `label_true`/`label_false` untuk `binary_threshold`) + threshold finite/operator valid; spec invalid dengan `is_complete=true` ditolak, `is_complete=false` membuang `meta.spec`.
- UI: 5 starter prompt klasifikasi-only + sambutan menyebut target baru & pelabelan lokal deterministik; tes starter prompt/klik kirim lulus.
- Perintah verifikasi: `cargo test --manifest-path src-tauri/Cargo.toml --lib` **446 lulus**, `npx tsc --noEmit` bersih, `npm test -- --run` **59 file / 481 tes lulus**, `npm run build` sukses, `graphify update .` (4708 node, 11897 edge).
- Belum dijalankan: uji manual desktop/provider nyata (pertanyaan discovery, multi-turn, target baru -> spec final memuat `target_label_transform`, planner mengusulkan `data_labeling` sebelum `split_data`).
