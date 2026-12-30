# AI Integration — Provider, Prompt, Memory

## Batas runtime

Seluruh panggilan LLM berjalan di Rust backend. Python sidecar menangani profiling dan eksekusi/training ML, bukan provider AI. Client dan router berada di `src-tauri/src/ai/providers/`; konfigurasi aktif disimpan melalui konfigurasi AI aplikasi.

| Provider | Implementasi | Endpoint/config |
|---|---|---|
| 9Router | `NineRouterClient` (OpenAI-compatible) | Default `http://localhost:20128/v1`; client menyimpan `base_url` dan mengambil model dari `/models` |
| Gemini | `GeminiClient` | Google Generative Language API |
| Claude | `ClaudeClient` | Anthropic Messages API |
| OpenAI | `OpenAIClient` | OpenAI Chat Completions API |

Model dan `base_url` tersimpan dalam konfigurasi provider; 9Router client membentuk URL model dari base URL konfigurasi. Jangan anggap endpoint, model default, atau daftar model di dokumen ini sebagai konfigurasi lengkap; source client/config adalah rujukan terkini.

## Dispatch dan fallback

`Router9::route` mengirim permintaan ke `active_provider`. Jika provider aktif gagal/tidak tersedia, fallback dicoba dalam urutan 9Router, Gemini, Claude, OpenAI dengan provider aktif dikecualikan dari percobaan ulang. Semua provider gagal menghasilkan error terakhir; tidak ada client terkonfigurasi menghasilkan pesan konfigurasi. `TaskType` mengelompokkan CodeGeneration, DataAnalysis, dan ChatQA; router saat ini tidak memakai tipe itu untuk ranking model.

## Prompt engine

`src-tauri/src/ai/engine/prompt_engine.rs` memuat template Markdown dari `ai-reference/prompts/`, menghapus YAML frontmatter, lalu mengganti placeholder `{{variable_name}}`. `render_step_prompt_with_memory` menyisipkan skill sesuai tipe langkah, preprocessing guide yang dipetakan berdasarkan step, context algoritma, dan konteks memori. Prompt system/user dan versi iterasinya adalah aset Markdown di `ai-reference/prompts/`; Rust tidak menetapkan format versi. Template aktif memuat Step A `plan-pipeline-steps` dan Step B `plan-pipeline-methods`.

`parser.rs` memusatkan ekstraksi JSON, parsing respons kode, dan sanitasi kode yang dihasilkan. Template dan aset prompt tetap sumber kebenaran instruksi model.

## Memory

`memory_retriever.rs` mengumpulkan konteks memori relevan (procedural, failure, dan chat context) dengan anggaran gabungan 1000 token. `chat_memory.rs` mengekstrak fakta/preferensi dari percakapan lewat router dan memiliki fallback heuristik. `self_learning.rs` menangani diagnosis kegagalan dan usulan patch. Memori memperkaya prompt; bukan pengganti validasi sandbox atau sumber data otoritatif.

## Source

- `src-tauri/src/ai/providers/{router.rs,router9_client.rs,gemini.rs,claude.rs,openai.rs}`
- `src-tauri/src/ai/engine/{prompt_engine.rs,parser.rs}`
- `src-tauri/src/ai/memory/{memory_retriever.rs,chat_memory.rs,self_learning.rs}`
- `ai-reference/prompts/`
