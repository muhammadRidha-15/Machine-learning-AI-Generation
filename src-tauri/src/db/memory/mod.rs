// filepath: src-tauri/src/db/memory/mod.rs
//
// Operasi database untuk Phase 5 — AI Memory & Self-Learning System.

pub mod chat;
pub mod episodic;
pub mod failures;
pub mod patches;
pub mod procedural;
pub mod stats;

#[allow(unused_imports)]
pub use chat::*;
#[allow(unused_imports)]
pub use episodic::*;
#[allow(unused_imports)]
pub use failures::*;
#[allow(unused_imports)]
pub use patches::*;
#[allow(unused_imports)]
pub use procedural::*;
#[allow(unused_imports)]
pub use stats::*;

#[cfg(test)]
mod tests;
