# MLFlow Studio — No-Code Machine Learning Desktop App

## Deskripsi Singkat
Aplikasi desktop berbasis **Tauri v2 + Rust** yang memungkinkan user melakukan proses Machine Learning tanpa menulis kode. AI berperan sebagai generator script Python, advisor, dan learner yang memiliki persistent memory.

Target pengguna: mahasiswa dan peneliti non-technical yang butuh proses ML step-by-step dengan bimbingan AI.

---

## Core Features

| # | Fitur | Deskripsi |
|---|-------|-----------|
| 1 | **CSV Upload** | User upload dataset, app baca profil data otomatis |
| 2 | **AI Code Generator** | AI generate script Python per tahap ML |
| 3 | **Step-by-step Execution** | Tiap tahap dijalankan satu per satu, hasil ditampilkan ke user |
| 4 | **User Approval Flow** | User approve/skip tiap langkah sebelum lanjut |
| 5 | **Algorithm Selector** | Mode Manual (user pilih) atau Auto (AI rekomendasikan) |
| 6 | **Persistent Memory** | AI simpan pengalaman: script berhasil, script gagal, panduan |
| 7 | **Download Full Code** | Export gabungan semua script jadi satu file `.py` |
| 8 | **AI Chat** | Tanya AI tentang proses, hasil, atau keputusan ML |
| 9 | **Build & Distribution** | Installer sekali-klik, user tidak perlu install Python atau apapun |

---

## Alur Kerja Utama

```
Upload CSV
    ↓
AI Profiling Dataset (shape, types, missing values, dll)
    ↓
Pilih Mode Algoritma (Auto / Manual)
    ↓
┌─────────────────────────────────────┐
│         PREPROCESSING PHASE         │
│  Step 1: Handle Missing Values      │
│     → AI generate → Execute → Show  │
│     → User: [Lanjut] atau [Skip]    │
│  Step 2: Encoding Categorical       │
│     → AI generate → Execute → Show  │
│     → User: [Lanjut] atau [Skip]    │
│  Step N: ...                        │
└─────────────────────────────────────┘
    ↓
┌─────────────────────────────────────┐
│         TRAINING PHASE              │
│  AI generate training script        │
│  Execute → Show metrics             │
│  User: [Lanjut] atau [Skip]         │
└─────────────────────────────────────┘
    ↓
┌─────────────────────────────────────┐
│         EVALUATION PHASE            │
│  Accuracy, Confusion Matrix, dll    │
│  Visualisasi hasil                  │
└─────────────────────────────────────┘
    ↓
Download Full Script (.py)
```

---

## Tech Stack

| Layer | Teknologi | Catatan |
|-------|-----------|---------|
| **Desktop Shell** | Tauri v2 + Rust | ~5MB binary, performa native & aman |
| **Frontend** | React 19 + TypeScript + Tailwind v4 | Sage Green `#3D7A5F`, Sienna, Geist Variable, dark mode `.dark` class selector |
| **Python Engine** | Python 3.11/3.12 + FastAPI (sidecar) | Port `47821`, lifecycle dikelola oleh Rust |
| **ML Library** | pandas, scikit-learn, matplotlib, seaborn, scipy | Di-bundle via PyInstaller |
| **AI Provider** | Dynamic Multi-Provider (9Router, Gemini, Claude, OpenAI) | Dipanggil dari Rust saja, bukan dari Python sidecar |
| **Database** | SQLite (WAL mode) | Lokasi di `AppData\Roaming\com.mlflowstudio.app\app.db` |
| **API Key Storage** | SQLite `ai_config` | Enkripsi AES-GCM machine-isolated (prefix `enc:v1:<base64>`) |
| **Script Executor** | Python subprocess (sandboxed) | Timeout 30 detik, AST safety validator |
| **Distribution** | PyInstaller + Tauri bundle | User cukup double-click installer tanpa dependensi eksternal |

---

## Keputusan Penting

| Keputusan | Pilihan | Alasan |
|-----------|---------|--------|
| AI call dari mana | Rust (bukan Python sidecar) | Centralized auth, token tracking & dynamic provider switching |
| API key disimpan di | SQLite `ai_config` | Enkripsi AES-GCM machine-isolated (prefix `enc:v1:<base64>`), bukan plaintext |
| Custom provider URL | Kolom `base_url` di SQLite `ai_config` | Dukungan fleksibel untuk custom endpoint (misal 9Router `http://localhost:20128/v1`) |
| UI Primitives | `src/shared/components/ui/` (`Button`, `Card`, `Badge`, `Input`, `Select`, `Modal`) | Menjamin konsistensi visual, a11y, dan mencegah regresi CSS ad-hoc |
| DB lokasi | `AppData\Roaming\com.mlflowstudio.app\app.db` | Tidak hilang saat update app binary |
| Python packaging | PyInstaller `--onefile` | User tidak perlu install Python |
| Script eksekusi | Subprocess sandboxed | Keamanan, isolasi proses, bisa di-timeout/kill |

---

## Modul Utama

- [[Architecture/01-Architecture]] — Diagram sistem keseluruhan
- [[AI/02-AI-Integration]] — Setup dynamic multi-provider (9Router, Gemini, Claude, OpenAI) + system prompts
- [[Memory/03-Memory-System]] — Episodic, Procedural, Failure memory, dan *cross-session experience memory* (template per step + fallback AI per step; tujuan: kualitas non-inferior sambil menghemat token)
- [[ML-Pipeline/04-ML-Pipeline]] — Alur preprocessing → train → eval
- [[Frontend/05-Frontend-Components]] — UI & state management
- [[Backend/06-Rust-Commands]] — Tauri commands & Rust backend
- [[Backend/07-Database-Schema]] — SQLite schema
- [[Backend/08-Python-Sidecar]] — FastAPI sidecar setup & distribusi
- [[Frontend/10-Settings-UI]] — Settings modal: multi-tab save, dirty guard, provider config
- [[Context/04-Vault-Writing-Guide]] — Panduan operasional penulisan vault berbasis writing-for-agents
