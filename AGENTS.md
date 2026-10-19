# AGENTS.md — MLFlow Studio

> Konstitusi agent. Dibaca otomatis OpenCode setiap sesi. Tidak perlu diupdate kecuali ada perubahan aturan permanen.

---

## 🔴 Baca Pertama Setiap Sesi (Wajib, Urut)

1. `D:\Obsidian\Project1\SkripsiML\AI-CONTEXT.md` — status milestone, next action, struktur codebase, keputusan locked
2. `D:\Obsidian\Project1\SkripsiML\File_Structure.md` — aturan folder, line limits, naming conventions, import/export rules
3. `D:\Obsidian\Project1\SkripsiML\Tickets` - terdapat beberapa pecahan rencana atau plan yang ingin diselesaikan

> Jangan generate atau edit kode APAPUN sebelum ketiga file di atas dibaca

---

## Skill Mapping (Matt Pocock Skills)

Agent memilih skill otomatis berdasarkan intent. Jangan skip skill yang relevan.


| Intent / Trigger              | Skill                           | Catatan                                                        |
| ----------------------------- | ------------------------------- | -------------------------------------------------------------- |
| Mau mulai fitur baru          | `grill-with-docs`               | Wajib sebelum nulis satu baris kode                            |
| Perlu buat spec dari diskusi  | `to-spec`                       | Simpan ke Obsidian atau issue tracker                          |
| Pecah spec jadi tiket kecil   | `to-tickets`                    | Buat tiket dengan dependency yang jelas                        |
| Siap implement                | `implement`                     | Build → TDD → code review → commit                             |
| Ada bug susah direpro         | `diagnosing-bugs`               | Reproduce → minimise → hypothesize → fix → regression test     |
| Sebelum commit / PR           | `code-review`                   | Dua sumbu: Standards + Spec                                    |
| Mau refactor arsitektur       | `improve-codebase-architecture` | Scan → HTML report → grill → eksekusi                          |
| Nulis test baru               | `tdd`                           | Red → green → refactor, satu vertical slice                    |
| Perubahan non-trivial         | `verification-planning`         | Sebelum eksekusi, pastikan ada plan verifikasi                 |
| Refactor → jaga behavior      | `simplify`                      | Diff kecil, behavior sama                                      |
| Module boundary / interface   | `codebase-design`               | Deep module: banyak fungsi, interface kecil                    |
| Review branch/changes         | `code-review`                   | Jika diminta eksplisit oleh user                               |
| Library/framework/API terbaru | `research` atau `librarian`     | Cek docs terbaru dulu                                          |
| Sesi panjang / context penuh  | `handoff`                       | Kompres sesi ke dokumen handoff                                |
| Bingung pilih skill           | `ask-matt`                      | Router: tanya skill mana yang cocok                            |
| Pesan AI tidak nyambung       | `wait-what`                     | AI jelaskan ulang pakai bahasa sederhana + kosakata CONTEXT.md |


### Aturan Wajib Skill

- Cek skill yang relevan **sebelum** mulai bertindak
- **Cara Load Skill:** Wajib panggil tool `skill(name: "<skill-name>")` saat intent cocok dengan tabel di atas. Jangan jalankan task tanpa memuat instruksi skill-nya terlebih dahulu.
- Fitur baru → **wajib** `grill-with-docs` sebelum nulis satu baris kode
- Bug susah → **wajib** `diagnosing-bugs`, jangan langsung tebak solusi
- Perubahan besar → **wajib** `verification-planning`
- Sebelum commit → **wajib** `code-review`
- Jangan lompat ke implementasi tanpa spec/plan

---

## Lifecycle Development

```
DEFINE    →  grill-with-docs  →  to-spec
PLAN      →  to-tickets
BUILD     →  implement  (tdd di dalamnya)
DEBUG     →  diagnosing-bugs
REFACTOR  →  simplify  +  codebase-design
REVIEW    →  code-review
HANDOFF   →  handoff
```

---

## Aturan Coding Wajib

### Umum

- Baca `File_Structure.md` sebelum generate/edit/move code
- One file = one responsibility
- Entry point harus thin: `main.rs`, `lib.rs`, `main.py`, `App.tsx` hanya bootstrap/orchestrator tipis
- Split file jika command Rust punya 3+ unrelated commands atau file import 3+ domain berbeda
- Jangan buat file/folder baru kalau existing domain sudah cukup
- Jangan ubah nama command Tauri yang sudah dipakai frontend (breaking change)
- Jangan install package tanpa konfirmasi user
- Jangan commit kecuali diminta eksplisit

### Rust

Skill: `rust-best-practices` saat menulis/refactor · `rust-async-patterns` untuk async/Tokio/concurrency

