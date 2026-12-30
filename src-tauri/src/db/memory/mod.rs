// filepath: src-tauri/src/db/memory/mod.rs
//
// Operasi database untuk Phase 5 — AI Memory & Self-Learning System.

pub(crate) mod chat;
pub(crate) mod episodic;
pub(crate) mod evaluations;
pub(crate) mod failures;
pub(crate) mod patches;
pub(crate) mod procedural;
pub(crate) mod stats;
pub(crate) mod templates;

#[allow(unused_imports)]
pub(crate) use chat::*;
#[allow(unused_imports)]
pub(crate) use episodic::*;
#[allow(unused_imports)]
pub(crate) use failures::*;
#[allow(unused_imports)]
pub(crate) use patches::*;
#[allow(unused_imports)]
pub(crate) use procedural::*;
#[allow(unused_imports)]
pub(crate) use stats::*;

#[cfg(test)]
mod tests;
