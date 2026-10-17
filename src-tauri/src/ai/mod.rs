// filepath: src/ai/mod.rs

pub(crate) mod engine;
pub(crate) mod memory;
pub(crate) mod providers;

pub(crate) use engine::parser;
pub(crate) use engine::prompt_engine;

pub(crate) use memory::chat_memory;
pub(crate) use memory::memory_retriever;
pub(crate) use memory::self_learning;

pub(crate) use providers::claude;
pub(crate) use providers::gemini;
pub(crate) use providers::openai;
pub(crate) use providers::router;
pub(crate) use providers::router9_client;
