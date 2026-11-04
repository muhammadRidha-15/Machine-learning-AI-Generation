import { describe, expect, it, vi } from 'vitest'
import type { ProjectOperationResult } from './projectOperationQueue'
import { AutoSaveController, type AutoSaveClock, type AutoSaveScheduler } from './autoSaveController'

class FakeClock implements AutoSaveClock {
  nowMs = 0

  now() {
    return this.nowMs
  }
}

class FakeScheduler implements AutoSaveScheduler {
  private nextId = 0
  private tasks = new Map<number, { dueAt: number; callback: () => void }>()

  constructor(private readonly clock: FakeClock) {}

  setTimeout(callback: () => void, delayMs: number) {
    const id = ++this.nextId
    this.tasks.set(id, { dueAt: this.clock.now() + delayMs, callback })
    return id
  }

  clearTimeout(id: number) {
    this.tasks.delete(id)
  }

  advance(ms: number) {
    this.clock.nowMs += ms
    const due = [...this.tasks.entries()]
      .filter(([, task]) => task.dueAt <= this.clock.now())
      .sort(([, a], [, b]) => a.dueAt - b.dueAt)
    due.forEach(([id, task]) => {
      this.tasks.delete(id)
      task.callback()
    })
  }
}

const flushMicrotasks = async () => {
  await Promise.resolve()
  await Promise.resolve()
}

function setup() {
  const clock = new FakeClock()
  const scheduler = new FakeScheduler(clock)
  const queue = {
    request: vi.fn<(_: { kind: 'autosave' | 'save-as' }) => Promise<ProjectOperationResult>>(),
  }
  const preference = { enabled: false }
  const controller = new AutoSaveController({
    queue,
    preference: {
      read: () => preference.enabled,
      write: (enabled) => {
        preference.enabled = enabled
      },
    },
    getProjectState: () => ({
      projectGeneration: 1,
      revision: 2,
      dirty: true,
      activePath: 'C:/projects/project.mlflow',
      activePathTrust: 'trusted' as const,
    }),
    clock,
    scheduler,
  })
  return { controller, clock, preference, queue, scheduler }
}

describe('AutoSaveController', () => {
  it('persists the toggle and debounces autosave by 750ms using the fake scheduler', async () => {
    const { controller, preference, queue, scheduler } = setup()
    queue.request.mockResolvedValue({ status: 'exported' })

    await controller.setEnabled(true)
    controller.recordMutation()
    scheduler.advance(749)
    expect(queue.request).not.toHaveBeenCalled()

    scheduler.advance(1)
    await flushMicrotasks()
    expect(queue.request).toHaveBeenCalledWith({ kind: 'autosave' })
    expect(preference.enabled).toBe(true)
  })

  it('keeps a new-project toggle unchanged when Save As is cancelled', async () => {
    const { controller, queue } = setup()
    queue.request.mockResolvedValue({ status: 'cancelled' })
    const newProject = {
      projectGeneration: 1,
      revision: 1,
      dirty: true,
      activePath: null,
      activePathTrust: 'none' as const,
    }
    controller.replaceProjectStateReader(() => newProject)

    await expect(controller.setEnabled(true)).resolves.toBe(false)
    expect(controller.enabled).toBe(false)
    expect(queue.request).toHaveBeenCalledWith({ kind: 'save-as' })
  })

  it('applies a 30-second failure cooldown and only retries explicitly', async () => {
    const { controller, queue, scheduler } = setup()
    queue.request
      .mockResolvedValueOnce({ status: 'blocked-target', error: 'write failed' })
      .mockResolvedValueOnce({ status: 'exported' })
    await controller.setEnabled(true)
    controller.recordMutation()
    scheduler.advance(750)
    await flushMicrotasks()
    expect(queue.request).toHaveBeenCalledTimes(1)

    expect(controller.runtime.status).toBe('failed')
    controller.recordMutation()
    scheduler.advance(30_000)
    expect(queue.request).toHaveBeenCalledTimes(1)

    await controller.retry()
    expect(queue.request).toHaveBeenCalledTimes(2)
    expect(controller.runtime.status).toBe('inactive')
  })
})
