import { describe, expect, it, vi } from 'vitest'
import { ProjectFileDialogController } from './projectFileDialogController'
import type {
  ExportReconciliation,
  PersistedProjectPayload,
  ProjectImportResult,
  ProjectTargetInspection,
} from '../../stores/pipeline/projectPersistence.types'
import {
  ProjectOperationQueue,
  type ProjectOperationClock,
  type ProjectOperationQueueDependencies,
  type ProjectOperationScheduler,
} from './projectOperationQueue'

class FakeClock implements ProjectOperationClock {
  nowMs = 0

  now() {
    return this.nowMs
  }
}

class FakeScheduler implements ProjectOperationScheduler {
  private callbacks: Array<() => void> = []

  schedule(callback: () => void) {
    this.callbacks.push(callback)
  }

  flush() {
    const callbacks = this.callbacks.splice(0)
    callbacks.forEach((callback) => callback())
  }
}

const fingerprint = {
  fileSize: 1,
  modifiedAtMs: 1,
  fileIdentity: null,
  contentHash: 'a'.repeat(64),
  objectKind: 'regular-file' as const,
}

const payload: PersistedProjectPayload = {
  projectMetadata: { projectId: 'project-1', displayName: 'Queue test' },
  datasets: [],
  pipelines: [],
  scripts: [],
  executionResults: [],
  artifacts: [],
  jupyter: { replayManifest: null, checkpoints: [] },
}

const exportResult: ExportReconciliation = {
  status: 'exported',
  activePath: 'C:/projects/project.mlflow',
  exportedFingerprint: fingerprint,
}

const importResult: ProjectImportResult = {
  sessionId: 'session-2',
  datasetPath: 'C:/dataset.csv',
  replay: { status: 'complete', failedStepId: null, message: null },
  validation: {
    fileSchemaVersion: 1,
    activeSchemaVersion: 1,
    compatibility: 'current',
    migrationPath: [],
    requiresResave: false,
  },
}

function createDependencies(overrides: Partial<ProjectOperationQueueDependencies> = {}) {
  const clock = new FakeClock()
  const scheduler = new FakeScheduler()
  const state: {
    projectGeneration: number
    isLoading: boolean
    revision: number
    exportedRevision: number | null
    dirty: boolean
    activePath: string | null
    activeFingerprint: typeof fingerprint | null
    activePathTrust: 'none' | 'trusted' | 'untrusted' | 'missing'
  } = {
    projectGeneration: 1,
    isLoading: false,
    revision: 3,
    exportedRevision: 1,
    dirty: true,
    activePath: 'C:/projects/project.mlflow',
    activeFingerprint: fingerprint,
    activePathTrust: 'trusted' as const,
  }
  const inspection: ProjectTargetInspection = {
    status: 'conflict',
    displayPath: state.activePath!,
    fingerprint,
    approvalToken: 'approved-token',
  }
  const bridge = {
    inspectTarget: vi.fn(async (_path: string): Promise<ProjectTargetInspection> => inspection),
    exportProject: vi.fn(async () => exportResult),
    importProject: vi.fn(async () => importResult),
  }
  const persistence = {
    setLoading: vi.fn(),
    getState: () => state,
    createExportSnapshot: () => ({
      projectGeneration: state.projectGeneration,
      revision: state.revision,
      schemaVersion: '1',
      payload,
      artifactLease: null,
    }),
    reconcileExportResult: vi.fn(() => true),
    applyActivePathRevalidation: vi.fn(),
    replaceImportedProject: vi.fn(),
  }

  return {
    dependencies: {
      bridge,
      dialogs: {
        chooseSavePath: vi.fn(async () => 'C:/projects/project.mlflow'),
        chooseOpenPath: vi.fn(async () => 'C:/projects/import.mlflow'),
        approveOverwrite: vi.fn(async () => true),
      },
      persistence,
      clock,
      scheduler,
      ...overrides,
    },
    bridge,
    persistence,
    scheduler,
    state,
  }
}

