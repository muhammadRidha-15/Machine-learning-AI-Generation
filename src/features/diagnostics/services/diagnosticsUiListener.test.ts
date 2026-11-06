import { describe, expect, it, vi } from 'vitest'
import { getExecutionId, startDiagnosticsUiListener, subscribeDiagnostics } from './diagnosticsUiListener'

const transport = vi.hoisted(() => ({ handler: undefined as undefined | ((event: { payload: unknown }) => void), stop: vi.fn() }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async (_name, handler) => { transport.handler = handler; return transport.stop }) }))
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ label: 'main' }) }))

describe('diagnostics event listener', () => {
  it('filters schema and origin, deduplicates, limits relations and cleans up', async () => {
    const controller = new AbortController()
    const stop = await startDiagnosticsUiListener(controller.signal)
    const receive = vi.fn()
    const unsubscribe = subscribeDiagnostics(receive)
    const send = (payload: unknown) => transport.handler?.({ payload })
    const first = { schema_version: 1, event_id: crypto.randomUUID(), request_id: crypto.randomUUID(), execution_id: crypto.randomUUID(), origin_window_id: 'main', operation: 'step_execution', phase: 'terminal', outcome: 'success' }
    send({ ...first, schema_version: 2 })
    send({ ...first, origin_window_id: 'other' })
    expect(receive).not.toHaveBeenCalled()
    send(first); send(first)
    expect(receive).toHaveBeenCalledTimes(1)
    expect(getExecutionId(first.request_id)).toBe(first.execution_id)
    for (let i = 0; i < 128; i++) send({ ...first, event_id: crypto.randomUUID(), request_id: crypto.randomUUID(), execution_id: crypto.randomUUID() })
    expect(getExecutionId(first.request_id)).toBeUndefined()
    controller.abort()
    send({ ...first, event_id: crypto.randomUUID() })
    expect(receive).toHaveBeenCalledTimes(129)
    stop(); unsubscribe()
    expect(transport.stop).toHaveBeenCalled()
  })
})
