# 🧠 Memory System — Persistent AI Memory Layer

> **Lokasi File:** `/mnt/D/Obsidian/Project1/SkripsiML/Memory/03-Memory-System.md`  
> **Source of Truth:** `src-tauri/src/db/memory/`, `src-tauri/src/ai/memory/`, `src-tauri/src/db/schema.rs`

## Konsep Dasar

AI tidak di-retrain, melainkan **mengingat pengalaman** melalui basis data lokal SQLite (`app.db`). Saat menghadapi dataset atau kasus baru, AI mengambil (retrieve) memori relevan dan menginjeksikannya sebagai konteks tambahan ke dalam prompt AI (teknik RAG lokal hemat token).

```
Kasus Baru / Dataset Masuk
    ↓
Query Memory Relevan di SQLite (via Rust Backend):
    ├── Episodic: Eksperimen masa lalu pada dataset serupa
    ├── Procedural & Library Steps: Resep script Python terbukti sukses
    ├── Failure: Riwayat eror untuk dicegah
    └── Chat Context: Preferensi & gaya kerja pengguna
    ↓
Inject Konteks ke System/User Prompt AI (Two-Step Sequential Planning)
    ↓
Eksekusi Script di Python Sidecar Kernel
    ├── BERHASIL & APPROVED → Simpan ke procedural_memory + episodic_memory
    └── GAGAL RUNTIME → Simpan ke failure_memory (jika 2x+ berulang, buat draf prompt_patches)
```

---

## 5 Jenis Memory AI

### 1. Episodic Memory ("Buku Harian Eksperimen ML")
Merekam ringkasan eksperimen satu sesi proyek secara utuh: dataset hash, problem type, algoritma terpilih, tahapan pipeline yang dilalui, hingga evaluasi akurasi akhir.
- **Tabel:** `episodic_memory`
- **Tujuan:** Merekomendasikan problem type dan algoritma saat user mengunggah dataset baru yang memiliki karakteristik serupa.

### 2. Procedural Memory & Library Steps ("Buku Resep Script Python")
Menyimpan script transformasi Python yang terbukti sukses dijalankan tanpa eror dan disetujui pengguna.
- **Tabel:** `procedural_memory`
- **Fitur Khusus:**
  - `is_user_created = 1`: Custom step buatan pengguna, diprioritaskan saat retrieval.
  - `is_library_validated = 1`: Langkah tervalidasi yang masuk ke **Procedural Library**, otomatis diinjeksikan ke dalam rencana pipeline via `inject_validated_library_steps`.
  - `avg_improvement`: Riwayat peningkatan metrik performa data saat script digunakan.

### 3. Failure Memory ("Catatan Eror & Solusi Perbaikan")
Mencatat exception runtime Python sidecar (`MemoryError`, `ValueError`, `KeyError`, dll.) beserta traceback dan rekomendasi resolusinya.
- **Tabel:** `failure_memory`
- **Tujuan:** Diinjeksikan ke prompt perancangan kode untuk mencegah AI mengulangi pola penulisan kode yang pernah gagal pada kondisi data serupa.

### 4. Prompt Patches ("Self-Learning Human-in-the-Loop")
Draf usulan modifikasi system prompt yang dihasilkan otomatis oleh AI saat mendeteksi kegagalan bertipe serupa berulang (>= 2 kali).
- **Tabel:** `prompt_patches`
- **Prinsip Human-in-the-Loop:** Patch berstatus `pending` dan hanya diterapkan ke template prompt setelah pengguna meninjau dan menekan tombol *Approve* di UI Review Modal.

### 5. Chat Context Memory ("Preferensi & Konteks User Mem0")
Menyimpan preferensi pengguna (misal target metrik favorit, preferensi scaler, gaya bahasa) yang diekstraksi dari riwayat percakapan.
- **Tabel:** `chat_context_memory`
- **Karakteristik:** Memiliki `relevance_score` dengan mekanisme penyusutan nilai seiring waktu (*temporal decay*) agar konteks yang sudah tidak relevan tidak membebani token prompt.

---

## Arsitektur Modular Backend Rust (`src-tauri/src/db/memory/`)

Logika persistensi dan retrieval memori dikelola terpusat di backend Rust, didekomposisi menjadi 6 submodul:

| Submodul | Tanggung Jawab Utama |
|---|---|
| `episodic.rs` | Simpan riwayat sesi final, query eksperimen serupa berdasarkan dataset hash & problem type. |
| `procedural.rs` | Simpan resep script berhasil, kelola Procedural Library steps, query reusable steps. |
| `failures.rs` | Rekam eror runtime sidecar, hitung `occurrence_count`, deteksi pengulangan eror. |
| `patches.rs` | Generate usulan prompt patch saat eror berulang, review approve/reject patch. |
| `chat.rs` | Upsert, get, dan delete preferensi konteks chat beserta evaluasi decay score. |
| `stats.rs` | Agregasi statistik memori (`cmd_get_memory_stats`, `cmd_get_library_stats`). |

