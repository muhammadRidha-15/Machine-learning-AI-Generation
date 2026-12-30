import type {
  ProjectOperationKind,
  ProjectOperationQueueDependencies,
  ProjectOperationEvent,
  ProjectOperationRequest,
  ProjectOperationResult,
} from './projectOperationQueue.types'

export type {
  ProjectOperationClock,
  ProjectOperationQueueDependencies,
  ProjectOperationResult,
  ProjectOperationScheduler,
} from './projectOperationQueue.types'

const PRIORITY: Record<ProjectOperationKind, number> = {
  'close-save': 4,
  'open-project': 3,
  'manual-save': 2,
  'save-as': 2,
  'recreate-active-file': 2,
  autosave: 1,
}

interface QueuedOperation {
  request: ProjectOperationRequest
  createdAt: number
  projectGeneration: number
  resolve: (result: ProjectOperationResult) => void
}

type TargetReadiness = { status: 'ready'; targetPath: string; approvedTargetToken?: string } | ProjectOperationResult

/** Serializes project file work and owns all dialogs that select project paths. */
export class ProjectOperationQueue {
  private readonly queued: QueuedOperation[] = []
  private readonly listeners = new Set<(event: ProjectOperationEvent) => void>()
  private active = false
  private drainScheduled = false

  constructor(private readonly dependencies: ProjectOperationQueueDependencies) {}

  request(request: ProjectOperationRequest): Promise<ProjectOperationResult> {
    const projectGeneration = this.dependencies.persistence.getState().projectGeneration
    const matching = this.findCompatibleRequest(request, projectGeneration)
    if (matching) {
      return new Promise((resolve) => {
        const previousResolve = matching.resolve
        matching.resolve = (result) => {
          previousResolve(result)
          resolve(result)
        }
      })
    }

    this.cancelQueuedAutoSavesWhenNeeded(request.kind)
    this.replaceQueuedOpenWhenNeeded(request, projectGeneration)

    return new Promise((resolve) => {
      this.queued.push({
        request,
        createdAt: this.dependencies.clock.now(),
        projectGeneration,
        resolve,
      })
      this.scheduleDrain()
    })
  }

