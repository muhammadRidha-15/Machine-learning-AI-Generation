import { describe, expect, it, vi } from 'vitest'
import { ProjectCloseGuardController, type CloseGuardBackend, type CloseGuardEventAdapter } from './closeGuardController'
import type { ProjectOperationResult } from './projectOperationQueue'

type Listener = (request: { requestId: string; windowLabel: string; kind: 'quit' | 'tray-quit' }) => void

class FakeCloseAdapter implements CloseGuardEventAdapter {
  closeListener: ((event: { preventDefault(): void; windowLabel: string }) => void) | null = null
  backendListener: Listener | null = null

  listenForClose(listener: (event: { preventDefault(): void; windowLabel: string }) => void) {
    this.closeListener = listener
    return () => { this.closeListener = null }
  }

  listenForBackendClose(listener: Listener) {
    this.backendListener = listener
    return () => { this.backendListener = null }
  }

  requestWindowClose(windowLabel = 'main') {
    const preventDefault = vi.fn()
    this.closeListener?.({ preventDefault, windowLabel })
    return preventDefault
  }

  requestApplicationClose(requestId: string, kind: 'quit' | 'tray-quit') {
    this.backendListener?.({ requestId, windowLabel: 'main', kind })
  }
}

function setup(overrides: { dirty?: boolean; autoSave?: boolean; hasActivePath?: boolean; saveResult?: ProjectOperationResult } = {}) {
  const adapter = new FakeCloseAdapter()
  const backend: CloseGuardBackend = {
    begin: vi.fn(async () => ({ requestId: 'request-1', windowLabel: 'main', kind: 'window-close' as const })),
    complete: vi.fn(async () => undefined),
    cancel: vi.fn(async () => undefined),
  }
  const saveResult: ProjectOperationResult = overrides.saveResult ?? { status: 'exported' }
  const queue = { request: vi.fn(async () => saveResult) }
  const dialogs = { openDirtyDialog: vi.fn(), closeDirtyDialog: vi.fn(), setCloseError: vi.fn() }
  const controller = new ProjectCloseGuardController({
    adapter,
    backend,
    queue,
    dialogs,
    isDirty: () => overrides.dirty ?? true,
    isAutoSaveEnabled: () => overrides.autoSave ?? false,
    hasActivePath: () => overrides.hasActivePath ?? true,
  })
  controller.attach()
  return { adapter, backend, controller, dialogs, queue }
}

describe('ProjectCloseGuardController', () => {
  it('completes a clean window close without opening the dirty dialog', async () => {
    const { adapter, backend, dialogs } = setup({ dirty: false })
    const preventDefault = adapter.requestWindowClose()
    await vi.waitFor(() => expect(backend.complete).toHaveBeenCalledOnce())
    expect(preventDefault).toHaveBeenCalledOnce()
    expect(dialogs.openDirtyDialog).not.toHaveBeenCalled()
  })

  it('saves a dirty project through the queue before completing close', async () => {
    const { adapter, backend, controller, dialogs, queue } = setup()
    adapter.requestWindowClose()
    await vi.waitFor(() => expect(dialogs.openDirtyDialog).toHaveBeenCalledWith('close-project'))
    await controller.save()
    expect(queue.request).toHaveBeenCalledWith({ kind: 'close-save' })
    expect(backend.complete).toHaveBeenCalledWith('request-1', 'main')
  })

  it('keeps the dirty dialog open when Save As is cancelled or fails', async () => {
    const { adapter, backend, controller, dialogs } = setup({ saveResult: { status: 'cancelled' } })
    adapter.requestWindowClose()
    await controller.save()
    expect(dialogs.closeDirtyDialog).not.toHaveBeenCalled()
    expect(backend.complete).not.toHaveBeenCalled()
    expect(controller.state).toBe('awaiting-decision')
  })

  it('keeps an unsaved project open and shows an actionable error when Save As fails', async () => {
    const { adapter, backend, controller, dialogs, queue } = setup({
      hasActivePath: false,
      saveResult: { status: 'failed', error: 'Path is read-only' },
    })
    adapter.requestWindowClose()
    await controller.save()

    expect(queue.request).toHaveBeenCalledWith({ kind: 'close-save' })
    expect(dialogs.setCloseError).toHaveBeenCalledWith('Perubahan belum dapat disimpan: Path is read-only')
    expect(backend.complete).not.toHaveBeenCalled()
  })

  it('completes a dirty close without saving only after Do Not Save is selected', async () => {
    const { adapter, backend, controller } = setup()
    adapter.requestWindowClose()
    await controller.discard()
    expect(backend.complete).toHaveBeenCalledWith('request-1', 'main')
  })

  it('cancels the backend request when the user cancels', async () => {
    const { adapter, backend, controller } = setup()
    adapter.requestWindowClose()
    await controller.cancel()
    expect(backend.cancel).toHaveBeenCalledWith('request-1', 'main')
    expect(controller.state).toBe('idle')
  })

  it('auto-saves dirty projects at close without showing a decision dialog', async () => {
    const { adapter, backend, dialogs, queue } = setup({ autoSave: true })
    adapter.requestWindowClose()
    await vi.waitFor(() => expect(backend.complete).toHaveBeenCalledOnce())
    expect(queue.request).toHaveBeenCalledWith({ kind: 'close-save' })
    expect(dialogs.openDirtyDialog).not.toHaveBeenCalled()
  })

  it('coalesces reentrant close requests into one modal and save', async () => {
    const { adapter, backend, controller, dialogs, queue } = setup()
    adapter.requestWindowClose()
    adapter.requestWindowClose()
    await vi.waitFor(() => expect(dialogs.openDirtyDialog).toHaveBeenCalledTimes(1))
    await controller.save()
    expect(backend.begin).toHaveBeenCalledOnce()
    expect(queue.request).toHaveBeenCalledOnce()
  })

  it.each(['quit', 'tray-quit'] as const)('uses the backend request for %s', async (kind) => {
    const { adapter, backend, controller } = setup({ dirty: false })
    adapter.requestApplicationClose('request-from-backend', kind)
    await vi.waitFor(() => expect(backend.complete).toHaveBeenCalledWith('request-from-backend', 'main'))
    expect(controller.state).toBe('idle')
  })

  it('returns to the dirty decision when controlled destruction fails', async () => {
    const { adapter, backend, controller, dialogs } = setup({ dirty: false })
    vi.mocked(backend.complete).mockRejectedValueOnce(new Error('destroy failed'))
    adapter.requestWindowClose()

    await vi.waitFor(() => expect(controller.state).toBe('awaiting-decision'))
    expect(dialogs.setCloseError).toHaveBeenCalledOnce()
    expect(dialogs.openDirtyDialog).toHaveBeenCalledWith('close-project')
  })
})
