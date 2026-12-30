# Phase 6 — Multi-Provider AI & Realtime Chat Bridge

> **Domain:** Gateway AI provider dinamis, real-time chat pipeline controller, Chat Context Memory (Mem0-like).
> **Status:** ✅ Selesai
> **Target Versi:** MLFlow Studio v0.7.0
> **Last Updated:** 2026-09-24

---

## 1. Overview

Phase 6 memperluas kapabilitas AI Chat menjadi **co-pilot pipeline** yang sesungguhnya:
1. **Multi AI Provider Gateway** (`✅ Selesai - TICK-701`) — switching provider secara dinamis (9Router, Gemini, Claude, OpenAI)
2. **Realtime Chat Pipeline Controller** (`✅ Selesai - TICK-602 & TICK-604`) — AI Chat bisa langsung mengontrol pipeline via action proposal
3. **Chat Context Memory (Mem0-like)** (`✅ Selesai - TICK-603`) — AI Chat mengingat preferensi dan konteks user lintas sesi
4. **Token Tracking lengkap** (`✅ Selesai - TICK-605`) — setiap AI call dari Chat tercatat di indikator token global

---

## 2. Arsitektur Sistem

```
┌───────────────────────────────────────────────────────────────────────────────────┐
│                                   FRONTEND UI                                     │
│  - Chat Panel (full domain awareness)   - ChatMemoryIndicator                     │
│  - Action Proposal Card                 - Provider Selector (Settings - TICK-701)  │
│  - Token Usage Badge (per-call + total) - Memory Context Tooltip                  │
└──────────────────────────────► ▲ ◄──────────────────────────────────────────────┘
                                 │ Tauri IPC
┌────────────────────────────────┴──────────────────────────────────────────────────┐
│                               TAURI BACKEND (RUST)                                │
│                                                                                   │
│  ┌──────────────────────┐   ┌────────────────────────┐   ┌─────────────────────┐  │
│  │ Multi-Provider       │   │ Chat Memory Engine     │   │ Token Tracker       │  │
│  │ Gateway (TICK-701)   │   │ (Mem0-like, dari P5)   │   │ track_usage_and_emit│  │
│  │ (9Router/Gemini/     │   │ - Upsert context       │   │ per AI call         │  │
│  │  Claude/OpenAI)      │   │ - Retrieve context     │   │                     │  │
│  └──────────────────────┘   │ - Relevance decay      │   └─────────────────────┘  │
│                              └────────────────────────┘                           │
│  ┌──────────────────────┐   ┌────────────────────────┐                            │
│  │ Chat Send Command    │   │ Chat Action Handler    │                            │
│  │ (cmd_send_chat)      │   │ (cmd_apply_chat_action)│                            │
│  │ - Inject chat memory │   │ - add_step             │                            │
│  │ - Inject pipeline    │   │ - delete_step          │                            │
│  │   context (full)     │   │ - change_target        │                            │
│  │ - track_usage_emit   │   │ - regenerate_step      │                            │
│  │ └────────────────────┘   │ - track_usage_emit     │                            │
│  │                          └────────────────────────┘                            │
└───────────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Fitur Detail

### 3.1 Multi AI Provider Gateway (`src-tauri/src/commands/settings.rs` + `src-tauri/src/ai/providers/`) (`✅ Selesai - TICK-701`)

**Fitur:**
- Kolom `is_active` & `selected_model` di SQLite `ai_config`: `"9router"`, `"gemini"`, `"claude"`, `"openai"`.
- UI Settings Modal: tab provider selector + `ProviderTabPanel.tsx` untuk API Key, pilihan model, dan test koneksi.
- Client HTTP Rust: `NineRouterClient` (`router9_client.rs`), `GeminiClient` (`gemini.rs`), `ClaudeClient` (`claude.rs`), `OpenAIClient` (`openai.rs`).
- `Router9` (`ai/providers/router.rs`) membaca `active_provider` dari database saat setiap AI call → dispatch ke provider yang sesuai.
- Fallback chain: jika provider aktif belum siap → fallback otomatis ke 9Router → Gemini.

**Token Tracking:**
- Semua provider mengembalikan `prompt_tokens` dan `completion_tokens` dari response JSON API resmi.
- `track_usage_and_emit` dipanggil **setelah setiap AI call** dari semua provider tanpa exception.

**Tauri Commands:**
- `cmd_get_provider_config(provider: String) -> Result<ProviderConfig, String>`
- `cmd_set_provider_config(provider: String, api_key: Option<String>, model: Option<String>) -> Result<(), String>`
- `cmd_fetch_provider_models(provider: String, api_key: Option<String>) -> Result<Vec<String>, String>`
- `cmd_get_active_provider() -> Result<String, String>`
- `cmd_set_active_provider(provider: String) -> Result<(), String>`
- `cmd_test_provider_connection(provider: String) -> Result<bool, String>`

---

## 4. Tiket Implementasi & Urutan Pengerjaan

- **TICK-701:** Multi-Provider AI Gateway — DB schema, `ClaudeClient`, `OpenAIClient`, generic settings commands, `ProviderTabPanel.tsx` UI (`✅ Selesai`)
- **TICK-602:** Full Pipeline Domain Context Injection — `cmd_send_chat` dengan dataset_info, steps_context, target_columns, & model_eval_info (`✅ Selesai`)
- **TICK-603:** Chat Context Memory Integration — `chat_memory.rs` context retrieval, auto-extraction async, & startup relevance decay (`✅ Selesai`)
- **TICK-604:** Action Proposal System — `cmd_apply_chat_action`, `ChatProposalCard.tsx`, optimal step position resolver (`✅ Selesai`)
- **TICK-605:** UI Polish — `TokenBadge`, `useTokenUsage`, token tracking per AI call (`✅ Selesai`)
