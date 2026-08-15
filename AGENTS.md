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

- Rust: `Result<T, String>`, tidak panic. Command baru → daftarkan di `lib.rs`.
- TS: Zustand saja untuk state. Import Tauri dari `@tauri-apps/api/core`.
- Python: AST validate sebelum exec. Forbidden: `os, sys, subprocess, socket, requests, urllib, pickle`.
- Jangan install package tanpa konfirmasi user.
- Setiap sesi selesai → update `AI-CONTEXT.md` + append `10-Progress-Log.md`.

---

## Agent skills

### Issue tracker

Issues live in GitHub (`muhammadRidha-15/Machine-learning-AI-Generation`) — skills use the `gh` CLI. See `docs/agents/issue-tracker.md`.

Prasyarat: `gh` terinstall di `C:\Program Files\GitHub CLI\gh.exe` + sudah `gh auth login` ke akun `muhammadRidha-15`. Jika `gh` tidak ditemukan di PATH, panggil dengan path penuh atau tambah ke PATH dulu.

### Triage labels

Default canonical labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context — one `CONTEXT.md` at repo root + `docs/adr/` for ADRs. See `docs/agents/domain.md`.
