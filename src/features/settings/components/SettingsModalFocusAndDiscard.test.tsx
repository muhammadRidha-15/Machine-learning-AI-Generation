// filepath: src/features/settings/components/SettingsModalFocusAndDiscard.test.tsx
// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, act } from '@testing-library/react'
import { forwardRef, useImperativeHandle } from 'react'
import { SettingsPanelHandle } from '../settings.types'

// Mock tauri invoke
vi.mock('../../../shared/utils/tauri', () => ({
  tauriInvoke: vi.fn().mockResolvedValue('9router'),
}))

// Mock providerApi
vi.mock('../services/providerApi', () => ({
  providerApi: {
    getActiveProvider: vi.fn().mockResolvedValue('9router'),
    setActiveProvider: vi.fn().mockResolvedValue(undefined),
  },
}))

let triggerDirtyProvider: ((isDirty: boolean) => void) | null = null

let currentSavePromise: Promise<{ success: boolean }> | null = null

vi.mock('./provider/ProviderTabPanel', () => ({
  ProviderTabPanel: forwardRef<SettingsPanelHandle, { onDirtyChange?: (d: boolean) => void }>(
    function MockProviderTabPanel(props, ref) {
      triggerDirtyProvider = props.onDirtyChange || null
      useImperativeHandle(ref, () => ({
        validate: vi.fn().mockResolvedValue({ valid: true }),
        save: () => (currentSavePromise ? currentSavePromise : Promise.resolve({ success: true })),
      }))
      return (
        <div data-testid="mock-provider-panel">
          <input data-testid="provider-input" placeholder="Provider input" />
        </div>
      )
    }
  ),
}))

vi.mock('./memory/MemorySettingsSection', () => ({
  MemorySettingsSection: forwardRef<SettingsPanelHandle, { onDirtyChange?: (d: boolean) => void }>(
    function MockMemorySettingsSection(_props, ref) {
      useImperativeHandle(ref, () => ({
        validate: vi.fn().mockResolvedValue({ valid: true }),
        save: vi.fn().mockResolvedValue({ success: true }),
      }))
      return <div data-testid="mock-memory-panel">Memory Panel</div>
    }
  ),
}))

vi.mock('./library/LibrarySettingsSection', () => ({
  LibrarySettingsSection: forwardRef<SettingsPanelHandle, { onDirtyChange?: (d: boolean) => void }>(
    function MockLibrarySettingsSection(_props, ref) {
      useImperativeHandle(ref, () => ({
        validate: vi.fn().mockResolvedValue({ valid: true }),
        save: vi.fn().mockResolvedValue({ success: true }),
      }))
      return <div data-testid="mock-library-panel">Library Panel</div>
    }
  ),
}))

import { SettingsModal } from './SettingsModal'

function createMockMatchMedia(matches: boolean) {
  const mql = {
    matches,
    media: '',
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }
  return vi.fn(() => mql as unknown as MediaQueryList)
}