- Command boundary return `Result<T, String>`
- Hindari `panic!`, `unwrap`, `expect` di logic baru — map error ke string di boundary
- Command baru → taruh di `src-tauri/src/commands/<domain>/` → daftarkan di `commands/registry.rs`
- Model/struct shared → `src-tauri/src/models/`
- Query SQLite → `src-tauri/src/db/<domain>.rs`
- Gunakan `pub(crate)` untuk helper internal, bukan `pub`
- `mod.rs` hanya module declaration/re-export sederhana
- File maksimal 150–200 baris; pisahkan: models, business logic, commands, utils, services
- Header tiap file: `// filepath: src/...`
- Prioritas keterbacaan &gt; keringkasan

### TypeScript / React

Skill: `typescript-advanced-types` untuk type utility/generic/contract kompleks

- State global: Zustand saja, tidak ada exception
- Import Tauri: `import { invoke } from '@tauri-apps/api/core'`
- Jangan pakai `<form>` untuk flow utama; pakai explicit `onClick`
- UI feature → `src/features/<feature>/`
- Shared reusable → `src/shared/` hanya jika dipakai 2+ tempat
- Import store UI tetap dari `src/stores/pipeline`, bukan langsung ke file slice

### Frontend UI/UX

Skill: `impeccable` atau `frontend-design` untuk desain, polish, layout, hierarchy, responsive, motion, accessibility

- Ikuti `DESIGN.md`: precision instrument, clean, calm, Sage `#3D7A5F` / Sienna
- Bukan neon / glassmorphism / gamified
- Jangan flatten hasil design polish tanpa alasan
- **Dilarang memakai emoji teks** (seperti 💡, ✨, dll) di komponen React UI. Wajib gunakan **React Icons** (contoh: `<IoBulbSharp>` warna `#eab308` untuk petunjuk/bulb).
- **Wajib gunakan shared UI primitives** dari `src/shared/components/ui/` (`Button`, `Card`, `Badge`, `Input`, `Select`, `Modal`). Dilarang membuat tombol manual, modal portal/backdrop manual, atau wrapper kartu ad-hoc jika primitive sudah tersedia.

### Python Engine

- AST validate wajib sebelum `exec`
- **Allowed:** `pandas`, `numpy`, `sklearn`, `matplotlib`, `seaborn`, `scipy`, `math`, `json`, `warnings`
- **Forbidden:** `os`, `sys`, `subprocess`, `socket`, `requests`, `urllib`, `pickle`, `open`, `exec`, `eval`
- Endpoint FastAPI → `python-engine/routers/`
- Logic util/sandbox → `python-engine/utils/`

---

## Aturan Roadmap &amp; Fitur Baru

- Jangan acak penomoran milestone (hindari M2.5/M2.11 baru secara impulsif)
- **Fitur baru di domain lama:**
  1. Masukkan di Phase terkait di `09-Roadmap.md`
  2. Beri status `📋 Planned (Post-Phase X)` atau `🚧 In Progress`
  3. Catat di `11-Bug-Feature-Tracker.md` sebagai Ad-Hoc Feature
  4. Jalankan sesuai prioritas tanpa mengubah urutan milestone yang sudah `✅ Done`
- **Urutan penilaian saat ada request fitur baru:**
  - *Di mana modulnya?* → Masukkan ke Phase Domain terkait
  - *Kapan dikerjakan?* → Tentukan prioritas (Sekarang / Next Sprint / Post-Phase)

---

## Checklist Wajib Akhir Sesi

- [ ] Update `AI-CONTEXT.md` — status terbaru, next action, codebase state
- [ ] Append `10-Progress-Log.md` — apa yang dikerjakan sesi ini
- [ ] Bug ditemukan → update **Active Bugs** di `11-Bug-Feature-Tracker.md`
- [ ] Fitur ad-hoc diminta → update **Ad-Hoc Features** di `11-Bug-Feature-Tracker.md`
- [ ] Keputusan arsitektur besar → update `Decisions/00-Decision-Log.md` atau buat ADR
- [ ] Sesi panjang / context hampir penuh → jalankan skill `handoff`
- [ ] Ketika membuat file/ folder → update `File_Structure.md` 

## Domain Language

Load `CONTEXT.md` untuk kosakata proyek. Gunakan terminologi dari sana secara konsisten. Jika ada istilah baru yang disepakati sesi ini → update `CONTEXT.md` sebelum sesi berakhir.

---

## Paths Cepat


| Item                      | Path                                                       |
| ------------------------- | ---------------------------------------------------------- |
| Project code              | `C:\ProjectCoding\Ai-Dekstop-ML\`                          |
| Obsidian vault            | `D:\Obsidian\Project1\SkripsiML\`                          |
| AI context (entry point)  | `D:\Obsidian\Project1\SkripsiML\AI-CONTEXT.md`             |
| File structure rules      | `D:\Obsidian\Project1\SkripsiML\File_Structure.md`         |
| Bug &amp; feature tracker | `D:\Obsidian\Project1\SkripsiML\11-Bug-Feature-Tracker.md` |
| Progress log              | `D:\Obsidian\Project1\SkripsiML\10-Progress-Log.md`        |
| Domain language           | `D:\Obsidian\Project1\SkripsiML\CONTEXT.md`                |


