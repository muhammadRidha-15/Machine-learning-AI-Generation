import type { ProjectOperationResult } from './projectOperationQueue'

export type CloseGuardState = 'idle' | 'awaiting-decision' | 'awaiting-save-as' | 'saving' | 'completing-close'
export type CloseGuardKind = 'window-close' | 'quit' | 'tray-quit'

export interface CloseGuardRequest {
  requestId: string
  windowLabel: string
  kind: CloseGuardKind
}

export interface CloseGuardEventAdapter {
  listenForClose(listener: (event: { preventDefault(): void; windowLabel: string }) => void): () => void
  listenForBackendClose(listener: (request: CloseGuardRequest) => void): () => void
}

export interface CloseGuardBackend {
  begin(windowLabel: string): Promise<CloseGuardRequest>
  complete(requestId: string, windowLabel: string): Promise<void>
  cancel(requestId: string, windowLabel: string): Promise<void>
}

interface CloseGuardDependencies {
  adapter: CloseGuardEventAdapter
  backend: CloseGuardBackend
  queue: { request(request: { kind: 'close-save' }): Promise<ProjectOperationResult> }
  dialogs: {
    openDirtyDialog(intent: 'close-project'): void
    closeDirtyDialog(): void
    setCloseError(error: string): void
  }
  isDirty(): boolean
  isAutoSaveEnabled(): boolean
  hasActivePath(): boolean
}

/** Owns one close decision at a time and delegates final destruction to Rust. */
export class ProjectCloseGuardController {
  private activeRequest: CloseGuardRequest | null = null
  private detachListeners: (() => void) | null = null
  private beginRequest: Promise<void> | null = null
  private currentState: CloseGuardState = 'idle'

  constructor(private readonly dependencies: CloseGuardDependencies) {}

  get state() {
    return this.currentState
  }

  attach() {
    if (this.detachListeners) return
    const detachWindowClose = this.dependencies.adapter.listenForClose((event) => {
      event.preventDefault()
      void this.beginWindowClose(event.windowLabel)
    })
    const detachBackendClose = this.dependencies.adapter.listenForBackendClose((request) => {
      void this.handleBackendRequest(request)
    })
    this.detachListeners = () => {
      detachWindowClose()
      detachBackendClose()
      this.detachListeners = null
    }
  }

  dispose() {
    this.detachListeners?.()
  }

  async save() {
    await this.beginRequest
    if (!this.activeRequest || this.currentState !== 'awaiting-decision') return false
    this.currentState = this.requiresSaveAs() ? 'awaiting-save-as' : 'saving'
    const result = await this.dependencies.queue.request({ kind: 'close-save' })
    if (!isSaved(result)) {
      this.currentState = 'awaiting-decision'
      if (result.status === 'failed') this.dependencies.dialogs.setCloseError(formatCloseError(result.error))
      return false
    }
    await this.complete()
    return true
  }

  async discard() {
    await this.beginRequest
    if (!this.activeRequest || this.currentState !== 'awaiting-decision') return false
    await this.complete()
    return true
  }

  async cancel() {
    await this.beginRequest
    if (!this.activeRequest) return
    const request = this.activeRequest
    this.reset()
    await this.dependencies.backend.cancel(request.requestId, request.windowLabel)
  }

  private async beginWindowClose(windowLabel: string) {
    if (this.currentState !== 'idle' || this.beginRequest) return
    this.beginRequest = this.dependencies.backend.begin(windowLabel)
      .then((request) => this.handleBackendRequest(request))
      .catch(() => this.reset())
      .finally(() => { this.beginRequest = null })
    await this.beginRequest
  }

  private async handleBackendRequest(request: CloseGuardRequest) {
    if (this.currentState !== 'idle' || this.activeRequest) return
    this.activeRequest = request
    if (!this.dependencies.isDirty()) {
      await this.complete()
      return
    }
    if (this.dependencies.isAutoSaveEnabled()) {
      this.currentState = this.requiresSaveAs() ? 'awaiting-save-as' : 'saving'
      const result = await this.dependencies.queue.request({ kind: 'close-save' })
      if (isSaved(result)) await this.complete()
      else {
        this.currentState = 'awaiting-decision'
        if (result.status === 'failed') this.dependencies.dialogs.setCloseError(formatCloseError(result.error))
      }
      if (!isSaved(result)) this.dependencies.dialogs.openDirtyDialog('close-project')
      return
    }
    this.currentState = 'awaiting-decision'
    this.dependencies.dialogs.openDirtyDialog('close-project')
  }

  private async complete() {
    const request = this.activeRequest
    if (!request) return
    this.currentState = 'completing-close'
    try {
      await this.dependencies.backend.complete(request.requestId, request.windowLabel)
      this.reset()
    } catch {
      this.currentState = 'awaiting-decision'
      this.dependencies.dialogs.setCloseError('Aplikasi tidak dapat menutup jendela dengan aman. Coba lagi atau tutup setelah menyelesaikan masalah ini.')
      this.dependencies.dialogs.openDirtyDialog('close-project')
    }
  }

  private reset() {
    this.activeRequest = null
    this.currentState = 'idle'
    this.dependencies.dialogs.closeDirtyDialog()
  }

  private requiresSaveAs() {
    return !this.dependencies.hasActivePath()
  }
}

function isSaved(result: ProjectOperationResult) {
  return result.status === 'exported' || result.status === 'superseded'
}

function formatCloseError(error?: string) {
  return error
    ? `Perubahan belum dapat disimpan: ${error}`
    : 'Perubahan belum dapat disimpan. Periksa lokasi proyek lalu coba lagi.'
}
