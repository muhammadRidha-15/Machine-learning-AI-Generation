// filepath: src/features/settings/components/SystemSettingsSection.test.tsx
// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { createRef } from 'react'
import type { SettingsPanelHandle } from '../settings.types'

const mockTauriInvoke = vi.fn()
vi.mock('../../../shared/utils/tauri', () => ({
  tauriInvoke: (...args: unknown[]) => mockTauriInvoke(...args),
}))

import { SystemSettingsSection } from './SystemSettingsSection'
import { useNotificationStore } from '../../notifications'

describe('SystemSettingsSection (TICK-931-7 / TASK-237)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockTauriInvoke.mockResolvedValue(undefined)
    useNotificationStore.setState({ toasts: [] })
  })

  afterEach(() => {
    cleanup()
  })

  it('renders heading, description, and open log directory button', () => {
    render(<SystemSettingsSection />)

    expect(screen.getByText('Sistem & Diagnostik')).toBeInTheDocument()
    expect(screen.getByText('Folder Log Diagnostik')).toBeInTheDocument()
    expect(screen.getByText(/~[/\\]\.mlflow[/\\]logs/)).toBeInTheDocument()

    const openBtn = screen.getByRole('button', { name: 'Buka Folder Log Diagnostik' })
    expect(openBtn).toBeInTheDocument()
    expect(openBtn).toBeEnabled()
  })

  it('notifies onDirtyChange(false) on mount and implements valid SettingsPanelHandle', async () => {
    const onDirtyChange = vi.fn()
    const ref = createRef<SettingsPanelHandle>()

    render(<SystemSettingsSection onDirtyChange={onDirtyChange} ref={ref} />)

    expect(onDirtyChange).toHaveBeenCalledWith(false)
    expect(ref.current).toBeDefined()

    const validResult = await ref.current!.validate()
    expect(validResult).toEqual({ valid: true })

    const saveResult = await ref.current!.save()
    expect(saveResult).toEqual({ success: true })
  })

  it('calls cmd_open_log_directory without arguments when button is clicked', async () => {
    mockTauriInvoke.mockResolvedValueOnce(undefined)

    render(<SystemSettingsSection />)
    const openBtn = screen.getByRole('button', { name: 'Buka Folder Log Diagnostik' })

    fireEvent.click(openBtn)

    expect(mockTauriInvoke).toHaveBeenCalledWith('cmd_open_log_directory')
    expect(mockTauriInvoke).toHaveBeenCalledTimes(1)
  })

  it('prevents double-clicks by entering loading state during invocation', async () => {
    let resolveInvoke!: () => void
    const pendingPromise = new Promise<void>((resolve) => {
      resolveInvoke = resolve
    })
    mockTauriInvoke.mockReturnValueOnce(pendingPromise)

    render(<SystemSettingsSection />)
    const openBtn = screen.getByRole('button', { name: 'Buka Folder Log Diagnostik' })

    fireEvent.click(openBtn)

    expect(openBtn).toBeDisabled()
    expect(mockTauriInvoke).toHaveBeenCalledTimes(1)

    // Attempt second click while still loading
    fireEvent.click(openBtn)
    expect(mockTauriInvoke).toHaveBeenCalledTimes(1)

    // Resolve invocation
    resolveInvoke()
    await waitFor(() => {
      expect(openBtn).toBeEnabled()
    })
  })

  it('handles invocation error: shows inline error alert and dispatches toast notification', async () => {
    mockTauriInvoke.mockRejectedValueOnce(new Error('log_directory_open_failed'))

    render(<SystemSettingsSection />)
    const openBtn = screen.getByRole('button', { name: 'Buka Folder Log Diagnostik' })

    fireEvent.click(openBtn)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })

    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent(/Gagal membuka folder log diagnostik/i)
    expect(openBtn).toBeEnabled()

    // Verify toast in notificationStore
    const toasts = useNotificationStore.getState().toasts
    expect(toasts.length).toBe(1)
    expect(toasts[0].level).toBe('error')
    expect(toasts[0].title).toBe('Gagal Membuka Folder Log')
    expect(toasts[0].incidentKey).toBe('log-directory-open-failed')
  })

  it('clears previous inline error on retry', async () => {
    mockTauriInvoke.mockRejectedValueOnce(new Error('failure 1'))

    render(<SystemSettingsSection />)
    const openBtn = screen.getByRole('button', { name: 'Buka Folder Log Diagnostik' })

    fireEvent.click(openBtn)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })

    // Retry succeeds
    mockTauriInvoke.mockResolvedValueOnce(undefined)
    fireEvent.click(openBtn)

    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })
  })
})
