# Quick Reference

Peta cepat menuju sumber yang benar. Perilaku dan status aktual ditentukan kode, konfigurasi, dan test—bukan tabel salinan di vault.

## Codebase

- Gambaran milestone, struktur, dan keputusan terkunci: [[AI-CONTEXT]]
- Aturan lokasi dan struktur file: [[File_Structure]]
- Antarmuka dan styling: `src/`, mulai dari `src/shared/components/ui/` dan `DESIGN.md`
- Tauri commands dan registrasi: `src-tauri/src/commands/`, `src-tauri/src/commands/registry.rs`
- SQLite schema dan query: `src-tauri/src/db/`
- Python API: `python-engine/main.py`, `python-engine/routers/`
- Python engine dan validasi AST: `python-engine/core/`, `python-engine/utils/validator.py`
- Frontend state dan services: `src/stores/`, `src/features/`, `src/shared/`

## Vault

- Penulisan dan pemeliharaan vault: [[04-Vault-Writing-Guide]]
- Roadmap: [[09-Roadmap]]
- Status bug dan fitur: [[11-Bug-Feature-Tracker]]
- Kronologi perubahan penting: [[10-Progress-Log]]
- Keputusan arsitektur: [[Decisions/00-Decision-Log]]
