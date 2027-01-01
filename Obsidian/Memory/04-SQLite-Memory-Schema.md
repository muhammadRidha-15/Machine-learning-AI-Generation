# Dokumentasi Basis Data & Sistem Memori AI (SQLite Memory Layer)

> **Lokasi File:** `/mnt/D/Obsidian/Project1/SkripsiML/Memory/04-SQLite-Memory-Schema.md`  
> **Status:** Referensi Resmi Sistem Memori AI Phase 5  
> **Target Sub-Sistem:** AI Long-Term Memory (Episodic, Procedural, Failure, Prompt Patches, Chat Context)

---

## 1. Konsep Dasar Sistem Memori AI

Aplikasi **MLFlow Studio** menerapkan arsitektur memori lokal berbasis SQLite (`app.db`) tanpa perlu melakukan fine-tuning ulang model AI. Pengetahuan masa lalu disajikan kembali ke AI melalui teknik RAG (*Retrieval-Augmented Generation*) beranggaran token hemat (< 1000 token).

```
 ┌─────────────────────────────────────────────────────────────┐
 │                      Siklus Memori AI                       │
 └─────────────────────────────────────────────────────────────┘
                               │
               [ Pengguna Input Dataset / Objective ]
                               │
                               ▼
            [ Query SQLite Memory (RAG-like Search) ]
             - Episodic (Eksperimen masa lalu)
             - Procedural (Resep script Python terbukti)
             - Failure (Pencegahan pola eror berulang)
             - Chat Context (Preferensi & gaya user)
                               │
                               ▼
               [ Injeksi Konteks ke System Prompt ]
                               │
                               ▼
                     [ Eksekusi Pipeline ]
                               │
          ┌────────────────────┴────────────────────┐
          ▼                                         ▼
      [ BERHASIL ]                              [ GAGAL ]
          │                                         │
    Simpan ke:                                Simpan ke:
    - procedural_memory                       - failure_memory
    - episodic_memory                         - prompt_patches (jika 2x+)
```

---

## 2. Penjelasan Lengkap Tabel SQLite & Kolom

### 2.1 Tabel `episodic_memory` ("Buku Harian Eksperimen ML")
Menyimpan riwayat lengkap satu sesi proyek Machine Learning dari tahap pemuatan dataset hingga akurasi evaluasi model akhir.

```sql
CREATE TABLE IF NOT EXISTS episodic_memory (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at         DATETIME DEFAULT CURRENT_TIMESTAMP,
    session_id         TEXT REFERENCES sessions(id) ON DELETE CASCADE,
    dataset_name       TEXT NOT NULL,
    dataset_hash       TEXT,
    dataset_profile    TEXT NOT NULL,
    problem_type       TEXT NOT NULL,
    algorithm          TEXT,
    steps_taken        TEXT NOT NULL,
    final_accuracy     REAL,
    final_score_metric TEXT,
    user_feedback      TEXT,
    notes              TEXT
);
```

#### Deskripsi Kolom:
| Kolom | Tipe Data | Fungsi & Penjelasan |
|---|---|---|
| `id` | `INTEGER` | Kunci utama / nomor urut baris memori unik. |
| `created_at` | `DATETIME` | Waktu saat sesi difinalisasi dan disimpan. |
| `session_id` | `TEXT` | ID sesi kerja aktif (relasi ke tabel `sessions`). |
| `dataset_name` | `TEXT` | Nama file CSV dataset (e.g. `Students.csv`). |
| `dataset_hash` | `TEXT` | SHA256 sidik jari struktur dataset (nama kolom & tipe data). |
| `dataset_profile` | `TEXT` (JSON) | Metadata profil dataset (jumlah baris, kolom, missing values, tipe data). |
| `problem_type` | `TEXT` | Kategori masalah ML: `classification`, `regression`, atau `clustering`. |
| `algorithm` | `TEXT` | Nama algoritma model terbaik yang dilatih (e.g. `Random Forest`). |
| `steps_taken` | `TEXT` (JSON) | Daftar seluruh tahapan pipeline preprocessing yang dilalui. |
| `final_accuracy` | `REAL` | Skor metrik akurasi / performa model (e.g. `0.885` atau `88.5%`). |
| `final_score_metric` | `TEXT` | Nama metrik evaluasi (e.g. `accuracy`, `r2`, `f1_score`, `roc_auc`). |
| `user_feedback` | `TEXT` | Evaluasi pengguna terhadap hasil sesi (`positive`, `negative`, `neutral`). |
| `notes` | `TEXT` | Catatan opsional dari pengguna saat finalisasi sesi. |

