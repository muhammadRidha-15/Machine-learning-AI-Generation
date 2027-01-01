# AGENTS.md — MLFlow Studio

Panduan kerja agent untuk proyek MLFlow Studio. Ikuti urutan kerja dan aturan yang relevan dengan task; jangan membaca ulang dokumen yang tidak terkait.

## Mulai Task

1. Baca `/mnt/D/Obsidian/Project1/SkripsiML/AI-CONTEXT.md` untuk milestone, next action, struktur, dan keputusan terkunci.
2. Baca `/mnt/D/Obsidian/Project1/SkripsiML/File_Structure.md` sebelum membuat, memindahkan, atau mengubah kode.
3. Baca `/mnt/D/Obsidian/Project1/SkripsiML/Tickets` untuk rencana terkait task.
4. Baca `/mnt/D/Obsidian/Project1/SkripsiML/00-System-Overview.md` saat istilah domain atau gambaran sistem diperlukan.
5. Sebelum edit kode, identifikasi file dan pola yang sudah ada; buat rencana singkat bila perubahan melibatkan lebih dari satu file.

Jika path wajib tidak tersedia, berhenti sebelum edit dan laporkan path yang gagal. Jangan mengganti lokasi berdasarkan tebakan.

## Pemilihan Skill

Muat skill melalui tool `skill` sebelum langkah kerja yang dicakup skill. Skill yang tidak tersedia di runtime tidak boleh dianggap sudah dimuat; laporkan konflik dan gunakan aturan proyek yang tersedia.

| Kondisi task | Skill wajib |
| --- | --- |
| Merancang fitur baru sebelum implementasi | `brainstorming` |
| Menginvestigasi bug sulit direproduksi | `diagnosing-bugs` |
| Menulis atau refactor Rust | `rust-best-practices` |
| Rust async, Tokio, atau concurrency | `rust-async-patterns` |
| TypeScript generics, conditional/mapped types, atau type utility kompleks | `typescript-advanced-types` |
| Membuat atau memperbaiki test dengan pendekatan test-first | `tdd` |
| Mendesain boundary atau interface modul | `codebase-design` |
| Mendesain atau memoles frontend | `impeccable` atau `frontend-design` |
| Review eksplisit atas diff, branch, atau PR | `code-review` |
| Menulis atau mengubah `AGENTS.md`, `CLAUDE.md`, atau skill | `writing-for-agents` |
| Mendalami domain model atau mencatat keputusan arsitektur | `domain-modeling` |

Muat semua skill yang cocok bila task melintasi beberapa kondisi. Jangan memanggil skill yang hanya tercantum di dokumen lama tetapi tidak tersedia.

## Dokumentasi Dependensi (Context7 MCP)

- Gunakan Context7 sebelum menyarankan atau mengubah penggunaan API, konfigurasi, atau perintah library, framework, SDK, dan CLI. Cari ID dengan `resolve-library-id`, lalu ambil dokumentasi dengan `query-docs`. Jika versi tercantum di proyek, gunakan versi itu saat kueri.
- Jika Context7 tidak tersedia, pakai dokumentasi resmi dan catat fallback di ringkasan. Untuk logika internal yang tidak bergantung pada API eksternal, cukup gunakan kode dan dokumentasi proyek.

## Siklus Kerja

- **Rencana**: pastikan tujuan, ruang lingkup, dependensi, dan acceptance criteria jelas. Minta keputusan pengguna bila pilihan produk/arsitektur belum ditentukan.
- **Implementasi**: gunakan pola dan komponen yang sudah ada; buat diff sekecil mungkin.
- **Verifikasi**: jalankan pemeriksaan yang relevan, lalu periksa diff dan hasil tes. Jangan mengklaim lolos bila belum dijalankan.
- **Tes tiket berdurasi panjang**: setelah implementasi, jalankan tes cepat yang relevan. Jika tes wajib diperkirakan terlalu lama, serahkan ke pengguna di balasan akhir: sebutkan perintah atau langkah tes, direktori kerja, dan kriteria lulus. Minta pengguna balas `lulus` atau kirim output error jika gagal. Tandai tiket **implementasi selesai, verifikasi menunggu konfirmasi pengguna**. Akhiri giliran tanpa menunggu atau polling; jangan tandai tiket selesai sebelum tes wajib terkonfirmasi.
- **Review**: bila diminta review, nilai kesesuaian standar proyek dan pemenuhan spesifikasi secara terpisah.
- **Selesai**: ringkas file yang berubah, verifikasi, dan keputusan atau batasan yang masih terbuka.

---

## Aturan Coding

### Umum

- Satu file memiliki satu tanggung jawab; entry point seperti `main.rs`, `lib.rs`, `main.py`, dan `App.tsx` tetap tipis.
- Cari implementasi yang ada sebelum menambah file atau abstraksi. Jangan menambah dependency tanpa persetujuan pengguna.
- Jangan ubah nama command Tauri yang dipakai frontend tanpa persetujuan breaking change.
- Jangan commit kecuali diminta eksplisit.

### Rust

- Command boundary mengembalikan `Result<T, String>`.
- Logic baru menghindari `panic!`, `unwrap()` dan `expect()`; map error ke string di boundary.
- Command baru berada di `src-tauri/src/commands/<domain>/` dan didaftarkan di `commands/registry.rs`.
- Model shared berada di `src-tauri/src/models/`; query SQLite berada di `src-tauri/src/db/<domain>.rs`.
- Gunakan `pub(crate)` untuk helper internal. `mod.rs` hanya untuk deklarasi/re-export sederhana.
- Pertimbangkan pemecahan file saat melewati sekitar 150–200 baris atau mencampur domain/tanggung jawab.
- Header file Rust mengikuti konvensi proyek: `// filepath: src/...`.
- Gunakan `rust-best-practices`; tambahkan `rust-async-patterns` untuk async/Tokio/concurrency.