describe('SettingsModal Focus Management, Save Interlocking, and Discard Confirmation', () => {
  let openerButton: HTMLButtonElement

  beforeEach(() => {
    window.matchMedia = createMockMatchMedia(false)
    openerButton = document.createElement('button')
    openerButton.setAttribute('data-testid', 'settings-opener')
    document.body.appendChild(openerButton)
    openerButton.focus()
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    if (openerButton && document.body.contains(openerButton)) {
      document.body.removeChild(openerButton)
    }
    triggerDirtyProvider = null
  })

  it('sets initial keyboard focus on active tab button upon modal open', async () => {
    vi.useFakeTimers()
    render(<SettingsModal isOpen={true} onClose={vi.fn()} onSaved={vi.fn()} />)

    act(() => {
      vi.runAllTimers()
    })

    const providerTab = screen.getByRole('tab', { name: /provider/i })
    expect(document.activeElement).toBe(providerTab)
    vi.useRealTimers()
  })

  it('traps keyboard focus within SettingsModal when open and unpaused', () => {
    render(<SettingsModal isOpen={true} onClose={vi.fn()} onSaved={vi.fn()} />)

    // Focus outside element
    openerButton.focus()
    expect(document.activeElement).toBe(openerButton)

    // Tab redirects into the modal's first focusable element (close button or first tab)
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: false })
    const modal = screen.getByRole('dialog')
    expect(modal.contains(document.activeElement)).toBe(true)
  })

  it('restores focus to opener element when modal closes cleanly without unsaved changes', () => {
    const onClose = vi.fn()
    const { unmount } = render(
      <SettingsModal isOpen={true} onClose={onClose} onSaved={vi.fn()} />
    )

    // Clean close via close button
    const closeBtn = screen.getByRole('button', { name: /tutup/i })
    fireEvent.click(closeBtn)

    expect(onClose).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()

    // Unmount modal to trigger focus restoration
    unmount()
    expect(document.activeElement).toBe(openerButton)
  })

  describe('Save Interlocking (isSaving === true)', () => {
    it('disables close and Batal buttons, and ignores Escape and backdrop clicks during in-flight save', async () => {
      let resolveSave!: (value: { success: boolean }) => void
      currentSavePromise = new Promise<{ success: boolean }>((res) => {
        resolveSave = res
      })

      const onClose = vi.fn()
      render(<SettingsModal isOpen={true} onClose={onClose} onSaved={vi.fn()} />)

      // Make dirty so save button is active
      act(() => {
        triggerDirtyProvider?.(true)
      })

      const saveBtn = screen.getByRole('button', { name: /simpan/i })
      expect(saveBtn).not.toBeDisabled()

      // Click save to enter isSaving: true
      fireEvent.click(saveBtn)

      // Buttons must be disabled while saving
      const closeBtn = screen.getByRole('button', { name: /tutup/i })
      const cancelBtn = screen.getByRole('button', { name: /batal/i })

      await waitFor(() => {
        expect(closeBtn).toBeDisabled()
      })
      expect(cancelBtn).toBeDisabled()

      // Dismissal actions should be ignored
      fireEvent.click(closeBtn)
      fireEvent.click(cancelBtn)
      fireEvent.keyDown(window, { key: 'Escape' })

      const backdrop = document.querySelector('.bg-black\\/60')
      if (backdrop) {
        fireEvent.click(backdrop)
      }

      expect(onClose).not.toHaveBeenCalled()
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()

      // Clean up in-flight save
      await act(async () => {
        resolveSave({ success: true })
      })
      currentSavePromise = null
    })
  })

  describe('Dirty Dismissal Guard and DiscardChangesModal', () => {
    it('intercepts close button click when dirty and opens DiscardChangesModal without closing SettingsModal', () => {
      const onClose = vi.fn()
      render(<SettingsModal isOpen={true} onClose={onClose} onSaved={vi.fn()} />)

      // Make dirty
      act(() => {
        triggerDirtyProvider?.(true)
      })

      const closeBtn = screen.getByRole('button', { name: /tutup/i })
      fireEvent.click(closeBtn)

      // onClose was NOT called
      expect(onClose).not.toHaveBeenCalled()

      // DiscardChangesModal is displayed
      expect(screen.getByRole('alertdialog')).toBeInTheDocument()
      expect(screen.getByText('Perubahan Belum Disimpan')).toBeInTheDocument()
    })

    it('intercepts "Batal" button click when dirty and opens DiscardChangesModal', () => {
      const onClose = vi.fn()
      render(<SettingsModal isOpen={true} onClose={onClose} onSaved={vi.fn()} />)

      // Make dirty
      act(() => {
        triggerDirtyProvider?.(true)
      })

      const cancelBtn = screen.getByRole('button', { name: /batal/i })
      fireEvent.click(cancelBtn)

      expect(onClose).not.toHaveBeenCalled()
      expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    })

    it('intercepts Escape key when dirty and opens DiscardChangesModal', () => {
      const onClose = vi.fn()
      render(<SettingsModal isOpen={true} onClose={onClose} onSaved={vi.fn()} />)

      // Make dirty
      act(() => {
        triggerDirtyProvider?.(true)
      })

      fireEvent.keyDown(window, { key: 'Escape' })

      expect(onClose).not.toHaveBeenCalled()
      expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    })

    it('pauses SettingsModal focus trap when DiscardChangesModal is open, trapping focus inside confirmation dialog', () => {
      render(<SettingsModal isOpen={true} onClose={vi.fn()} onSaved={vi.fn()} />)

      act(() => {
        triggerDirtyProvider?.(true)
      })

      // Trigger discard confirm
      const cancelBtn = screen.getByRole('button', { name: /batal/i })
      fireEvent.click(cancelBtn)

      const continueBtn = screen.getByRole('button', { name: /lanjutkan mengedit/i })
      const discardBtn = screen.getByRole('button', { name: /buang perubahan/i })

      // Focus should be trapped inside alertdialog
      discardBtn.focus()
      fireEvent.keyDown(window, { key: 'Tab', shiftKey: false })
      expect(document.activeElement).toBe(continueBtn)
    })

    it('closes DiscardChangesModal and restores focus to last dismissal trigger when "Lanjutkan Mengedit" is clicked', () => {
      render(<SettingsModal isOpen={true} onClose={vi.fn()} onSaved={vi.fn()} />)

      act(() => {
        triggerDirtyProvider?.(true)
      })

      const cancelBtn = screen.getByRole('button', { name: /batal/i })
      cancelBtn.focus()
      fireEvent.click(cancelBtn)

      expect(screen.getByRole('alertdialog')).toBeInTheDocument()

      const continueBtn = screen.getByRole('button', { name: /lanjutkan mengedit/i })
      fireEvent.click(continueBtn)

      // Confirmation dialog unmounts
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()

      // Focus restored to cancel button
      expect(document.activeElement).toBe(cancelBtn)
    })

    it('unmounts dialog, invokes onClose(), and restores focus to opener element when "Buang Perubahan" is clicked', () => {
      const onClose = vi.fn()
      const { unmount } = render(
        <SettingsModal isOpen={true} onClose={onClose} onSaved={vi.fn()} />
      )

      act(() => {
        triggerDirtyProvider?.(true)
      })

      const closeBtn = screen.getByRole('button', { name: /tutup/i })
      fireEvent.click(closeBtn)

      const discardBtn = screen.getByRole('button', { name: /buang perubahan/i })
      fireEvent.click(discardBtn)

      expect(onClose).toHaveBeenCalledTimes(1)

      // When SettingsModal closes/unmounts, focus returns to opener
      unmount()
      expect(document.activeElement).toBe(openerButton)
    })
  })
})
