// filepath: src/ai/mod.rs

pub mod engine;
pub mod memory;
pub mod providers;

pub use engine::parser;
pub use engine::prompt_engine;

pub use memory::chat_memory;
pub use memory::memory_retriever;
pub use memory::self_learning;

#[allow(unused_imports)]
pub use providers::antigravity;
pub use providers::claude;
pub use providers::gemini;
pub use providers::openai;
pub use providers::router;
pub use providers::router9_client;
