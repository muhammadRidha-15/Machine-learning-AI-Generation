// All Tauri invoke() calls go through this file.
// Components and stores must never call invoke() directly.

import { invoke } from '@tauri-apps/api/core';

export interface BackendBridgeAdapter {
  invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>;
}

class DefaultTauriAdapter implements BackendBridgeAdapter {
  async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    return invoke<T>(command, args);
  }
}

let activeAdapter: BackendBridgeAdapter = new DefaultTauriAdapter();

export const BackendBridge = {
  /**
   * Replace the active IPC adapter (useful for unit tests or browser mocks).
   */
  setAdapter(adapter: BackendBridgeAdapter) {
    activeAdapter = adapter;
  },

  /**
   * Reset to default Tauri IPC adapter.
   */
  resetAdapter() {
    activeAdapter = new DefaultTauriAdapter();
  },

  /**
   * Invoke a backend command through the active adapter.
   */
  async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    return activeAdapter.invoke<T>(command, args);
  },
};

/**
 * Convenience export for calling backend commands.
 * Standardizes all Tauri IPC interactions across the app.
 */
export async function tauriInvoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  return BackendBridge.invoke<T>(command, args);
}
