import type {
  ActivePathRevalidation,
  ExportReconciliation,
  ExportSnapshot,
  FileFingerprint,
  ProjectImportResult,
  ProjectTargetInspection,
} from '../../stores/pipeline/projectPersistence.types'

export type ProjectOperationKind =
  | 'manual-save'
  | 'save-as'
  | 'recreate-active-file'
  | 'autosave'
  | 'open-project'
  | 'close-save'

export type ProjectOperationStatus =
  | 'exported'
  | 'imported'
  | 'cancelled'
  | 'superseded'
  | 'stale-project'
  | 'blocked-target'
  | 'failed'

export interface ProjectOperationResult {
  status: ProjectOperationStatus
  error?: string
  targetPath?: string
}

export interface ProjectOperationEvent {
  request: ProjectOperationRequest
  result: ProjectOperationResult
}

export interface ProjectOperationRequest {
  kind: ProjectOperationKind
  targetPath?: string
  sourcePath?: string
  discardConfirmed?: boolean
  forceReload?: boolean
}

export interface ProjectOperationClock {
  now(): number
}

export interface ProjectOperationScheduler {
  schedule(callback: () => void): void
}

export interface ProjectOperationDialogs {
  chooseSavePath(): Promise<string | null>
  chooseOpenPath(): Promise<string | null>
  confirmReload?(): Promise<boolean>
  approveOverwrite?(inspection: Extract<ProjectTargetInspection, { status: 'conflict' }>): Promise<boolean>
  resolveTargetInspection?(inspection: Exclude<ProjectTargetInspection, { status: 'missing' }>): Promise<'overwrite' | 'save-as' | 'reload' | 'cancel'>
}

export interface ProjectFileBridge {
  inspectTarget(destinationPath: string): Promise<ProjectTargetInspection>
  exportProject(destinationPath: string, approvedTargetToken?: string): Promise<ExportReconciliation>
  importProject(sourcePath: string): Promise<ProjectImportResult>
}

export interface ProjectPersistenceState {
  projectGeneration: number
  revision: number
  exportedRevision: number | null
  dirty: boolean
  activePath: string | null
  activeFingerprint: FileFingerprint | null
  activePathTrust: 'none' | 'trusted' | 'untrusted' | 'missing'
}

export interface ProjectPersistencePort {
  setLoading?(isLoading: boolean, message?: string | null): void
  getState(): ProjectPersistenceState
  createExportSnapshot(): ExportSnapshot
  reconcileExportResult(snapshot: ExportSnapshot, result: ExportReconciliation): boolean
  applyActivePathRevalidation(result: ActivePathRevalidation): void
  replaceImportedProject(result: ProjectImportResult, sourcePath: string): void | Promise<void>
}

export interface ProjectOperationQueueDependencies {
  bridge: ProjectFileBridge
  dialogs: ProjectOperationDialogs
  persistence: ProjectPersistencePort
  clock: ProjectOperationClock
  scheduler: ProjectOperationScheduler
}
