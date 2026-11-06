import type { ProjectTargetInspection } from '../../stores/pipeline/projectPersistence.types'

export type DirtyProjectIntent = 'open-project' | 'close-project'
export type TargetResolution = 'overwrite' | 'save-as' | 'reload' | 'cancel'

export interface ProjectFileDialogState {
  dirtyIntent: DirtyProjectIntent | null
  closeError: string | null
  targetInspection: Exclude<ProjectTargetInspection, { status: 'missing' }> | null
  openError: string | null
  saveError: string | null
  saveInfo: string | null
}

/** Bridges queue decisions to React dialogs without putting UI state in the persistence store. */
export class ProjectFileDialogController {
  private state: ProjectFileDialogState = {
    dirtyIntent: null,
    closeError: null,
    targetInspection: null,
    openError: null,
    saveError: null,
    saveInfo: null,
  }
  private readonly listeners = new Set<() => void>()
  private targetResolver: ((resolution: TargetResolution) => void) | null = null

  readonly dialogs: { resolveTargetInspection(inspection: Exclude<ProjectTargetInspection, { status: 'missing' }>): Promise<TargetResolution> } = {
    resolveTargetInspection: (inspection) => this.requestTargetResolution(inspection),
  }

  getSnapshot = () => this.state

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  openDirtyDialog(intent: DirtyProjectIntent) {
    this.setState({
      ...this.state,
      dirtyIntent: intent,
      closeError: this.state.dirtyIntent === intent ? this.state.closeError : null,
    })
  }

  closeDirtyDialog() {
    this.setState({ ...this.state, dirtyIntent: null, closeError: null })
  }

  setCloseError(error: string) {
    this.setState({ ...this.state, closeError: error })
  }

  setOpenError(error: string | null) {
    this.setState({ ...this.state, openError: error?.includes('RESOURCE_LIMIT_EXCEEDED')
      ? 'Kapasitas sesi kernel penuh. Harap restart aplikasi atau tutup sesi sebelumnya.'
      : error })
  }

  setSaveError(error: string | null) {
    this.setState({ ...this.state, saveError: error })
  }

  setSaveInfo(info: string | null) {
    this.setState({ ...this.state, saveInfo: info })
  }

  resolveTarget(resolution: TargetResolution) {
    const resolver = this.targetResolver
    this.targetResolver = null
    this.setState({ ...this.state, targetInspection: null })
    resolver?.(resolution)
  }

  private requestTargetResolution(
    inspection: Exclude<ProjectTargetInspection, { status: 'missing' }>,
  ): Promise<TargetResolution> {
    return new Promise((resolve) => {
      this.targetResolver = resolve
      this.setState({ ...this.state, targetInspection: inspection })
    })
  }

  private setState(next: ProjectFileDialogState) {
    this.state = next
    this.listeners.forEach((listener) => listener())
  }
}
