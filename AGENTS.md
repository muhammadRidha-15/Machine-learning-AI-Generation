# AGENTS.md — SkripsiML

> Dibaca otomatis OpenCode setiap sesi.
> JANGAN duplikasi info di sini — semua detail ada di Obsidian vault.

---

## Entry Point

**Baca ini dulu setiap sesi:**
`C:\Obsidian\Project1\SkripsiML\AI-CONTEXT.md`

File itu berisi: status milestone, next action, codebase state, keputusan locked, aturan coding, cara run, dan pointer ke semua referensi detail.

**Baca ini sebelum generate/edit code apapun:**
`C:\Obsidian\Project1\SkripsiML\File_Structure.md`

File itu berisi: aturan struktur folder, line limits per file type, naming conventions, kapan buat file baru, import/export rules, dan checklist fitur baru.

---

## Project Singkat

**SkripsiML** — No-Code ML Desktop App.
User upload CSV → AI generate Python ML script step-by-step → user approve/skip.
Target: mahasiswa/peneliti non-programmer.

**Stack:** Tauri v2 + Rust | React + TypeScript + Tailwind v4 | FastAPI sidecar port 47821 | SQLite | Zustand | 9Router (primary AI)

---

## Paths

| Item | Path |
|------|------|
| Project code | `C:\ProjectCoding\Ai-Dekstop-ML\` |
| Obsidian vault | `C:\Obsidian\Project1\SkripsiML\` |
| Entry point AI | `C:\Obsidian\Project1\SkripsiML\AI-CONTEXT.md` |
| Bug & feature tracker | `C:\Obsidian\Project1\SkripsiML\11-Bug-Feature-Tracker.md` |

---

## Cara Run


### Jalankan Project (Anda jangan menjalankan project, ketika sudah menyelesaikan coding, katakan saja pada saya untuk ngecek nya, jangan anda yang menjalankan project, ataupun ketika butuh menjalankan terminal yang proccessnya lama, katakan saja pada saya)
```bash
# Terminal 1
cd C:\ProjectCoding\Ai-Dekstop-ML\python-engine && python main.py

# Terminal 2
cd C:\ProjectCoding\Ai-Dekstop-ML && npm run tauri dev
```

## Verify Setelah Edit

```bash
cd C:\ProjectCoding\Ai-Dekstop-ML\src-tauri && cargo check
cd C:\ProjectCoding\Ai-Dekstop-ML && npx tsc --noEmit
```

---

## Aturan Wajib (Ringkas)

- Rust: `Result<T, String>`, tidak panic. Command baru → daftarkan di `src-tauri/src/commands/registry.rs`.
- TS: Zustand saja untuk state. Import Tauri dari `@tauri-apps/api/core`.
- Python: AST validate sebelum exec. Forbidden: `os, sys, subprocess, socket, requests, urllib, pickle`.
- Jangan install package tanpa konfirmasi user.
- Setiap sesi selesai → update `AI-CONTEXT.md` + append `10-Progress-Log.md`.
- **Bug ditemukan → update `11-Bug-Feature-Tracker.md` (Active Bugs table).**
- **Fitur ad-hoc diminta → update `11-Bug-Feature-Tracker.md` (Ad-Hoc Features table).**

---

## Aturan Penulisan Rust (Golden Rules)
Kamu adalah Rust expert dan software architect. Tugasmu adalah membantu saya 
merestrukturisasi seluruh backend Rust (Tauri) saya agar lebih modular, 
maintainable, dan mengikuti best practice proyek profesional.

=== KONTEKS PROYEK ===
[TULISKAN DESKRIPSI SINGKAT PROYEKMU DI SINI]
Contoh: "Aplikasi desktop ML no-code berbasis Tauri + Python backend, 
dengan fitur upload CSV, preprocessing pipeline, AI code generation, 
dan session management."

=== INSTRUKSI UTAMA ===

1. ANALISIS terlebih dahulu seluruh kode yang saya berikan.

2. BUAT STRUKTUR FOLDER yang ideal untuk proyek ini dengan format:
   src/
   ├── main.rs
   ├── lib.rs
   ├── [folder]/
   │   ├── mod.rs
   │   └── [file].rs
   Dan sertakan estimasi baris per file.

3. TENTUKAN PRINSIP PEMISAHAN yang digunakan:
   - Single Responsibility: satu file, satu tanggung jawab
   - File maksimal 150-200 baris
   - Pisahkan: models/structs, business logic, commands, utils, services

4. TULIS ULANG SELURUH KODE dengan aturan berikut:
   - Setiap file harus ada header komentar: // filepath: src/...
   - Semua pub use di mod.rs (jangan ada yang terlewat)
   - Jangan ubah logika bisnis, hanya restrukturisasi
   - Pertahankan semua import yang diperlukan di tiap file
   - Helper function ikut file yang memakainya
   - Struct/enum pindah ke models atau file terdekat yang relevan

5. SETELAH SELESAI, berikan:
   - Checklist apa saja yang dipindah ke mana
   - Jika ada potensi circular dependency, sebutkan dan beri solusinya
   - Apakah ada bagian yang sebaiknya direfactor sekalian

=== ATURAN TAMBAHAN ===
- Jangan pecah fungsi yang logikanya masih satu alur meski panjang
- Jangan ubah nama fungsi/struct yang sudah ada (breaking change)
- Prioritas keterbacaan > keringkasan
- Gunakan pub(crate) jika fungsi hanya dipakai internal, bukan pub

=== KODE SAYA ===
[PASTE SEMUA FILE RUST KAMU DI SINI, dengan label per file]

Contoh format:
--- FILE: src/main.rs ---
[isi kode]

--- FILE: src/commands/mod.rs ---
[isi kode]

--- FILE: src/state.rs ---
[isi kode]

