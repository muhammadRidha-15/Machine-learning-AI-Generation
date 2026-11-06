import { listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { DIAGNOSTICS_UI_EVENT, type DiagnosticsUiEvent } from '../../../shared/types/diagnostics'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const operations = new Set(['startup', 'shutdown', 'sidecar', 'upload', 'profiling', 'objective', 'planning', 'chat', 'recommendation', 'step_execution', 'session', 'training', 'evaluation', 'visualization', 'export', 'project_save', 'project_open', 'package', 'settings', 'memory', 'background_job', 'frontend', 'logger', 'unknown'])
const outcomes = new Set(['success', 'failed', 'cancelled', 'blocked'])
const errors = new Set(['unknown', 'timeout', 'ast_rejected', 'authentication', 'forbidden', 'rate_limited', 'provider_server_error', 'provider_http_error', 'io_error', 'quota_exceeded', 'invalid_record'])
const causes = new Set(['unknown', 'timeout', 'validation', 'authentication', 'network', 'provider', 'io', 'quota', 'internal'])
const providers = new Set(['openai', 'claude', 'gemini', '9router'])
const subscribers = new Set<(event: DiagnosticsUiEvent) => void>()
const relations = new Map<string, string>()
const seen = new Map<string, true>()

export function subscribeDiagnostics(callback: (event: DiagnosticsUiEvent) => void): () => void {
  subscribers.add(callback)
  return () => { subscribers.delete(callback) }
}

export function getExecutionId(requestId: string): string | undefined {
  return relations.get(requestId)
}

function boundedSet<K, V>(map: Map<K, V>, key: K, value: V): void {
  map.delete(key)
  map.set(key, value)
  if (map.size > 128) map.delete(map.keys().next().value as K)
}

function validEvent(value: unknown, windowId: string): value is DiagnosticsUiEvent {
  if (!value || typeof value !== 'object') return false
  const e = value as Record<string, unknown>
  return e.schema_version === 1 && e.origin_window_id === windowId &&
    typeof e.event_id === 'string' && uuid.test(e.event_id) &&
    typeof e.request_id === 'string' && uuid.test(e.request_id) &&
    (e.execution_id === undefined || (typeof e.execution_id === 'string' && uuid.test(e.execution_id))) &&
    typeof e.operation === 'string' && operations.has(e.operation) &&
    (e.phase === 'attempt' || e.phase === 'terminal') &&
    typeof e.outcome === 'string' && outcomes.has(e.outcome) &&
    (e.error_code === undefined || (typeof e.error_code === 'string' && errors.has(e.error_code))) &&
    (e.cause_category === undefined || (typeof e.cause_category === 'string' && causes.has(e.cause_category))) &&
    (e.provider === undefined || (typeof e.provider === 'string' && providers.has(e.provider))) &&
    (e.fallback_used === undefined || typeof e.fallback_used === 'boolean') &&
    e.incident_key === undefined
}

export async function startDiagnosticsUiListener(signal?: AbortSignal): Promise<() => void> {
  const windowId = getCurrentWindow().label
  const unlisten = await listen<unknown>(DIAGNOSTICS_UI_EVENT, ({ payload }) => {
    if (signal?.aborted || !validEvent(payload, windowId) || seen.has(payload.event_id)) return
    boundedSet(seen, payload.event_id, true)
    if (payload.execution_id) boundedSet(relations, payload.request_id, payload.execution_id)
    for (const subscriber of subscribers) {
      try { subscriber(payload) } catch { /* A consumer cannot break the bridge. */ }
    }
  })
  return () => { unlisten() }
}