  subscribe(listener: (event: ProjectOperationEvent) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private findCompatibleRequest(
    request: ProjectOperationRequest,
    projectGeneration: number,
  ): QueuedOperation | undefined {
    return this.queued.find((queued) => {
      if (queued.projectGeneration !== projectGeneration || queued.request.kind !== request.kind) return false
      if (request.kind === 'open-project') return queued.request.sourcePath === request.sourcePath &&
        queued.request.discardConfirmed === request.discardConfirmed
      if (request.kind === 'close-save' || request.kind === 'autosave') return true
      return queued.request.targetPath === request.targetPath
    })
  }

  private cancelQueuedAutoSavesWhenNeeded(kind: ProjectOperationKind) {
    if (kind === 'autosave') return
    this.cancelQueued((queued) => queued.request.kind === 'autosave')
  }

  private replaceQueuedOpenWhenNeeded(request: ProjectOperationRequest, projectGeneration: number) {
    if (request.kind !== 'open-project') return
    this.cancelQueued((queued) =>
      queued.request.kind === 'open-project' &&
      queued.projectGeneration === projectGeneration &&
      queued.request.sourcePath !== request.sourcePath,
    )
  }

  private cancelQueued(predicate: (queued: QueuedOperation) => boolean) {
    for (let index = this.queued.length - 1; index >= 0; index -= 1) {
      const queued = this.queued[index]
      if (!predicate(queued)) continue
      this.queued.splice(index, 1)
      queued.resolve({ status: 'cancelled' })
    }
  }

  private scheduleDrain() {
    if (this.active || this.drainScheduled) return
    this.drainScheduled = true
    this.dependencies.scheduler.schedule(() => {
      this.drainScheduled = false
      void this.drain()
    })
  }

  private async drain() {
    if (this.active) return
    const next = this.takeNext()
    if (!next) return

    this.active = true
    try {
      const result = await this.execute(next)
      next.resolve(result)
      this.listeners.forEach((listener) => listener({ request: next.request, result }))
    } finally {
      this.active = false
      this.scheduleDrain()
    }
  }

  private takeNext(): QueuedOperation | undefined {
    let selectedIndex = -1
    for (let index = 0; index < this.queued.length; index += 1) {
      const candidate = this.queued[index]
      if (selectedIndex === -1 || this.compare(candidate, this.queued[selectedIndex]) < 0) {
        selectedIndex = index
      }
    }
    return selectedIndex === -1 ? undefined : this.queued.splice(selectedIndex, 1)[0]
  }

  private compare(left: QueuedOperation, right: QueuedOperation) {
    const priorityDifference = PRIORITY[right.request.kind] - PRIORITY[left.request.kind]
    return priorityDifference || left.createdAt - right.createdAt
  }

  private async execute(operation: QueuedOperation): Promise<ProjectOperationResult> {
    if (operation.projectGeneration !== this.dependencies.persistence.getState().projectGeneration) {
      return { status: 'stale-project' }
    }
    if (operation.request.kind === 'open-project') return this.importProject(operation)
    return this.exportProject(operation)
  }

  private async importProject(operation: QueuedOperation): Promise<ProjectOperationResult> {
    let started = false
    try {
      const sourcePath = operation.request.sourcePath ?? await this.dependencies.dialogs.chooseOpenPath()
      if (!sourcePath) return { status: 'cancelled' }

      const state = this.dependencies.persistence.getState()
      if (operation.projectGeneration !== state.projectGeneration) return { status: 'stale-project' }
      if (state.isLoading) return { status: 'cancelled' }
      this.dependencies.persistence.setLoading?.(true, 'Membuka & memulihkan proyek...')
      started = true
      if (sourcePath === state.activePath) {
        if (!state.dirty) return { status: 'superseded' }
        if (state.dirty && !operation.request.discardConfirmed) {
          const revision = state.revision
          if (!await this.dependencies.dialogs.confirmReload?.()) return { status: 'cancelled' }
          const latest = this.dependencies.persistence.getState()
          if (latest.projectGeneration !== operation.projectGeneration || latest.revision !== revision) {
            return { status: 'stale-project' }
          }
        }
      }

      const result = await this.dependencies.bridge.importProject(sourcePath)
      if (operation.projectGeneration !== this.dependencies.persistence.getState().projectGeneration) {
        return { status: 'stale-project' }
      }
      await this.dependencies.persistence.replaceImportedProject(result, sourcePath)
      return { status: 'imported' }
    } catch (error) {
      return { status: 'failed', error: toErrorMessage(error) }
    } finally {
      if (started) this.dependencies.persistence.setLoading?.(false)
    }
  }

  private async exportProject(operation: QueuedOperation): Promise<ProjectOperationResult> {
    try {
      const state = this.dependencies.persistence.getState()
      const targetPath = await this.resolveTargetPath(operation.request, state)
      if (!targetPath) return { status: 'cancelled' }
      if (operation.projectGeneration !== this.dependencies.persistence.getState().projectGeneration) {
        return { status: 'stale-project' }
      }

      const readiness = await this.prepareTarget(operation.request.kind, targetPath, state.activePath)
      if (readiness.status !== 'ready') return readiness

      const latestState = this.dependencies.persistence.getState()
      if (operation.projectGeneration !== latestState.projectGeneration) return { status: 'stale-project' }
      if (latestState.exportedRevision !== null && latestState.revision <= latestState.exportedRevision) {
        return { status: 'superseded' }
      }

      const snapshot = this.dependencies.persistence.createExportSnapshot()
      const result = await this.dependencies.bridge.exportProject(readiness.targetPath, readiness.approvedTargetToken)
      if (snapshot.projectGeneration !== this.dependencies.persistence.getState().projectGeneration) {
        return { status: 'stale-project' }
      }
      this.dependencies.persistence.reconcileExportResult(snapshot, result)
      if (result.status === 'published-unverified') {
        return { status: 'failed', error: 'File proyek ditulis tetapi penyimpanannya tidak dapat diverifikasi.' }
      }
      return { status: 'exported' }
    } catch (error) {
      return { status: 'failed', error: toErrorMessage(error) }
    }
  }

  private async resolveTargetPath(
    request: ProjectOperationRequest,
    state: ReturnType<ProjectOperationQueueDependencies['persistence']['getState']>,
  ): Promise<string | null> {
    if (request.targetPath) return request.targetPath
    if (request.kind === 'save-as') return this.dependencies.dialogs.chooseSavePath()
    if ((request.kind === 'manual-save' || request.kind === 'close-save') && !state.activePath) {
      return this.dependencies.dialogs.chooseSavePath()
    }
    return state.activePath
  }

  private async prepareTarget(
    kind: ProjectOperationKind,
    targetPath: string,
    activePath: string | null,
  ): Promise<TargetReadiness> {
    const state = this.dependencies.persistence.getState()
    const usesActivePath = activePath === targetPath
    if (kind === 'autosave' && (!usesActivePath || state.activePathTrust !== 'trusted')) {
      return { status: 'blocked-target' }
    }
    if ((kind === 'manual-save' || kind === 'close-save') && usesActivePath && state.activePathTrust !== 'trusted') {
      return { status: 'blocked-target' }
    }
    if (kind === 'recreate-active-file' && (!usesActivePath || state.activePathTrust !== 'missing')) {
      return { status: 'blocked-target' }
    }

    try {
      const inspection = await this.dependencies.bridge.inspectTarget(targetPath)
      if (state.projectGeneration !== this.dependencies.persistence.getState().projectGeneration) {
        return { status: 'stale-project' }
      }
      if (inspection.status === 'missing') {
        if (usesActivePath && kind !== 'recreate-active-file') {
          this.dependencies.persistence.applyActivePathRevalidation({ trust: 'missing', fingerprint: null })
          return { status: 'blocked-target' }
        }
        return { status: 'ready', targetPath }
      }
      if (inspection.status === 'unsafe') {
        if (usesActivePath) this.dependencies.persistence.applyActivePathRevalidation({ trust: 'untrusted', fingerprint: null })
        return this.blockOrResolveTarget(kind, targetPath, inspection)
      }
      // Legacy backends still answer with this instead of `conflict`.
      if (inspection.status === 'overwrite-unsupported') {
        return this.blockOrResolveTarget(kind, targetPath, inspection)
      }
      if (usesActivePath && matchesActiveFingerprint(state.activeFingerprint, inspection.fingerprint)) {
        // The on-disk file is exactly the one this project last wrote, so the
        // backend approval token can be used without asking the user again.
        this.dependencies.persistence.applyActivePathRevalidation({
          trust: 'trusted',
          fingerprint: inspection.fingerprint,
        })
        return { status: 'ready', targetPath, approvedTargetToken: inspection.approvalToken }
      }
      if (!usesActivePath) {
        return this.blockOrResolveTarget(kind, targetPath, inspection)
      }
      this.dependencies.persistence.applyActivePathRevalidation({ trust: 'untrusted', fingerprint: null })
      if (kind === 'autosave' || !this.dependencies.dialogs.resolveTargetInspection) {
        return { status: 'blocked-target', error: 'active-target-changed' }
      }
      return this.resolveBlockedTarget(targetPath, inspection)
    } catch (error) {
      if (state.projectGeneration !== this.dependencies.persistence.getState().projectGeneration) {
        return { status: 'stale-project' }
      }
      if (usesActivePath) this.dependencies.persistence.applyActivePathRevalidation({ trust: 'untrusted', fingerprint: null })
      return { status: 'blocked-target', error: toErrorMessage(error) }
    }
  }

  /** Autosave never interrupts the user; every other operation may resolve through the dialog. */
  private blockOrResolveTarget(
    kind: ProjectOperationKind,
    targetPath: string,
    inspection: Exclude<Awaited<ReturnType<ProjectOperationQueueDependencies['bridge']['inspectTarget']>>, { status: 'missing' }>,
  ): Promise<TargetReadiness> {
    if (kind === 'autosave') {
      return Promise.resolve({ status: 'blocked-target', error: 'target-requires-approval' })
    }
    return this.resolveBlockedTarget(targetPath, inspection)
  }

  private async resolveBlockedTarget(
    targetPath: string,
    inspection: Exclude<Awaited<ReturnType<ProjectOperationQueueDependencies['bridge']['inspectTarget']>>, { status: 'missing' }>,
  ): Promise<TargetReadiness> {
    const resolution = this.dependencies.dialogs.resolveTargetInspection
      ? await this.dependencies.dialogs.resolveTargetInspection(inspection)
      : inspection.status === 'conflict' && await this.dependencies.dialogs.approveOverwrite?.(inspection)
        ? 'overwrite'
        : 'cancel'

    if (resolution === 'save-as') {
      const saveAsPath = await this.dependencies.dialogs.chooseSavePath()
      if (!saveAsPath) return { status: 'cancelled' }
      return this.prepareTarget('save-as', saveAsPath, null)
    }
    if (resolution === 'overwrite' && inspection.status === 'conflict') {
      return { status: 'ready', targetPath, approvedTargetToken: inspection.approvalToken }
    }
    return { status: 'cancelled' }
  }
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function matchesActiveFingerprint(
  activeFingerprint: ReturnType<ProjectOperationQueueDependencies['persistence']['getState']>['activeFingerprint'],
  inspectedFingerprint: NonNullable<ReturnType<ProjectOperationQueueDependencies['persistence']['getState']>['activeFingerprint']>,
) {
  return activeFingerprint !== null &&
    activeFingerprint.fileSize === inspectedFingerprint.fileSize &&
    activeFingerprint.modifiedAtMs === inspectedFingerprint.modifiedAtMs &&
    activeFingerprint.fileIdentity === inspectedFingerprint.fileIdentity &&
    activeFingerprint.contentHash === inspectedFingerprint.contentHash
}