- **Kapan Disimpan:** Saat pengguna menyelesaikan sesi (misalnya menekan tombol download model).
- **Kapan Digunakan:** Saat pengguna mengunggah dataset baru. AI membandingkan `dataset_hash` dan `problem_type` untuk menemukan eksperimen masa lalu yang paling sukses dan merekomendasikan algoritma serupa.
- **Potensi Pengembangan:**
  1. Penambahan kolom `hyperparameters_json` untuk mengingat tuning terbaik.
  2. Pencarian berbasis kesamaan vektor embedding profil data.

---

### 2.2 Tabel `procedural_memory` ("Buku Resep Script Python")
Menyimpan script Python preprocessing dan transformasi data yang terbukti berhasil dieksekusi tanpa eror.

```sql
CREATE TABLE IF NOT EXISTS procedural_memory (
    id                   INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at           DATETIME DEFAULT CURRENT_TIMESTAMP,
    step_type            TEXT NOT NULL,
    step_name            TEXT,
    trigger_condition    TEXT NOT NULL,
    dataset_pattern      TEXT,
    python_script        TEXT NOT NULL,
    success_count        INTEGER DEFAULT 1,
    avg_improvement      REAL,
    last_used            DATETIME DEFAULT CURRENT_TIMESTAMP,
    is_user_created      INTEGER DEFAULT 0,
    source_session_id    TEXT,
    is_library_validated INTEGER DEFAULT 0,
    validation_reasoning TEXT
);
```

#### Deskripsi Kolom:
| Kolom | Tipe Data | Fungsi & Penjelasan |
|---|---|---|
| `id` | `INTEGER` | Nomor identitas unik baris script. |
| `created_at` | `DATETIME` | Waktu resep kode pertama kali disimpan. |
| `step_type` | `TEXT` | Jenis langkah pipeline (e.g. `imputation`, `encoding`, `scaling`, `custom`). |
| `step_name` | `TEXT` | Nama teknik spesifik (e.g. `Median Imputation`, `One-Hot Encoding`). |
| `trigger_condition` | `TEXT` | Kondisi kecocokan aturan data (e.g. `missing_ratio > 0.3`). |
| `dataset_pattern` | `TEXT` (JSON) | Karakteristik struktur data (matcher pola JSON). |
| `python_script` | `TEXT` | **Script Python utuh yang berhasil dijalankan.** |
| `success_count` | `INTEGER` | Berapa kali script ini telah sukses digunakan ulang. |
| `avg_improvement` | `REAL` | Rata-rata estimasi/riil peningkatan performa data. |
| `last_used` | `DATETIME` | Tanggal dan jam terakhir kali script ini dipakai. |
| `is_user_created` | `INTEGER` | `1` jika merupakan custom step buatan pengguna, `0` jika dibuat oleh AI. |
| `source_session_id` | `TEXT` | ID sesi tempat script ini pertama kali dibuat. |
| `is_library_validated` | `INTEGER` | `1` jika step lolos kurasi dan masuk ke **Procedural Library**, `0` jika step biasa. |
| `validation_reasoning` | `TEXT` | Alasan/argumen validasi mengapa step ini layak masuk library procedural. |

- **Kapan Disimpan:** Disimpan saat langkah pipeline yang sukses disetujui (*Approved*) oleh pengguna.
- **Kapan Digunakan:** Sebelum AI menulis kode baru pada step tertentu, AI memeriksa `procedural_memory`. Script dengan `success_count` tinggi dan buatan pengguna (`is_user_created = 1`) diprioritaskan untuk dipakai kembali.
- **Potensi Pengembangan:**
  1. Penambahan kolom `failed_count` untuk menghitung rasio keandalan script (*success rate*).
  2. Library manager di UI di mana pengguna dapat mengedit/menghapus resep script.

---

### 2.3 Tabel `failure_memory` ("Catatan Eror & Solusi Perbaikan")
Mencatat kegagalan eksekusi Python sidecar beserta analisis traceback dan saran perbaikannya.

