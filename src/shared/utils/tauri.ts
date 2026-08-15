// All Tauri invoke() calls go through this file.
// Components and stores must never call invoke() directly.
// Add typed wrappers here as commands are registered.
import { invoke } from '@tauri-apps/api/core';

export async function tauriInvoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  return invoke<T>(command, args);
}
