import { reportFrontendFailure } from './ipcBridge'

export function initGlobalErrorCapture(): () => void {
  const capture = () => reportFrontendFailure()
  window.addEventListener('error', capture)
  window.addEventListener('unhandledrejection', capture)
  return () => {
    window.removeEventListener('error', capture)
    window.removeEventListener('unhandledrejection', capture)
  }
}
