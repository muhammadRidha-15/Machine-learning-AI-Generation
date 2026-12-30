# Phase 2 — Preprocessing Engine

> **Domain:** Automated pipeline planning, interactive step execution, in-memory Python session, & dynamic step mutation.
> **Status:** ✅ Selesai

---

## 1. Overview
Sistem menghasilkan alur preprocessing otomatis. User dapat menjalankan step satu per satu, mengubah teknik, menyisipkan step custom, atau menghapus step.

---

## 2. Fitur & Komponen Selesai

### Frontend
- `PipelinePanel.tsx`: Kontainer utama pipeline, lock state logic, dan modal review step custom (`CustomStepReviewModal`).
- `StepCard.tsx`: Komponen terisolasi untuk mengelola satu step preprocessing (Header, Technique Selector, Explanation, Code Block, Result Preview, Action Bar).
- `step-manipulation`: Modal & button untuk menyisipkan step custom atau menghapus step (`AddCustomStepButton`, `CustomStepModal`, `DeleteStepButton`).
- `CustomStepReviewModal.tsx`: Modal interaktif untuk meninjau rekomendasi AI pada custom step (Approve/Keep Original).

### Backend Rust
- `cmd_plan_pipeline`: Generate JSON array berisi rekomendasi step preprocessing dinamis (`src-tauri/src/commands/pipeline/planning.rs`).
- `cmd_run_step`: Eksekusi step ke Python sidecar (`src-tauri/src/commands/pipeline/execution.rs`).
- `cmd_insert_step`, `cmd_delete_step`, `cmd_generate_custom_step_script`, `cmd_analyze_custom_step`: Dynamic step manipulation & custom step review (`src-tauri/src/commands/pipeline/step_mutation.rs`).
- `read_preprocessing_guide`: Modular step-aware Markdown guide loader (`src-tauri/src/ai/preprocessing.rs`).

### Python Sidecar
- Single Jupyter Session Kernel: Menjaga DataFrame di memory (`df`) selama pipeline berjalan tanpa perlunya reload file CSV berulang kali.
- Sandbox Executor (`python-engine/utils/executor.py`): Eksekusi skrip Python dengan validasi AST dan batas waktu.

---

## 3. Enhancement Preprocessing (`✅ Selesai - ADHOC-007`)

### Dynamic & Open Step Planning
- Pembatasan `step_type` telah dibuka sehingga pipeline planning tidak terbatas pada template kaku 6 step.
- AI secara bebas merekomendasikan kombinasi step sesuai profil dataset dan objective (`feature_engineering`, `dimensionality_reduction`, `datetime_text`, `class_balancing`, `drop_irrelevant`, dll).

### Step-Aware Preprocessing Knowledge Base Reference
- Setiap `step_type` preprocessing menyertakan file panduan Markdown spesifik dari `ai-reference/preprocessing/<step_type>-guide.md` ke dalam prompt context sebelum AI meng-generate/merevisi kode.

### Custom Step Code Review & Recommendation Modal
- Ketika user menyisipkan custom step, `cmd_analyze_custom_step` memeriksa instruksi/kode user dan mencocokkannya dengan best practice.
- `CustomStepReviewModal` menampilkan rekomendasi perbaikan berbasis best practice dengan dua alur keputusan:
  - **Setuju (Approve Recommendation):** Kode perbaikan AI diterapkan ke step dan dieksekusi.
  - **Tolak (Keep Original):** Kode original buatan user dieksekusi tanpa perubahan.

