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

- Rust: `Result<T, String>`, tidak panic. Command baru → daftarkan di `lib.rs`.
- TS: Zustand saja untuk state. Import Tauri dari `@tauri-apps/api/core`.
- Python: AST validate sebelum exec. Forbidden: `os, sys, subprocess, socket, requests, urllib, pickle`.
- Jangan install package tanpa konfirmasi user.
- Setiap sesi selesai → update `AI-CONTEXT.md` + append `10-Progress-Log.md`.
- **Bug ditemukan → update `11-Bug-Feature-Tracker.md` (Active Bugs table).**
- **Fitur ad-hoc diminta → update `11-Bug-Feature-Tracker.md` (Ad-Hoc Features table).**

---

## OpenCode Skills Tersedia

Skill = workflow guidance untuk AI agent. Format: `/skill-name` atau sebut dalam request.

### 🎯 Code Quality & Architecture (Priority Tinggi)

**Rust:**
- **`rust-best-practices`** - Apollo Rust idioms: borrowing, Result<T,E>, clippy lints, error handling
- **`rust-async-patterns`** - Tokio async: tasks, channels, streams, select!, error handling, cancellation

**TypeScript:**
- **`typescript-advanced-types`** - Advanced types: generics, conditional, mapped, template literal, utility types

**Code Review & Testing:**
- **`code-review`** - Two-axis: Standards (repo conventions + code smells) || Spec (matches requirements)
- **`tdd`** - Test-driven development: red→green loop, test at seams, vertical slices
- **`simplify`** - Code simplification: preserve behavior exactly, improve readability, follow project style

**Debugging & Quality:**
- **`diagnosing-bugs`** - Bug diagnosis: Phase 1 build feedback loop → reproduce → minimize → hypothesize → instrument → fix
- **`verification-planning`** - Build evidence path before implementing non-trivial changes

**Architecture:**
- **`codebase-design`** - Module boundaries, interface design, seams & depth decisions
- **`improve-codebase-architecture`** - Refactor architecture based on pain points & coupling
- **`resolving-merge-conflicts`** - Structured merge conflict resolution

### 🎨 Frontend & UI

- **`impeccable`** - UI/UX design & polish: run context.mjs → load playbook → craft-floor.md before editing
- **`frontend-design`** - Frontend component design patterns & implementation

### 🔧 Development Workflow

**Planning & Strategy:**
- **`deepwork`** - Large/high-risk multi-phase work ONLY (architectural changes, migrations, cross-cutting refactors)
- **`reflect`** - Review workflow patterns, suggest reusable skills: `/reflect` or `/reflect --sessions`

**Implementation:**
- **`implement`** - General implementation workflow & best practices
- **`prototype`** - Rapid prototyping for exploratory work
- **`clonedeps`** - Clone dependency source to `.slim/clonedeps/repos/` for inspecting library internals
- **`worktrees`** - Git worktrees for isolated coding lanes: `.slim/worktrees/<slug>/`
- **`loop-engineering`** - Loop runtime: Grill interview → execute agent → verify agent → monitor callbacks

**Research & Modeling:**
- **`research`** - Background research against primary sources (delegates to @librarian, writes findings)
- **`domain-modeling`** - Domain modeling, bounded contexts, entity relationships
- **`handoff`** - Document task handoff between agents or to humans

### 💬 Planning & Communication

- **`brainstorming`** - Structured brainstorming sessions with facilitation
- **`grilling`** - Interview/clarification workflow to extract detailed requirements
- **`to-spec`** - Convert ideas/discussions into formal specifications
- **`to-tickets`** - Break down work into actionable tickets/tasks
- **`triage`** - Issue triage workflow with prioritization

### 🌐 Chrome DevTools (Optional - untuk debug browser UI)

- **`chrome-devtools`** - Browser automation & debugging: navigate → wait → snapshot → interact (element `uid`)
- **`troubleshooting`** - Chrome DevTools MCP connection/target troubleshooting
- **`memory-leak-debugging`** - Memory leak diagnosis: heap snapshots, compare, retainers, dominators
- **`a11y-debugging`** - Accessibility auditing: Lighthouse, semantic HTML, ARIA, keyboard nav, color contrast
- **`debug-optimize-lcp`** - LCP performance optimization & Core Web Vitals

### 📂 Repository Management

- **`codemap`** - Generate/maintain codebase structure documentation (`codemap.md`)

---

## Agent skills

### Issue tracker

Issues live in GitHub (`muhammadRidha-15/Machine-learning-AI-Generation`) — skills use the `gh` CLI. See `docs/agents/issue-tracker.md`.

Prasyarat: `gh` terinstall di `C:\Program Files\GitHub CLI\gh.exe` + sudah `gh auth login` ke akun `muhammadRidha-15`. Jika `gh` tidak ditemukan di PATH, panggil dengan path penuh atau tambah ke PATH dulu.

### Triage labels

Default canonical labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context — one `CONTEXT.md` at repo root + `docs/adr/` for ADRs. See `docs/agents/domain.md`.
