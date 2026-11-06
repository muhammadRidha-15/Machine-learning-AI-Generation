import { tauriInvoke } from '../../../shared/utils/tauri'
import type { DiagnosticsUiEvent } from '../../../shared/types/diagnostics'

let pending = 0

// Never inspect or serialize the thrown value: it may contain user data.
export function reportFrontendFailure(requestId?: string): void {
  if (pending >= 128) return
  try {
    const event: DiagnosticsUiEvent = {
      schema_version: 1,
      event_id: crypto.randomUUID(),
      request_id: requestId ?? crypto.randomUUID(),
      origin_window_id: 'main',
      operation: 'frontend',
      phase: 'terminal',
      outcome: 'failed',
      error_code: 'unknown',
      cause_category: 'unknown',
    }
    pending += 1
    void tauriInvoke('cmd_log_frontend_event', { event }).catch(() => {}).finally(() => { pending -= 1 })
  } catch {
    // Logging is best effort, including when UUID generation is unavailable.
  }
}
