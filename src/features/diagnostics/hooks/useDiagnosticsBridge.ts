import { useEffect, useState } from 'react'
import { setIpcFailureObserver } from '../../../shared/utils/tauri'
import { startDiagnosticsUiListener } from '../services/diagnosticsUiListener'
import { initGlobalErrorCapture } from '../services/globalErrorCapture'
import { reportFrontendFailure } from '../services/ipcBridge'

export function useDiagnosticsBridge(): boolean {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let disposed = false
    const controller = new AbortController()
    let unlisten: (() => void) | undefined
    const stopCapture = initGlobalErrorCapture()
    setIpcFailureObserver(reportFrontendFailure)
    const timeout = window.setTimeout(() => { if (!disposed) setReady(true) }, 3000)
    void startDiagnosticsUiListener(controller.signal).then((stop) => {
      if (disposed) stop()
      else { unlisten = stop; setReady(true) }
    }).catch(() => { if (!disposed) setReady(true) })
    return () => {
      disposed = true
      window.clearTimeout(timeout)
      controller.abort()
      unlisten?.()
      stopCapture()
      setIpcFailureObserver(undefined)
    }
  }, [])
  return ready
}
