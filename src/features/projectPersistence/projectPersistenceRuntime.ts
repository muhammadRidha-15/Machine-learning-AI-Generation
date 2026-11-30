import { ask, open, save } from '@tauri-apps/plugin-dialog'
import type { StoreApi } from 'zustand'
import { tauriInvoke } from '../../shared/utils/tauri'
import { usePipelineStore } from '../../stores/pipeline'
import type { PipelineStore } from '../../stores/pipeline'
import type {
  ActivePathRevalidation,
  ProjectImportResult,
  ProjectTargetInspection,
} from '../../stores/pipeline/projectPersistence.types'
import { AutoSaveController, type AutoSavePreference, type AutoSaveScheduler } from './autoSaveController'
import { createAutoSavePreference } from './autoSavePreference'
import { ensureProjectExtension } from './projectPath'
import { ProjectOperationQueue, type ProjectOperationClock, type ProjectOperationScheduler } from './projectOperationQueue'
import type {
  ProjectFileBridge,
  ProjectOperationDialogs,
  ProjectOperationRequest,
  ProjectOperationResult,
} from './projectOperationQueue.types'

type PersistenceStore = Pick<StoreApi<PipelineStore>, 'getState' | 'subscribe'>

export interface ProjectPersistenceRuntimeDependencies {
  store?: PersistenceStore
  bridge?: ProjectFileBridge
  dialogs?: Partial<ProjectOperationDialogs>
  preference?: AutoSavePreference
  clock?: ProjectOperationClock
  queueScheduler?: ProjectOperationScheduler
  autoSaveScheduler?: AutoSaveScheduler
}

/** Integrates project persistence with the application store and desktop dialogs. */
export class ProjectPersistenceRuntime {
  readonly queue: ProjectOperationQueue
  readonly autoSave: AutoSaveController
  private readonly getStoreState: () => PipelineStore
  private readonly unsubscribeStore: () => void

  constructor(dependencies: ProjectPersistenceRuntimeDependencies = {}) {
    const store = dependencies.store ?? usePipelineStore
    const bridge = dependencies.bridge ?? createProjectFileBridge()
    let autoSave: AutoSaveController
    const persistence = {
      setLoading: (isLoading: boolean, message?: string | null) => store.getState().setLoading(isLoading, message),
      getState: () => selectPersistenceState(store.getState()),
      createExportSnapshot: () => store.getState().createExportSnapshot(),
      reconcileExportResult: store.getState().reconcileExportResult,
      applyActivePathRevalidation: store.getState().applyActivePathRevalidation,
      replaceImportedProject: async (result: ProjectImportResult, sourcePath: string) => {
        const revalidation = await revalidateImportedPath(bridge, sourcePath)
        if (!await store.getState().loadSession(result.sessionId, true)) {
          throw new Error(store.getState().error ?? 'Sesi proyek tidak dapat dipulihkan.')
        }
        const state = store.getState()
        state.replaceActiveProject({
          payload: state.persistedPayload,
          schemaVersion: String(result.validation.activeSchemaVersion),
          revision: state.revision,
          exportedRevision: result.validation.requiresResave ? null : state.revision,
          requiresResave: result.validation.requiresResave,
          activePath: sourcePath,
          activeFingerprint: revalidation.fingerprint,
          activePathTrust: revalidation.trust,
        })
        autoSave.notifyProjectReplaced()
      },
    }
    this.queue = new ProjectOperationQueue({
      bridge,
      dialogs: createProjectOperationDialogs(dependencies.dialogs),
      persistence,
      clock: dependencies.clock ?? systemClock,
      scheduler: dependencies.queueScheduler ?? microtaskScheduler,
    })
    this.autoSave = autoSave = new AutoSaveController({
      queue: this.queue,
      preference: dependencies.preference ?? createAutoSavePreference(),
      getProjectState: () => selectAutoSaveState(store.getState()),
      clock: dependencies.clock ?? systemClock,
      scheduler: dependencies.autoSaveScheduler ?? browserTimerScheduler,
    })
    this.getStoreState = store.getState

    let previous = selectPersistenceState(store.getState())
    this.unsubscribeStore = store.subscribe((state) => {
      const next = selectPersistenceState(state)
      if (next.projectGeneration !== previous.projectGeneration) {
        this.autoSave.notifyProjectReplaced()
      } else if (next.revision !== previous.revision) {
        this.autoSave.recordMutation()
      }
      previous = next
    })
  }

