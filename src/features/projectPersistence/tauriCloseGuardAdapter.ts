import { listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { tauriInvoke } from '../../shared/utils/tauri'
import type { CloseGuardBackend, CloseGuardEventAdapter, CloseGuardRequest } from './closeGuardController'

export const tauriCloseGuardAdapter: CloseGuardEventAdapter = {
  listenForClose(listener) {
    let disposed = false
    let unlisten: (() => void) | null = null
    void getCurrentWindow().onCloseRequested((event) => {
      listener({ preventDefault: () => event.preventDefault(), windowLabel: getCurrentWindow().label })
    }).then((registered) => {
      if (disposed) registered()
      else unlisten = registered
    })
    return () => {
      disposed = true
      unlisten?.()
    }
  },
  listenForBackendClose(listener) {
    let disposed = false
    let unlisten: (() => void) | null = null
    void listen<CloseGuardRequest>('project-close-guard-requested', (event) => listener(event.payload)).then((registered) => {
      if (disposed) registered()
      else unlisten = registered
    })
    return () => {
      disposed = true
      unlisten?.()
    }
  },
}

export const tauriCloseGuardBackend: CloseGuardBackend = {
  begin: (windowLabel) => tauriInvoke('cmd_begin_close_guard', { windowLabel }),
  complete: (requestId, windowLabel) => tauriInvoke('complete_close_guard', { requestId, windowLabel }),
  cancel: (requestId, windowLabel) => tauriInvoke('cancel_close_guard', { requestId, windowLabel }),
}
