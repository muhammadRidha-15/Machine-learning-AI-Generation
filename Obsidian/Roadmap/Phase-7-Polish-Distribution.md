# Phase 7 — Visual Polish, Internationalization, History & Distribution

> **Domain:** Design system polish, VSCode-style sidebar layout, Multi-Language i18n, session history browser, sidecar bundling, & app installer.
> **Status:** 🚧 In Progress (VSCode Sidebar UI & MenuBar ✅)

---

## 1. Overview
Penyempurnaan tampilan UI/UX sesuai `DESIGN.md`, layout workspace ala VSCode dengan ActivityBar & resizable primary sidebar, dukungan multi-bahasa (i18n) dengan arsitektur zero-overhead, fitur riwayat sesi ML, serta pembungkusan aplikasi menjadi installer siap pakai untuk pengguna akhir.

---

## 2. Fitur & Rencana
- **Multi-Language Support (Zero-Overhead i18n Architecture):**
  - **Static JSON Dictionary:** Kamus terjemahan Bahasa Indonesia (`id.json`) & Bahasa Inggris (`en.json`) yang memetakan label static UI secara hemat token dan ramah memori.
  - **Dynamic AI Response Localization:** Template prompt AI (`ai-reference/prompts/`) menyertakan parameter `{{language}}` agar penjelasan, rekomendasi, dan pesan kesalahan AI menyesuaikan bahasa yang dipilih user.
  - **Language Preference State:** Pilihan bahasa disimpan di SQLite `settings` dan Zustand slice `language` dengan pengubahan bahasa secara instan (hot-switch) tanpa butuh reload aplikasi.
- **Session History Browser & State Persistence:** Menyimpan state sesi secara otomatis ke SQLite (`sessions`, `pipeline_steps`) dan mendukung `cmd_list_sessions` & `cmd_load_session` untuk memulihkan state pipeline (profiling, target, steps, script) secara penuh saat aplikasi di-refresh/buka ulang.
- **PyInstaller Integration:** Bundling `python-engine` menjadi executable tunggal tanpa ketergantungan Python di komputer user (`bundle.externalBin`).
- **Installer Builder:** NSIS / WiX Installer via Tauri v2 build pipeline.
