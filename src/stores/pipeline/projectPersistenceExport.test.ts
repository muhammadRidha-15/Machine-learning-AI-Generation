import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BackendBridge, type BackendBridgeAdapter } from '../../shared/utils/tauri'
import type { ExportReconciliation, PersistedProjectPayload } from './projectPersistence.types'
import { exportProject } from './projectPersistenceExport'
import { usePipelineStore } from './index'

const fingerprint = {
  fileSize: 42,
  modifiedAtMs: 1_700_000_000_000,
  fileIdentity: 'file-identity',
  contentHash: 'a'.repeat(64),
  objectKind: 'regular-file' as const,
}

const payload = (): PersistedProjectPayload => ({
  projectMetadata: { projectId: 'project-1', displayName: 'Forecast' },
  datasets: [],
  pipelines: [],
  scripts: [],
  executionResults: [],
  artifacts: [],
  jupyter: { replayManifest: null, checkpoints: [] },
})

const exportResult: ExportReconciliation = {
  status: 'exported',
  activePath: 'C:/projects/forecast.mlflow',
  exportedFingerprint: fingerprint,
}

describe('exportProject', () => {
  beforeEach(() => {
    usePipelineStore.getState().replaceActiveProject({
      payload: payload(),
      schemaVersion: '1',
      exportedRevision: 0,
      revision: 0,
      activePath: 'C:/projects/forecast.mlflow',
      activeFingerprint: fingerprint,
      activePathTrust: 'trusted',
    })
  })

  afterEach(() => {
    BackendBridge.resetAdapter()
  })

  it('keeps the project dirty when a persisted mutation occurs after its export snapshot', async () => {
    let completeExport: (result: ExportReconciliation) => void = () => undefined
    const invokeSpy = vi.fn()
    const invoke: BackendBridgeAdapter['invoke'] = async <T>(
      command: string,
      args?: Record<string, unknown>,
    ) => new Promise<T>((resolve) => {
      invokeSpy(command, args)
      completeExport = (result) => resolve(result as T)
    })
    BackendBridge.setAdapter({
      invoke,
    })

    const exportPromise = exportProject('C:/projects/forecast.mlflow')
    expect(invokeSpy).toHaveBeenCalledWith('cmd_export_project', {
      destinationPath: 'C:/projects/forecast.mlflow',
    })
    usePipelineStore.getState().recordPersistedMutation()
    completeExport(exportResult)

    await expect(exportPromise).resolves.toMatchObject({ reconciled: true })
    expect(usePipelineStore.getState()).toMatchObject({
      revision: 1,
      exportedRevision: 0,
      dirty: true,
    })
  })

  it('cleans the project when the latest export snapshot succeeds', async () => {
    BackendBridge.setAdapter({
      invoke: async <T>() => exportResult as T,
    })

    await expect(exportProject('C:/projects/forecast.mlflow')).resolves.toMatchObject({ reconciled: true })
    expect(usePipelineStore.getState()).toMatchObject({
      exportedRevision: 0,
      dirty: false,
      activePathTrust: 'trusted',
    })
  })

  it('does not apply a completed export from an older project generation', async () => {
    let completeExport: (result: ExportReconciliation) => void = () => undefined
    BackendBridge.setAdapter({
      invoke: async <T>() => new Promise<T>((resolve) => {
        completeExport = (result) => resolve(result as T)
      }),
    })

    const exportPromise = exportProject('C:/projects/forecast.mlflow')
    usePipelineStore.getState().replaceActiveProject({
      payload: payload(),
      schemaVersion: '1',
      exportedRevision: null,
      revision: 0,
      activePath: null,
      activeFingerprint: null,
      activePathTrust: 'none',
    })
    completeExport(exportResult)

    await expect(exportPromise).resolves.toMatchObject({ reconciled: false })
    expect(usePipelineStore.getState()).toMatchObject({
      activePath: null,
      exportedRevision: null,
      dirty: true,
    })
  })
})
