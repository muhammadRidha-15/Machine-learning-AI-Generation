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
let failureObserver: ((requestId?: string) => void) | undefined;

export function setIpcFailureObserver(observer?: (requestId?: string) => void) {
  failureObserver = observer;
}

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
  let requestId: string | undefined;
  try { requestId = command === 'cmd_run_step' ? crypto.randomUUID() : undefined; } catch { /* Preserve command behavior. */ }
  const invokeArgs = requestId ? { ...args, diagnosticsContext: { request_id: requestId } } : args;
  try {
    return await BackendBridge.invoke<T>(command, invokeArgs);
  } catch (error) {
    let message = '';
    try { message = error instanceof Error ? error.message : String(error); } catch { /* Unprintable errors are not cancellations. */ }
    // Skip diagnostics for user-initiated cancellation sentinel so cancels are not logged as failures.
    if (command !== 'cmd_log_frontend_event' && !message.startsWith('EXECUTION_CANCELLED')) {
      try { failureObserver?.(requestId); } catch { /* Diagnostics must not affect IPC. */ }
    }
    throw error;
  }
}