```sql
CREATE TABLE IF NOT EXISTS failure_memory (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at       DATETIME DEFAULT CURRENT_TIMESTAMP,
    session_id       TEXT REFERENCES sessions(id) ON DELETE SET NULL,
    step_type        TEXT NOT NULL,
    trigger_condition TEXT,
    failed_script    TEXT NOT NULL,
    error_type       TEXT NOT NULL,
    error_message    TEXT NOT NULL,
    resolution       TEXT,
    dataset_profile  TEXT,
    occurrence_count INTEGER DEFAULT 1
);
```

#### Deskripsi Kolom:
| Kolom | Tipe Data | Fungsi & Penjelasan |
|---|---|---|
| `id` | `INTEGER` | Nomor identitas unik catatan eror. |
| `created_at` | `DATETIME` | Waktu terjadinya exception Python. |
| `session_id` | `TEXT` | ID sesi kerja tempat eror terjadi. |
| `step_type` | `TEXT` | Tipe langkah yang memicu eror (e.g. `encoding`). |
| `trigger_condition` | `TEXT` | Kondisi saat eror terjadi. |
| `failed_script` | `TEXT` | Potongan script Python yang menyebabkan kegagalan. |
| `error_type` | `TEXT` | Nama exception Python (e.g. `MemoryError`, `ValueError`, `KeyError`). |
| `error_message` | `TEXT` | Pesan teks traceback error runtime. |
| `resolution` | `TEXT` | Rekomendasi solusi atau kode perbaikan dari AI. |
| `dataset_profile` | `TEXT` (JSON) | Snapshot profil data saat eror terjadi. |
| `occurrence_count` | `INTEGER` | Jumlah kemunculan eror serupa. |

- **Kapan Disimpan:** Otomatis saat eksekusi Python sidecar mengembalikan status kegagalan (`success: false`).
- **Kapan Digunakan:** Diinjeksikan ke prompt AI generator kode agar AI secara eksplisit menghindari pola kode yang pernah gagal pada kondisi serupa.
- **Potensi Pengembangan:**
  1. Tombol auto-fix di UI Step Card untuk menerapkan solusi perbaikan secara instan.

---

### 2.4 Tabel `prompt_patches` ("Draf Usulan Optimasi Prompt Mandiri")
Menyimpan draf usulan perubahan system prompt AI melalui pengawasan pengguna (*Human-in-the-Loop*).

```sql
CREATE TABLE IF NOT EXISTS prompt_patches (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at       DATETIME DEFAULT CURRENT_TIMESTAMP,
    target_file      TEXT NOT NULL,
    patch_type       TEXT NOT NULL,
    reasoning        TEXT NOT NULL,
    original_snippet TEXT,
    proposed_snippet TEXT NOT NULL,
    status           TEXT DEFAULT 'pending',
    reviewed_at      DATETIME
);
```

#### Deskripsi Kolom:
| Kolom | Tipe Data | Fungsi & Penjelasan |
|---|---|---|
| `id` | `INTEGER` | Nomor identitas unik draf patch. |
| `created_at` | `DATETIME` | Waktu usulan perbaikan prompt dibuat oleh AI. |
| `target_file` | `TEXT` | File prompt target yang akan diubah (e.g. `run-step.system.md`). |
| `patch_type` | `TEXT` | Tipe patch: `rule_addition`, `rule_modification`, `few_shot_addition`. |
| `reasoning` | `TEXT` | Argumentasi logis AI mengapa aturan prompt perlu disesuaikan. |
| `original_snippet` | `TEXT` | Teks lama di prompt (jika ada penggantian). |
| `proposed_snippet` | `TEXT` | Teks aturan baru yang akan disisipkan ke file prompt. |
| `status` | `TEXT` | Status review: `pending`, `approved`, atau `rejected`. |
| `reviewed_at` | `DATETIME` | Waktu saat pengguna melakukan persetujuan/penolakan. |

- **Kapan Disimpan:** Saat eror dengan tipe serupa di `failure_memory` terjadi berulang (>= 2 kali).
- **Kapan Digunakan:** Ditampilkan pada Modal Review di halaman Settings agar pengguna dapat menyetujui penambahan aturan baru ke file system prompt AI.

---

### 2.5 Tabel `chat_context_memory` ("Ingatan Konteks & Preferensi User")
Mengingat preferensi pengguna yang diekstraksi dari percakapan chat (konsep Mem0).