  get dirty() {
    return this.getStoreState().dirty
  }

  request(request: ProjectOperationRequest): Promise<ProjectOperationResult> {
    return this.queue.request(request)
  }

  dispose() {
    this.unsubscribeStore()
    this.autoSave.dispose()
  }
}

const systemClock: ProjectOperationClock = { now: () => Date.now() }

const microtaskScheduler: ProjectOperationScheduler = {
  schedule: (callback) => queueMicrotask(callback),
}

const browserTimerScheduler: AutoSaveScheduler = {
  setTimeout: (callback, delayMs) => window.setTimeout(callback, delayMs),
  clearTimeout: (id) => window.clearTimeout(id),
}

function createProjectFileBridge(): ProjectFileBridge {
  return {
    inspectTarget: (destinationPath) => tauriInvoke('cmd_inspect_project_target', { destinationPath }),
    exportProject: (destinationPath, approvedTargetToken) => tauriInvoke('cmd_export_project', {
      destinationPath,
      approvedTargetToken,
    }),
    importProject: (sourcePath) => tauriInvoke('cmd_import_project', { sourcePath }),
  }
}

function createProjectOperationDialogs(overrides: Partial<ProjectOperationDialogs> = {}): ProjectOperationDialogs {
  return {
    chooseSavePath: async () => {
      const path = await save({
        defaultPath: 'project.mlflow',
        filters: [{ name: 'MLFlow Project', extensions: ['mlflow'] }],
      })
      return path ? ensureProjectExtension(path) : null
    },
    chooseOpenPath: () => open({
      multiple: false,
      filters: [{ name: 'MLFlow Project', extensions: ['mlflow'] }],
    }),
    confirmReload: () => ask('Muat ulang proyek dan buang perubahan yang belum disimpan?', { kind: 'warning', title: 'Muat ulang proyek' }),
    approveOverwrite: (inspection) => ask(
      `Ganti file proyek yang sudah ada?\n${inspection.displayPath}`,
      { kind: 'warning', title: 'Ganti proyek' },
    ),
    ...overrides,
  }
}

function selectPersistenceState(state: PipelineStore) {
  return {
    projectGeneration: state.projectGeneration,
    isLoading: state.isLoading,
    revision: state.revision,
    exportedRevision: state.exportedRevision,
    dirty: state.dirty,
    activePath: state.activePath,
    activeFingerprint: state.activeFingerprint,
    activePathTrust: state.activePathTrust,
  }
}

function selectAutoSaveState(state: PipelineStore) {
  const { projectGeneration, revision, dirty, activePath, activePathTrust } = state
  return { projectGeneration, revision, dirty, activePath, activePathTrust }
}

async function revalidateImportedPath(
  bridge: ProjectFileBridge,
  sourcePath: string,
): Promise<ActivePathRevalidation> {
  try {
    return inspectionToRevalidation(await bridge.inspectTarget(sourcePath))
  } catch {
    return { trust: 'untrusted', fingerprint: null }
  }
}

function inspectionToRevalidation(inspection: ProjectTargetInspection): ActivePathRevalidation {
  if (inspection.status === 'conflict') {
    return { trust: 'trusted', fingerprint: inspection.fingerprint }
  }
  if (inspection.status === 'missing') return { trust: 'missing', fingerprint: null }
  return { trust: 'untrusted', fingerprint: null }
}
