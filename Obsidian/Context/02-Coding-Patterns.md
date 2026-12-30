# Coding Patterns

Pola berikut mengikuti struktur MLFlow Studio saat ini. Untuk perilaku yang berubah, periksa implementasi dan test terlebih dahulu.

## React dan TypeScript

### Shared UI primitives

Gunakan primitive yang tersedia dari `src/shared/components/ui/`: `Button`, `Card`, `Badge`, `Input`, `Select`, dan compound `Modal`. Jangan mengganti primitive dengan elemen atau wrapper paralel. Gunakan Tailwind untuk styling deklaratif; jangan manipulasi hover melalui JavaScript.

### Zustand

Pilih hanya state dan action yang dipakai komponen agar perubahan state lain tidak memicu render:

```typescript
const steps = usePipelineStore((state) => state.steps)
const approveStep = usePipelineStore((state) => state.approveStep)
```

Store utama diekspor melalui `src/stores/pipeline`; slices berada di `src/stores/pipeline/`.

### Tauri IPC

Gunakan adapter proyek `tauriInvoke()` dari `src/shared/utils/tauri.ts`; jangan impor `@tauri-apps/api/core` langsung di fitur. Tangani error di boundary UI dan tampilkan melalui state/error pattern fitur terkait.

## Rust dan Tauri

### Command boundary

Command baru berada di `src-tauri/src/commands/<domain>/`, terdaftar melalui `src-tauri/src/commands/registry.rs`, dan mengembalikan `Result<T, String>`:

```rust
#[tauri::command]
pub async fn cmd_example() -> Result<String, String> {
    Ok("result".to_string())
}
```

### AppState

Gunakan accessor fallible seperti `state.db()?` atau `state.ai_router()?`. Map error ke `String` pada command boundary; jangan akses resource state dengan `.lock().unwrap()` atau `.expect()`.

### SQLite

Query berada di `src-tauri/src/db/<domain>.rs`; schema berada di `src-tauri/src/db/schema.rs`. Inisialisasi schema dan seed berjalan sebelum migrasi, jadi seed hanya boleh merujuk kolom baseline yang sudah tersedia pada tahap itu.

## Python engine

### Validasi kode pengguna

Validasi AST sebelum eksekusi. Pertahankan allowlist import dan larangan builtin sesuai implementasi di `python-engine/utils/validator.py`; jangan mengandalkan validasi string atau menjalankan kode sebelum validator menyatakan aman.

### Endpoint dan domain logic

Endpoint FastAPI berada di `python-engine/routers/`; logic reusable berada di `python-engine/core/` atau `python-engine/utils/` sesuai tanggung jawabnya. Gunakan model request/response dari `python-engine/models/` bila sesuai pola router.

### Path dan encoding

Saat menyisipkan path Windows ke template Python, normalisasi menjadi forward slash atau escape backslash. Operasi tulis teks UTF-8 menetapkan `encoding="utf-8"`.
