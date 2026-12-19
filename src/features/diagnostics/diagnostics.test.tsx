import '@testing-library/jest-dom/vitest'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { BackendBridge, setIpcFailureObserver, tauriInvoke } from '../../shared/utils/tauri'
import { DiagnosticsErrorBoundary } from './components/DiagnosticsErrorBoundary'
import { initGlobalErrorCapture } from './services/globalErrorCapture'

afterEach(() => { cleanup(); BackendBridge.resetAdapter(); setIpcFailureObserver(undefined); vi.restoreAllMocks() })

describe('frontend diagnostics', () => {
  it('captures errors without sending their private contents and resets the boundary', async () => {
    const invoke = vi.fn().mockResolvedValue(undefined)
    BackendBridge.setAdapter({ invoke })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let broken = true
    function Child() { if (broken) throw new Error('private token'); return <p>Berhasil</p> }
    render(<DiagnosticsErrorBoundary><Child /></DiagnosticsErrorBoundary>)
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(JSON.stringify(invoke.mock.calls)).not.toContain('private token')
    expect(invoke).toHaveBeenCalledWith('cmd_log_frontend_event', expect.objectContaining({ event: expect.objectContaining({ operation: 'frontend', cause_category: 'unknown' }) }))
    broken = false
    fireEvent.click(screen.getByText('Muat Ulang Komponen'))
    expect(screen.getByText('Berhasil')).toBeInTheDocument()
  })

  it('captures global failures safely and unregisters handlers', () => {
    const invoke = vi.fn().mockResolvedValue(undefined)
    BackendBridge.setAdapter({ invoke })
    const stop = initGlobalErrorCapture()
    window.dispatchEvent(new ErrorEvent('error', { message: 'secret@email.test', error: new Error('secret') }))
    const rejection = new Event('unhandledrejection')
    Object.defineProperty(rejection, 'reason', { value: { token: 'private' } })
    window.dispatchEvent(rejection)
    expect(invoke).toHaveBeenCalledTimes(2)
    expect(JSON.stringify(invoke.mock.calls)).not.toMatch(/secret|private/)
    stop()
    window.dispatchEvent(rejection)
    expect(invoke).toHaveBeenCalledTimes(2)
  })

  it('propagates UUID context and preserves the original failure without logging recursion', async () => {
    const failure = new Error('private')
    const invoke = vi.fn().mockRejectedValue(failure)
    BackendBridge.setAdapter({ invoke })
    const observer = vi.fn()
    setIpcFailureObserver(observer)
    await expect(tauriInvoke('cmd_run_step', { stepId: 'a' })).rejects.toBe(failure)
    expect(invoke.mock.calls[0][1].diagnosticsContext.request_id).toMatch(/^[0-9a-f-]{36}$/)
    expect(observer).toHaveBeenCalledWith(invoke.mock.calls[0][1].diagnosticsContext.request_id)
    await expect(tauriInvoke('cmd_log_frontend_event', {})).rejects.toBe(failure)
    expect(observer).toHaveBeenCalledTimes(1)
  })

  it('skips the failure observer for EXECUTION_CANCELLED sentinel rejections and still rethrows the same error', async () => {
    const cancellation = new Error('EXECUTION_CANCELLED: Permintaan interview dibatalkan oleh pengguna.')
    BackendBridge.setAdapter({ invoke: vi.fn().mockRejectedValue(cancellation) })
    const observer = vi.fn()
    setIpcFailureObserver(observer)
    await expect(tauriInvoke('cmd_interview_chat')).rejects.toBe(cancellation)
    expect(observer).not.toHaveBeenCalled()
    const failure = new Error('normal failure')
    BackendBridge.setAdapter({ invoke: vi.fn().mockRejectedValue(failure) })
    await expect(tauriInvoke('cmd_interview_chat')).rejects.toBe(failure)
    expect(observer).toHaveBeenCalledTimes(1)
  })
})