---

## Integrasi dengan Two-Step Sequential Planning

Dalam perencanaan pipeline (TICK-911):
1. **Step A (Struktur Pipeline):** Menentukan urutan jenis step (`step_type`).
2. **Step B (Penyelarasan Metode & Parameter):** Menggabungkan profil statistik deterministik `ColumnAdvisorResult` dari Python sidecar dan resep teruji dari `procedural_memory`. AI merekomendasikan teknik preprocessing dengan alasan faktual dan mengutip bukti numerik nyata.
3. **Library Steps Injection:** `inject_validated_library_steps` menyisipkan otomatis step dari Procedural Library jika cocok dengan karakteristik dataset.

---

## Experience Memory (Cross-Session Template per Step)

Memory pengalaman lintas sesi memakai **template per jenis step**, bukan satu template utuh yang dipaksa untuk seluruh pipeline. Dokumen ini adalah pemilik desain; keputusan berlaku dikunci di DEC-048 (dua arm) dengan DEC-041 s/d DEC-047 sebagai kontrak pendukung.

### Alur per step

```text
Step akan dibuat
    ↓
Bentuk konteks aman (problem type, tipe fitur, missing value, step sebelumnya, capability library)
    ↓
Retrieval template dari dataset lain yang kompatibel
    ├── cocok & render & validasi AST lolos
    │     → renderer deterministik, tanpa LLM, token step = 0
    └── tidak cocok / incompatible / render gagal / validasi gagal
          → AI membuat step itu saja (token dicatat, fallback_used = true)
```

Satu pipeline boleh campuran, misalnya `load_data` template, `preprocessing` template, `training` fallback AI, `evaluation` template. Fallback AI tetap melewati validasi AST; jika AI juga gagal, step dilaporkan gagal dan tidak dieksekusi. Template disimpan versioned dan immutable; perubahan menghasilkan versi baru, bukan menimpa versi lama. Cache generasi memakai key `sha256(dataset_fp + arm + step_type + model_id + prompt_hash + template_version + seed)`.

### Field record per step

```text
step_type
render_mode         = template | ai | user_edit
template_id         = nullable
template_version    = nullable
fallback_used       = true | false
fallback_reason     = no_match | incompatible | render_failed | validation_failed
token_input, token_output, llm_calls
```

`token = 0` hanya sah bila jalur template benar-benar tidak memanggil LLM; nilai tidak terukur dicatat `NULL`. Token level pipeline adalah jumlah token semua step, ditambah token lapisan penjelasan AI (read-only, ber-cache) sesuai DEC-046.

### Dua arm pengukuran

| Arm | Perilaku |
|---|---|
| A `ai_only` | Setiap step pipeline dibuat AI tanpa template dan tanpa pengalaman lintas sesi. |
| C `memory_fallback` | Setiap step mencari template lintas sesi; cocok → render deterministik, tidak cocok → AI hanya untuk step itu. |

Arm `library_only` dan H3 dicabut. Klaim dibatasi pada sistem memory dengan fallback AI, bukan keunggulan retrieval dibanding library template statis.

### Hipotesis

```text
H1 (utama):    total token arm C < total token arm A.
H2 (sekunder): kualitas C non-inferior terhadap A:
               penurunan f1_weighted ≤ 0,02 absolut.
```

Token planning Step A/B tidak dihitung: kedua arm memakai planning yang sama. Yang diukur adalah token pembuatan kode per step dan token penjelasan.

### Protokol

- Unit analisis = dataset; 50 dataset klasifikasi. Regresi, clustering, dan anomaly detection tidak diuji (DEC-049).
- Rotasi *leave-one-dataset-out*: saat Dataset X diuji, memory hanya membaca evaluasi 49 dataset lain; Dataset X dilarang masuk retrieval rotasi itu.
- Tiga kandidat pipeline per arm per dataset; satu dipilih lewat `cv_selection`, lalu dievaluasi sekali pada holdout test.
- *Seed pass* tanpa LLM mengevaluasi pustaka 10 template klasifikasi pada seluruh dataset: 500 evaluasi. Dua arm: 300 evaluasi (150 per arm). Total 900 evaluasi dan 100 penjelasan.
- Split 80/20 dan 5-fold CV, seed 42; metrik seleksi dan test dibekukan sebelum eksperimen.
- Harness `experience_bench` dengan subcommand `seed`/`generate`/`evaluate`/`report`; `evaluate` read-only tanpa LLM.