describe('ProjectOperationQueue', () => {

  it('shows loading before import and clears it after completion', async () => {
    const { dependencies, bridge, persistence, scheduler } = createDependencies()
    let finishImport!: (result: ProjectImportResult) => void
    bridge.importProject.mockImplementationOnce(() => new Promise((resolve) => { finishImport = resolve }))
    const result = new ProjectOperationQueue(dependencies).request({ kind: 'open-project' })
    scheduler.flush()
    await vi.waitFor(() => expect(bridge.importProject).toHaveBeenCalledOnce())
    expect(persistence.setLoading).toHaveBeenCalledWith(true, 'Membuka & memulihkan proyek...')
    expect(persistence.setLoading).not.toHaveBeenCalledWith(false)
    finishImport(importResult)
    await expect(result).resolves.toEqual({ status: 'imported' })
    expect(persistence.setLoading).toHaveBeenLastCalledWith(false)
  })

  it('clears loading after a failed import or cancelled picker', async () => {
    const { dependencies, bridge, persistence, scheduler } = createDependencies()
    bridge.importProject.mockRejectedValueOnce(new Error('invalid project'))
    const queue = new ProjectOperationQueue(dependencies)
    const failed = queue.request({ kind: 'open-project', sourcePath: 'bad.mlflow' })
    scheduler.flush()
    await expect(failed).resolves.toEqual({ status: 'failed', error: 'invalid project' })
    expect(persistence.setLoading).toHaveBeenLastCalledWith(false)
    vi.spyOn(dependencies.dialogs, 'chooseOpenPath').mockResolvedValueOnce(null)
    const cancelled = queue.request({ kind: 'open-project' })
    scheduler.flush()
    await expect(cancelled).resolves.toEqual({ status: 'cancelled' })
    expect(persistence.setLoading).toHaveBeenLastCalledWith(false)
  })

  it('does not reimport the clean active project', async () => {
    const { dependencies, bridge, scheduler, state } = createDependencies()
    state.dirty = false
    const queue = new ProjectOperationQueue(dependencies)
    const result = queue.request({ kind: 'open-project', sourcePath: state.activePath! })
    scheduler.flush()
    await expect(result).resolves.toMatchObject({ status: 'superseded' })
    expect(bridge.importProject).not.toHaveBeenCalled()
  })

  it('requires confirmation before reloading a dirty active project', async () => {
    const { dependencies, bridge, scheduler, state } = createDependencies()
    const confirmReload = vi.fn(async () => false)
    const queue = new ProjectOperationQueue({ ...dependencies, dialogs: { ...dependencies.dialogs, confirmReload } })
    const rejected = queue.request({ kind: 'open-project', sourcePath: state.activePath! })
    scheduler.flush()
    await expect(rejected).resolves.toEqual({ status: 'cancelled' })
    expect(bridge.importProject).not.toHaveBeenCalled()
    confirmReload.mockResolvedValueOnce(true)
    const accepted = queue.request({ kind: 'open-project', sourcePath: state.activePath! })
    scheduler.flush()
    await expect(accepted).resolves.toEqual({ status: 'imported' })
    expect(bridge.importProject).toHaveBeenCalledOnce()
  })

  it('uses priority then FIFO, while coalescing compatible manual saves', async () => {
    const { dependencies, bridge, scheduler } = createDependencies()
    const queue = new ProjectOperationQueue(dependencies)

    const firstSave = queue.request({ kind: 'manual-save' })
    const duplicateSave = queue.request({ kind: 'manual-save' })
    const open = queue.request({ kind: 'open-project', sourcePath: 'C:/projects/import.mlflow' })
    scheduler.flush()
    await vi.waitFor(() => expect(bridge.importProject).toHaveBeenCalledOnce())

    await expect(open).resolves.toEqual({ status: 'imported' })
    scheduler.flush()
    await expect(firstSave).resolves.toEqual({ status: 'exported' })
    await expect(duplicateSave).resolves.toEqual({ status: 'exported' })
    expect(bridge.exportProject).toHaveBeenCalledTimes(1)
  })

  it('uses the latest snapshot revision and skips a stale project generation', async () => {
    const { dependencies, bridge, persistence, scheduler, state } = createDependencies()
    const queue = new ProjectOperationQueue(dependencies)
    const request = queue.request({ kind: 'manual-save' })
    state.revision = 4
    scheduler.flush()

    await expect(request).resolves.toEqual({ status: 'exported' })
    expect(persistence.reconcileExportResult).toHaveBeenCalledWith(
      expect.objectContaining({ revision: 4 }),
      exportResult,
    )

    const staleRequest = queue.request({ kind: 'manual-save' })
    state.projectGeneration = 2
    scheduler.flush()
    await expect(staleRequest).resolves.toEqual({ status: 'stale-project' })
    expect(bridge.exportProject).toHaveBeenCalledTimes(1)
  })

  it('cancels queued autosave when a manual save arrives and blocks untrusted active paths', async () => {
    const { dependencies, bridge, scheduler, state } = createDependencies()
    const queue = new ProjectOperationQueue(dependencies)
    const autosave = queue.request({ kind: 'autosave' })
    const manualSave = queue.request({ kind: 'manual-save' })
    scheduler.flush()

    await expect(autosave).resolves.toEqual({ status: 'cancelled' })
    await expect(manualSave).resolves.toEqual({ status: 'exported' })

    state.activePathTrust = 'untrusted'
    const blocked = queue.request({ kind: 'autosave' })
    scheduler.flush()
    await expect(blocked).resolves.toEqual({ status: 'blocked-target' })
    expect(bridge.exportProject).toHaveBeenCalledTimes(1)
  })

  it('revalidates before autosave, rejects every non-trusted active path, and supersedes saved revisions', async () => {
    const { dependencies, bridge, persistence, scheduler, state } = createDependencies()
    const queue = new ProjectOperationQueue(dependencies)

    for (const trust of ['none', 'untrusted', 'missing'] as const) {
      state.activePathTrust = trust
      const result = queue.request({ kind: 'autosave' })
      scheduler.flush()
      await expect(result).resolves.toEqual({ status: 'blocked-target' })
    }
    expect(bridge.inspectTarget).not.toHaveBeenCalled()

    state.activePathTrust = 'trusted'
    state.exportedRevision = state.revision
    const superseded = queue.request({ kind: 'autosave' })
    scheduler.flush()
    await expect(superseded).resolves.toEqual({ status: 'superseded' })
    expect(bridge.inspectTarget).toHaveBeenCalledWith(state.activePath)
    expect(persistence.reconcileExportResult).not.toHaveBeenCalled()
  })

  it('reuses the matching target approval token without prompting on manual save', async () => {
    const { dependencies, bridge, scheduler } = createDependencies()
    const queue = new ProjectOperationQueue(dependencies)

    const request = queue.request({ kind: 'manual-save' })
    scheduler.flush()

    await expect(request).resolves.toEqual({ status: 'exported' })
    expect(bridge.exportProject).toHaveBeenCalledWith(
      'C:/projects/project.mlflow',
      'approved-token',
    )
    expect(dependencies.dialogs.approveOverwrite).not.toHaveBeenCalled()
  })

  it.each(['overwrite', 'save-as', 'cancel'] as const)('resolves first-save filename conflicts through %s', async (choice) => {
    const { dependencies, bridge, scheduler, state } = createDependencies()
    const originalPath = state.activePath!
    const alternatePath = 'C:/projects/another.mlflow'
    state.activePath = null
    state.exportedRevision = null
    const dialog = new ProjectFileDialogController()
    dependencies.dialogs.resolveTargetInspection = dialog.dialogs.resolveTargetInspection
    vi.mocked(dependencies.dialogs.chooseSavePath)
      .mockResolvedValueOnce(originalPath).mockResolvedValueOnce(alternatePath)
    bridge.inspectTarget.mockImplementation(async (path) => {
      if (path === alternatePath) return { status: 'missing', displayPath: alternatePath }
      return { status: 'conflict', displayPath: originalPath, fingerprint, approvalToken: 'approved-token' }
    })

    const pending = new ProjectOperationQueue(dependencies).request({ kind: 'manual-save' })
    scheduler.flush()
    await vi.waitFor(() => expect(dialog.getSnapshot().targetInspection?.displayPath).toBe(originalPath))
    expect(bridge.exportProject).not.toHaveBeenCalled()
    dialog.resolveTarget(choice)

    if (choice === 'cancel') {
      await expect(pending).resolves.toEqual({ status: 'cancelled' })
      expect(bridge.exportProject).not.toHaveBeenCalled()
      return
    }
    await expect(pending).resolves.toEqual({ status: 'exported' })
    expect(bridge.exportProject).toHaveBeenCalledExactlyOnceWith(
      choice === 'overwrite' ? originalPath : alternatePath,
      choice === 'overwrite' ? 'approved-token' : undefined,
    )
  })

  it('settles a failed Save picker and allows a retry', async () => {
    const { dependencies, bridge, scheduler, state } = createDependencies()
    state.activePath = null
    state.exportedRevision = null
    const queue = new ProjectOperationQueue(dependencies)
    vi.mocked(dependencies.dialogs.chooseSavePath).mockRejectedValueOnce(new Error('picker failed'))
    const failed = queue.request({ kind: 'manual-save' })
    scheduler.flush()
    await expect(failed).resolves.toEqual({ status: 'failed', error: 'picker failed' })
    expect(bridge.exportProject).not.toHaveBeenCalled()

    const retry = queue.request({ kind: 'manual-save' })
    scheduler.flush()
    await expect(retry).resolves.toEqual({ status: 'exported' })
  })

  it('ignores an export that finishes after the workspace is replaced', async () => {
    const { dependencies, bridge, persistence, scheduler, state } = createDependencies()
    let finishExport!: (result: ExportReconciliation) => void
    bridge.exportProject.mockImplementationOnce(() => new Promise((resolve) => { finishExport = resolve }))
    const saving = new ProjectOperationQueue(dependencies).request({ kind: 'manual-save' })
    scheduler.flush()
    await vi.waitFor(() => expect(bridge.exportProject).toHaveBeenCalledOnce())
    state.projectGeneration += 1
    finishExport(exportResult)
    await expect(saving).resolves.toEqual({ status: 'stale-project' })
    expect(persistence.reconcileExportResult).not.toHaveBeenCalled()
  })

  it('does not report an unverified publish as a successful save', async () => {
    const { dependencies, bridge, persistence, scheduler } = createDependencies()
    const unverified = { ...exportResult, status: 'published-unverified' as const }
    bridge.exportProject.mockResolvedValueOnce(unverified)
    const saving = new ProjectOperationQueue(dependencies).request({ kind: 'manual-save' })
    scheduler.flush()
    await expect(saving).resolves.toMatchObject({ status: 'failed' })
    expect(persistence.reconcileExportResult).toHaveBeenCalledWith(expect.anything(), unverified)
  })

  it('reuses the matching target approval token without prompting on autosave', async () => {
    const { dependencies, bridge, scheduler } = createDependencies()
    const queue = new ProjectOperationQueue(dependencies)

    const request = queue.request({ kind: 'autosave' })
    scheduler.flush()

    await expect(request).resolves.toEqual({ status: 'exported' })
    expect(bridge.exportProject).toHaveBeenCalledWith(
      'C:/projects/project.mlflow',
      'approved-token',
    )
    expect(dependencies.dialogs.approveOverwrite).not.toHaveBeenCalled()
  })

  it('never prompts during autosave when the target fingerprint changed externally', async () => {
    const { dependencies, persistence, scheduler, state } = createDependencies()
    const resolveTargetInspection = vi.fn(async () => 'overwrite' as const)
    dependencies.dialogs.resolveTargetInspection = resolveTargetInspection
    const queue = new ProjectOperationQueue(dependencies)
    state.activeFingerprint = { ...fingerprint, contentHash: 'b'.repeat(64) }

    const request = queue.request({ kind: 'autosave' })
    scheduler.flush()

    await expect(request).resolves.toEqual({
      status: 'blocked-target',
      error: 'active-target-changed',
    })
    expect(resolveTargetInspection).not.toHaveBeenCalled()
    expect(persistence.applyActivePathRevalidation).toHaveBeenCalledWith({
      trust: 'untrusted',
      fingerprint: null,
    })
  })

  it('blocks a manual save when the target no longer matches the stored fingerprint', async () => {
    const { dependencies, persistence, scheduler, state } = createDependencies()
    const queue = new ProjectOperationQueue(dependencies)
    state.activeFingerprint = { ...fingerprint, contentHash: 'b'.repeat(64) }

    const request = queue.request({ kind: 'manual-save' })
    scheduler.flush()

    await expect(request).resolves.toEqual({
      status: 'blocked-target',
      error: 'active-target-changed',
    })
    expect(persistence.applyActivePathRevalidation).toHaveBeenCalledWith({
      trust: 'untrusted',
      fingerprint: null,
    })
  })
})


describe('ProjectFileDialogController', () => {
  it('shows a user-friendly kernel capacity error', () => {
    const controller = new ProjectFileDialogController()
    controller.setOpenError('Bootstrap gagal: RESOURCE_LIMIT_EXCEEDED')
    expect(controller.getSnapshot().openError).toBe('Kapasitas sesi kernel penuh. Harap restart aplikasi atau tutup sesi sebelumnya.')
  })
})
