import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BackendBridge, type BackendBridgeAdapter } from '../../shared/utils/tauri'
import type {
  ExportReconciliation,
  PersistedProjectPayload,
  ProjectTargetInspection,
} from './projectPersistence.types'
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

const missingTarget: ProjectTargetInspection = {
  status: 'missing',
  displayPath: 'C:/projects/forecast.mlflow',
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
    ) => {
      invokeSpy(command, args)
      if (command === 'cmd_inspect_project_target') return missingTarget as T
      return new Promise<T>((resolve) => {
        completeExport = (result) => resolve(result as T)
      })
    }
    BackendBridge.setAdapter({
      invoke,
    })

    const exportPromise = exportProject('C:/projects/forecast.mlflow')
    await vi.waitFor(() => {
      expect(invokeSpy).toHaveBeenCalledWith('cmd_export_project', {
        destinationPath: 'C:/projects/forecast.mlflow',
        approvedTargetToken: undefined,
      })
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
      invoke: async <T>(command: string) => (command === 'cmd_inspect_project_target'
        ? missingTarget
        : exportResult) as T,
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
    let exportStarted = false
    BackendBridge.setAdapter({
      invoke: async <T>(command: string) => {
        if (command === 'cmd_inspect_project_target') return missingTarget as T
        return new Promise<T>((resolve) => {
          exportStarted = true
          completeExport = (result) => resolve(result as T)
        })
      },
    })

    const exportPromise = exportProject('C:/projects/forecast.mlflow')
    await vi.waitFor(() => expect(exportStarted).toBe(true))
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
      dirty: false,
    })
  })

  it('issues a fresh inspection before each overwrite and forwards its one-shot token', async () => {
    const approvalTokens = ['first-token', 'second-token']
    const invokeSpy = vi.fn()
    const invoke: BackendBridgeAdapter['invoke'] = async <T>(
      command: string,
      args?: Record<string, unknown>,
    ) => {
      invokeSpy(command, args)
      if (command === 'cmd_inspect_project_target') {
        return {
          status: 'conflict',
          displayPath: 'C:/projects/forecast.mlflow',
          fingerprint,
          approvalToken: approvalTokens.shift(),
        } as T
      }
      return exportResult as T
    }
    BackendBridge.setAdapter({ invoke })

    await exportProject('C:/projects/forecast.mlflow', {
      requestOverwriteApproval: () => true,
    })
    await exportProject('C:/projects/forecast.mlflow', {
      requestOverwriteApproval: () => true,
    })

    expect(invokeSpy).toHaveBeenNthCalledWith(1, 'cmd_inspect_project_target', {
      destinationPath: 'C:/projects/forecast.mlflow',
    })
    expect(invokeSpy).toHaveBeenNthCalledWith(2, 'cmd_export_project', {
      destinationPath: 'C:/projects/forecast.mlflow',
      approvedTargetToken: 'first-token',
    })
    expect(invokeSpy).toHaveBeenNthCalledWith(3, 'cmd_inspect_project_target', {
      destinationPath: 'C:/projects/forecast.mlflow',
    })
    expect(invokeSpy).toHaveBeenNthCalledWith(4, 'cmd_export_project', {
      destinationPath: 'C:/projects/forecast.mlflow',
      approvedTargetToken: 'second-token',
    })
  })

  it('does not export when overwrite approval is rejected', async () => {
    const conflict: ProjectTargetInspection = {
      status: 'conflict',
      displayPath: 'C:/projects/forecast.mlflow',
      fingerprint,
      approvalToken: 'fresh-token',
    }
    const invokeSpy = vi.fn()
    const invoke: BackendBridgeAdapter['invoke'] = async <T>(
      command: string,
      args?: Record<string, unknown>,
    ) => {
      invokeSpy(command, args)
      return conflict as T
    }
    BackendBridge.setAdapter({ invoke })

    await expect(exportProject('C:/projects/forecast.mlflow', {
      requestOverwriteApproval: () => false,
    })).rejects.toMatchObject({
      name: 'ProjectTargetInspectionError',
      inspection: expect.objectContaining({ reason: 'overwrite-cancelled' }),
    })
    expect(invokeSpy).toHaveBeenCalledTimes(1)
  })

  it.each(['stale-approval-token', 'target-changed'])('preserves project state when publish rejects %s', async (reason) => {
    BackendBridge.setAdapter({
      invoke: async <T>(command: string) => {
        if (command === 'cmd_inspect_project_target') {
          return {
            status: 'conflict',
            displayPath: 'C:/projects/forecast.mlflow',
            fingerprint,
            approvalToken: 'fresh-token',
          } as T
        }
        throw new Error(reason)
      },
    })

    await expect(exportProject('C:/projects/forecast.mlflow', {
      requestOverwriteApproval: () => true,
    })).rejects.toThrow(reason)
    expect(usePipelineStore.getState()).toMatchObject({ dirty: false, activePathTrust: 'trusted' })
  })
})