### TypeScript / React

- State global memakai Zustand. Import store UI melalui `src/stores/pipeline`, bukan file slice langsung.
- Import Tauri memakai `import { invoke } from '@tauri-apps/api/core'`.
- Flow utama tidak memakai submit `<form>`; gunakan aksi eksplisit `onClick` sesuai pola proyek.
- Fitur UI berada di `src/features/<feature>/`. Tempatkan kode di `src/shared/` hanya bila sudah dipakai oleh sedikitnya dua consumer.
- Untuk UI, baca primitive di `src/shared/components/ui/` dan gunakan primitive yang tersedia (`Button`, `Card`, `Badge`, `Input`, `Select`, `Modal`). Perluas primitive yang ada bila perlu; hindari membuat duplikat.
- Gunakan React Icons, bukan emoji teks, di komponen UI.
- Ikuti `DESIGN.md`: precision instrument, clean, calm, Sage `#3D7A5F` / Sienna; hindari neon, glassmorphism, dan gamified styling.
- Gunakan `typescript-advanced-types` hanya untuk desain tipe kompleks, bukan tipe sederhana.

### Python Engine

- Validasi AST sebelum menjalankan kode pengguna.
- Import yang diizinkan: `pandas`, `numpy`, `sklearn`, `matplotlib`, `seaborn`, `scipy`, `math`, `json`, `warnings`.
- Import yang dilarang di sandbox: `os`, `sys`, `subprocess`, `socket`, `requests`, `urllib`, `pickle`; builtins `open`, `exec`, dan `eval` juga dilarang.
- Endpoint FastAPI berada di `python-engine/routers/`; logic utilitas/sandbox berada di `python-engine/utils/`.
- Normalisasi path Windows menjadi forward slash atau escape backslash saat menyisipkan path ke template Python.
- Operasi file yang menulis teks UTF-8 menetapkan encoding secara eksplisit.

---

## Roadmap Fitur

Untuk fitur baru pada domain yang sudah ada:

1. Masukkan ke Phase terkait di `09-Roadmap.md`; jangan mengubah urutan milestone yang sudah selesai.
2. Catat status `Planned (Post-Phase X)` atau `In Progress`.
3. Catat fitur di bagian Ad-Hoc Features pada `11-Bug-Feature-Tracker.md`.
4. Tentukan prioritas: sekarang, sprint berikutnya, atau post-phase.

Jangan membuat nomor milestone pecahan baru secara impulsif.

## Catatan Akhir Sesi

Sebelum memperbarui dokumentasi vault, ikuti `/mnt/D/Obsidian/Project1/SkripsiML/Context/04-Vault-Writing-Guide.md`, terutama SOP Code-First Recency Check. Panduan itu menjadi sumber format tracker/progress, aturan anti-duplikasi, dan pruning; jangan menyalin aturan lengkap ke pointer ini.

Perbarui dokumen Obsidian hanya bila task mengubah status, keputusan, atau struktur yang dicatatnya:

- `AI-CONTEXT.md`: status milestone, next action, atau codebase state berubah.
- `10-Progress-Log.md`: catat pekerjaan sesi yang relevan.
- `11-Bug-Feature-Tracker.md`: bug ditemukan atau fitur ad-hoc diminta.
- `Decisions/00-Decision-Log.md` atau ADR: keputusan arsitektur besar dibuat.
- `File_Structure.md`: file/folder ditambahkan, dipindah, atau dihapus.

Jangan mengubah dokumen tersebut bila tidak ada perubahan yang perlu dicatat.

## Paths Obsidian

| Dokumen | Path |
| --- | --- |
| Project code (workspace aktif) | Root worktree Git saat ini (`git rev-parse --show-toplevel`) |
| Obsidian vault | `/mnt/D/Obsidian/Project1/SkripsiML/` |
| AI context | `/mnt/D/Obsidian/Project1/SkripsiML/AI-CONTEXT.md` |
| Struktur file | `/mnt/D/Obsidian/Project1/SkripsiML/File_Structure.md` |
| Vault writing guide | `/mnt/D/Obsidian/Project1/SkripsiML/Context/04-Vault-Writing-Guide.md` |
| Tracker | `/mnt/D/Obsidian/Project1/SkripsiML/11-Bug-Feature-Tracker.md` |
| Progress log | `/mnt/D/Obsidian/Project1/SkripsiML/10-Progress-Log.md` |
| Domain overview | `/mnt/D/Obsidian/Project1/SkripsiML/00-System-Overview.md` |

## Knowledge Graph (graphify)

Graf kode berada di `graphify-out/`: diparse lokal dari AST, tanpa API key, dan tidak di-commit.

- Untuk pertanyaan tentang kode, jalankan `graphify query "<pertanyaan>"` sebelum grep, search, atau membaca file. Gunakan `graphify path "<A>" "<B>"` untuk hubungan antar simbol dan `graphify explain "<nama>"` untuk satu konsep. Sisipkan aturan ini ke prompt subagent yang menelusuri kode.
- Baca file mentah hanya pada baris yang sudah ditunjuk hasil graf atau pembacaan sebelumnya.
- `graphify-out/GRAPH_REPORT.md` dipakai untuk tinjauan arsitektur luas; `graphify-out/wiki/index.md` (bila ada) untuk navigasi.
- Setelah mengubah kode, jalankan `graphify update .` (AST saja, tanpa biaya API). Perubahan pada `graphify-out/` setelah hook atau update adalah normal.
- `/graphify` memuat skill graphify; ikuti instruksi skill sebelum langkah kerja lain.
