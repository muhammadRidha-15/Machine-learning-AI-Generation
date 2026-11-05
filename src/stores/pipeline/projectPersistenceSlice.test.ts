import { beforeEach, describe, expect, it } from 'vitest'
import type { PersistedProjectPayload } from './projectPersistence.types'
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
  datasets: [{ datasetId: 'dataset-1', contentHash: 'b'.repeat(64), archivePath: 'datasets/primary.csv' }],
  pipelines: [],
  scripts: [],
  executionResults: [],
  artifacts: [],
  jupyter: { replayManifest: null, checkpoints: [] },
})

describe('ProjectPersistenceSlice', () => {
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

  it('starts a new project in a clean state', () => {
    usePipelineStore.getState().beginNewProject()

    expect(usePipelineStore.getState()).toMatchObject({
      revision: 0,
      exportedRevision: null,
      requiresResave: false,
      dirty: false,
    })
  })

  it('does not treat an empty unsaved project as dirty', () => {
    usePipelineStore.getState().replaceActiveProject({
      payload: payload(),
      schemaVersion: '1',
      exportedRevision: null,
      revision: 0,
      activePath: null,
      activeFingerprint: null,
      activePathTrust: 'none',
    })

    expect(usePipelineStore.getState().dirty).toBe(false)

    usePipelineStore.getState().setRequiresResave(true)
    expect(usePipelineStore.getState().dirty).toBe(true)
  })

  it('marks a new project dirty after its first persisted mutation', () => {
    usePipelineStore.getState().beginNewProject()
    usePipelineStore.getState().recordPersistedMutation()

    expect(usePipelineStore.getState()).toMatchObject({
      revision: 1,
      exportedRevision: null,
      requiresResave: false,
      dirty: true,
    })
  })

  it('derives dirty from revision, exported revision, and requiresResave', () => {
    const store = usePipelineStore.getState()
    expect(store.dirty).toBe(false)

    store.recordPersistedMutation()
    expect(usePipelineStore.getState()).toMatchObject({
      revision: 1,
      exportedRevision: 0,
      requiresResave: false,
      dirty: true,
    })

    const snapshot = usePipelineStore.getState().createExportSnapshot()
    expect(snapshot).not.toBeNull()
    usePipelineStore.getState().reconcileExportResult(snapshot!, {
      status: 'exported',
      activePath: 'C:/projects/forecast.mlflow',
      exportedFingerprint: fingerprint,
    })
    expect(usePipelineStore.getState().dirty).toBe(false)

    usePipelineStore.getState().setRequiresResave(true)
    expect(usePipelineStore.getState().dirty).toBe(true)
  })

  it('freezes an export snapshot independently from later project mutations', () => {
    const snapshot = usePipelineStore.getState().createExportSnapshot()
    expect(snapshot).not.toBeNull()

    usePipelineStore.getState().setProjectPayload({
      ...payload(),
      projectMetadata: { projectId: 'project-1', displayName: 'Renamed project' },
    })

    expect(snapshot?.payload.projectMetadata.displayName).toBe('Forecast')
    expect(snapshot?.payload).not.toBe(usePipelineStore.getState().persistedPayload)
    expect(Object.isFrozen(snapshot?.payload)).toBe(true)
  })

  it('does not reconcile an export result from an older project generation', () => {
    const snapshot = usePipelineStore.getState().createExportSnapshot()
    expect(snapshot).not.toBeNull()

    usePipelineStore.getState().replaceActiveProject({
      payload: payload(),
      schemaVersion: '1',
      exportedRevision: null,
      revision: 0,
      activePath: null,
      activeFingerprint: null,
      activePathTrust: 'none',
    })

    expect(usePipelineStore.getState().projectGeneration).toBeGreaterThan(snapshot!.projectGeneration)
    expect(usePipelineStore.getState().reconcileExportResult(snapshot!, {
      status: 'exported',
      activePath: 'C:/projects/forecast.mlflow',
      exportedFingerprint: fingerprint,
    })).toBe(false)
    expect(usePipelineStore.getState().activePath).toBeNull()
    expect(usePipelineStore.getState().exportedRevision).toBeNull()
  })

  it('changes active-path trust for external state only through revalidation', () => {
    usePipelineStore.getState().applyActivePathRevalidation({
      trust: 'missing',
      fingerprint: null,
    })

    expect(usePipelineStore.getState()).toMatchObject({
      activePathTrust: 'missing',
      activeFingerprint: null,
    })
    expect(usePipelineStore.getState().revision).toBe(0)
  })

  it('does not mark project dirty for temporary UI state changes', () => {
    usePipelineStore.getState().setSelectedPreviewVar('secondary')
    usePipelineStore.getState().clearError()

    expect(usePipelineStore.getState()).toMatchObject({ revision: 0, dirty: false })
  })
})
