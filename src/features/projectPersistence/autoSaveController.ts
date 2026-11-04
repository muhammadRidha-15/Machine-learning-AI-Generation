import type { ProjectOperationEvent, ProjectOperationResult } from './projectOperationQueue.types'

const DEBOUNCE_MS = 750
const COOLDOWN_MS = 30_000

export interface AutoSaveClock {
  now(): number
}

export interface AutoSaveScheduler {
  setTimeout(callback: () => void, delayMs: number): number
  clearTimeout(id: number): void
}

export interface AutoSavePreference {
  read(): boolean
  write(enabled: boolean): void
}

export interface AutoSaveProjectState {
  projectGeneration: number
  revision: number
  dirty: boolean
  activePath: string | null
  activePathTrust: 'none' | 'trusted' | 'untrusted' | 'missing'
}

export interface AutoSaveQueue {
  request(request: { kind: 'autosave' | 'save-as' }): Promise<ProjectOperationResult>
  subscribe?(listener: (event: ProjectOperationEvent) => void): () => void
}

export interface AutoSaveRuntime {
  status: 'inactive' | 'scheduled' | 'running' | 'failed'
  failedAt: number | null
  cooldownUntil: number | null
  failureGeneration: number | null
}

export interface AutoSaveControllerDependencies {
  queue: AutoSaveQueue
  preference: AutoSavePreference
  getProjectState(): AutoSaveProjectState
  clock: AutoSaveClock
  scheduler: AutoSaveScheduler
}

/** Owns persisted Auto Save preference and session-only failure timing. */
export class AutoSaveController {
  private getProjectState: () => AutoSaveProjectState
  private timerId: number | null = null
  private unsubscribeQueue: (() => void) | null = null
  private _enabled: boolean
  private _runtime: AutoSaveRuntime = {
    status: 'inactive',
    failedAt: null,
    cooldownUntil: null,
    failureGeneration: null,
  }

  constructor(private readonly dependencies: AutoSaveControllerDependencies) {
    this.getProjectState = dependencies.getProjectState
    this._enabled = dependencies.preference.read()
    this.unsubscribeQueue = dependencies.queue.subscribe?.((event) => {
      if (event.result.status === 'exported' && event.request.kind !== 'autosave') {
        this.notifyManualSaveSucceeded()
      }
      if (event.result.status === 'imported') this.notifyProjectReplaced()
    }) ?? null
  }

  get enabled() {
    return this._enabled
  }

  get runtime(): Readonly<AutoSaveRuntime> {
    return this._runtime
  }

  replaceProjectStateReader(getProjectState: () => AutoSaveProjectState) {
    this.getProjectState = getProjectState
  }

  dispose() {
    this.cancelScheduled()
    this.unsubscribeQueue?.()
    this.unsubscribeQueue = null
  }

  async setEnabled(enabled: boolean): Promise<boolean> {
    if (enabled === this._enabled) return true
    if (!enabled) {
      this._enabled = false
      this.dependencies.preference.write(false)
      this.cancelScheduled()
      this.resetRuntime()
      return true
    }

    if (!this.getProjectState().activePath) {
      const outcome = await this.dependencies.queue.request({ kind: 'save-as' })
      if (outcome.status !== 'exported') return false
    }

    this._enabled = true
    this.dependencies.preference.write(true)
    this.resetRuntime()
    if (this.getProjectState().dirty) this.schedule()
    return true
  }

  recordMutation() {
    if (!this._enabled || this.isCoolingDown()) return
    this.schedule()
  }

  notifyManualSaveSucceeded() {
    this.resetRuntime()
  }

  notifyProjectReplaced() {
    this.cancelScheduled()
    this.resetRuntime()
  }

  async retry(): Promise<ProjectOperationResult | null> {
    if (!this._enabled || this._runtime.status !== 'failed') return null
    this.cancelScheduled()
    return this.runAutoSave()
  }

  private schedule() {
    const state = this.getProjectState()
    if (!state.dirty || !state.activePath || state.activePathTrust !== 'trusted') return
    this.cancelScheduled()
    this._runtime = { ...this._runtime, status: 'scheduled' }
    this.timerId = this.dependencies.scheduler.setTimeout(() => {
      this.timerId = null
      void this.runAutoSave()
    }, DEBOUNCE_MS)
  }

  private async runAutoSave(): Promise<ProjectOperationResult> {
    this._runtime = { ...this._runtime, status: 'running' }
    let outcome: ProjectOperationResult
    try {
      outcome = await this.dependencies.queue.request({ kind: 'autosave' })
    } catch (error) {
      outcome = { status: 'failed', error: error instanceof Error ? error.message : String(error) }
    }
    if (outcome.status === 'exported' || outcome.status === 'superseded' || outcome.status === 'cancelled') {
      this.resetRuntime()
      return outcome
    }

    const failedAt = this.dependencies.clock.now()
    this._runtime = {
      status: 'failed',
      failedAt,
      cooldownUntil: failedAt + COOLDOWN_MS,
      failureGeneration: this.getProjectState().projectGeneration,
    }
    return outcome
  }

  private isCoolingDown() {
    return this._runtime.cooldownUntil !== null && this.dependencies.clock.now() < this._runtime.cooldownUntil
  }

  private cancelScheduled() {
    if (this.timerId === null) return
    this.dependencies.scheduler.clearTimeout(this.timerId)
    this.timerId = null
  }

  private resetRuntime() {
    this._runtime = {
      status: 'inactive',
      failedAt: null,
      cooldownUntil: null,
      failureGeneration: null,
    }
  }
}