```sql
CREATE TABLE IF NOT EXISTS chat_context_memory (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    context_type    TEXT NOT NULL,
    context_key     TEXT NOT NULL UNIQUE,
    context_value   TEXT NOT NULL,
    relevance_score REAL DEFAULT 1.0,
    session_id      TEXT
);
```

#### Deskripsi Kolom:
| Kolom | Tipe Data | Fungsi & Penjelasan |
|---|---|---|
| `id` | `INTEGER` | Nomor identitas unik baris preferensi. |
| `created_at` | `DATETIME` | Waktu preferensi pertama kali terdeteksi. |
| `updated_at` | `DATETIME` | Waktu terakhir preferensi diperbarui. |
| `context_type` | `TEXT` | Kategori konteks (`user_preference`, `dataset_context`, `conversation_snippet`). |
| `context_key` | `TEXT UNIQUE` | Kunci preferensi (e.g. `preferred_scaler`, `target_metric`). |
| `context_value` | `TEXT` | Isi detail preferensi atau informasi konteks. |
| `relevance_score` | `REAL` | Skor relevansi yang menyusut seiring berjalannya waktu (*decay*). |
| `session_id` | `TEXT` | ID sesi asal percakapan. |

- **Kapan Disimpan:** Saat AI mendeteksi preferensi pengguna di panel percakapan chat.
- **Kapan Digunakan:** Diambil saat AI Chat menjawab pertanyaan agar jawaban tetap selaras dengan gaya kerja pengguna lintas sesi.

---

### 2.6 Indexes & Optimasi Query Memori

```sql
CREATE INDEX IF NOT EXISTS idx_episodic_problem_type
    ON episodic_memory(problem_type);
CREATE INDEX IF NOT EXISTS idx_episodic_hash
    ON episodic_memory(dataset_hash);

CREATE INDEX IF NOT EXISTS idx_procedural_step_type
    ON procedural_memory(step_type);
CREATE INDEX IF NOT EXISTS idx_procedural_user_created
    ON procedural_memory(is_user_created);
CREATE INDEX IF NOT EXISTS idx_procedural_library
    ON procedural_memory(is_library_validated);

CREATE INDEX IF NOT EXISTS idx_failure_step_error
    ON failure_memory(step_type, error_type);

CREATE INDEX IF NOT EXISTS idx_chat_context_type
    ON chat_context_memory(context_type);
CREATE INDEX IF NOT EXISTS idx_chat_context_key
    ON chat_context_memory(context_key);
```

---

## 3. Rangkuman Siklus Simpan & Ambil

| Tabel | Pemicu Penyimpanan (*Write*) | Pemicu Pengambilan (*Read*) | Nilai Manfaat bagi Pengguna |
|---|---|---|---|
| **`episodic_memory`** | Finalisasi sesi / Unduh Model | Upload dataset baru | Rekomendasi alur & algoritma ML otomatis berbasis histori sukses. |
| **`procedural_memory`** | Persetujuan langkah (*Approve Step*) | Sebelum AI merancang/menulis kode step | Reusability script teruji tanpa perlu AI mengulang generate dari nol. |
| **`failure_memory`** | Eror eksekusi Python sidecar | Perancangan kode step baru | Menghindari error berulang (seperti MemoryError pada kardinalitas tinggi). |
| **`prompt_patches`** | Eror serupa berulang >= 2x | Modal Review di Halaman Settings | AI secara mandiri memperbaiki prompt dasarnya (*Self-Learning*). |
| **`chat_context_memory`** | Ekstraksi chat pengguna | Setiap prompt chat dikirim | AI mengingat preferensi dan gaya instruksi pengguna. |

---

## 4. Implementasi Backend Rust (`src-tauri/src/db/memory/`)

Seluruh operasi CRUD memori di atas diisolasi ke dalam submodul Rust independen:
- `episodic.rs`: `save_episodic_memory`, `find_similar_episodes`
- `procedural.rs`: `save_procedural_memory`, `query_procedural_memory`, `get_library_steps`, `delete_library_step`
- `failures.rs`: `record_failure_memory`, `get_failure_memory`
- `patches.rs`: `insert_prompt_patch`, `get_pending_patches`, `review_patch`
- `chat.rs`: `upsert_chat_context`, `get_chat_context_with_decay`, `delete_chat_context`
- `stats.rs`: `get_memory_stats`, `get_library_stats`

