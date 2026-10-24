// filepath: src/features/settings/components/SettingsModalSaveCoordination.test.tsx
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

// Mock useFocusTrap to avoid jsdom ref issues
vi.mock('../../../shared/hooks/useFocusTrap', () => ({
  useFocusTrap: () => ({ current: null }),
}))

// Controllable panel spies
const mockProviderValidate = vi.fn()
const mockProviderSave = vi.fn()
let providerDirtyCb: ((d: boolean) => void) | null = null

const mockMemoryValidate = vi.fn()
const mockMemorySave = vi.fn()
let memoryDirtyCb: ((d: boolean) => void) | null = null

const mockLibraryValidate = vi.fn()
const mockLibrarySave = vi.fn()
let libraryDirtyCb: ((d: boolean) => void) | null = null

vi.mock('./provider/ProviderTabPanel', () => ({
  ProviderTabPanel: forwardRef<SettingsPanelHandle, { onDirtyChange?: (d: boolean) => void }>(
    function MockProviderTabPanel(props, ref) {
      providerDirtyCb = props.onDirtyChange || null
      useImperativeHandle(ref, () => ({
        validate: mockProviderValidate,
        save: mockProviderSave,
      }))
      return (
        <div data-testid="provider-panel">
          <input data-testid="provider-input" placeholder="Provider input" />
        </div>
      )
    }
  ),
}))

vi.mock('./memory/MemorySettingsSection', () => ({
  MemorySettingsSection: forwardRef<SettingsPanelHandle, { onDirtyChange?: (d: boolean) => void }>(
    function MockMemorySettingsSection(props, ref) {
      memoryDirtyCb = props.onDirtyChange || null
      useImperativeHandle(ref, () => ({
        validate: mockMemoryValidate,
        save: mockMemorySave,
      }))
      return (
        <div data-testid="memory-panel">
          <input data-testid="memory-input" placeholder="Memory input" />
        </div>
      )
    }
  ),
}))

vi.mock('./library/LibrarySettingsSection', () => ({
  LibrarySettingsSection: forwardRef<SettingsPanelHandle, { onDirtyChange?: (d: boolean) => void }>(
    function MockLibrarySettingsSection(props, ref) {
      libraryDirtyCb = props.onDirtyChange || null
      useImperativeHandle(ref, () => ({
        validate: mockLibraryValidate,
        save: mockLibrarySave,
      }))
      return <div data-testid="library-panel">Library</div>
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

describe('SettingsModal Save Coordination & Two-Phase Execution (TASK-075 / TASK-076)', () => {
  const defaultProps = {
    isOpen: true,
    onClose: vi.fn(),
    onSaved: vi.fn().mockResolvedValue(undefined),
  }

  beforeEach(() => {
    window.matchMedia = createMockMatchMedia(false)
    vi.clearAllMocks()
    providerDirtyCb = null
    memoryDirtyCb = null
    libraryDirtyCb = null
    mockProviderValidate.mockResolvedValue({ valid: true })
    mockProviderSave.mockResolvedValue({ success: true })
    mockMemoryValidate.mockResolvedValue({ valid: true })
    mockMemorySave.mockResolvedValue({ success: true })
    mockLibraryValidate.mockResolvedValue({ valid: true })
    mockLibrarySave.mockResolvedValue({ success: true })
  })

  afterEach(() => {
    cleanup()
  })

  it('asserts "Simpan" button has disabled={true} whenever isAnyDirty === false', () => {
    render(<SettingsModal {...defaultProps} />)
    const simpanBtn = screen.getByRole('button', { name: /Simpan/i })
    expect(simpanBtn).toBeDisabled()
  })

  it('enables "Simpan" button reactively when any panel emits onDirtyChange(true)', async () => {
    render(<SettingsModal {...defaultProps} />)
    const simpanBtn = screen.getByRole('button', { name: /Simpan/i })
    expect(simpanBtn).toBeDisabled()

    act(() => {
      providerDirtyCb?.(true)
    })

    expect(simpanBtn).not.toBeDisabled()

    // Revert back to false -> disabled again
    act(() => {
      providerDirtyCb?.(false)
    })
    expect(simpanBtn).toBeDisabled()
  })

  it('validates and saves all 3 dirty panels in order: provider, memory, library', async () => {
    const sequence: string[] = []
    mockProviderValidate.mockImplementation(async () => {
      sequence.push('prov-v')
      return { valid: true }
    })
    mockMemoryValidate.mockImplementation(async () => {
      sequence.push('mem-v')
      return { valid: true }
    })
    mockLibraryValidate.mockImplementation(async () => {
      sequence.push('lib-v')
      return { valid: true }
    })
    mockProviderSave.mockImplementation(async () => {
      sequence.push('prov-s')
      return { success: true }
    })
    mockMemorySave.mockImplementation(async () => {
      sequence.push('mem-s')
      return { success: true }
    })
    mockLibrarySave.mockImplementation(async () => {
      sequence.push('lib-s')
      return { success: true }
    })

    render(<SettingsModal {...defaultProps} />)
    act(() => {
      providerDirtyCb?.(true)
      memoryDirtyCb?.(true)
      libraryDirtyCb?.(true)
    })

    const simpanBtn = screen.getByRole('button', { name: /Simpan/i })
    fireEvent.click(simpanBtn)

    await waitFor(() => {
      expect(sequence).toEqual(['prov-v', 'mem-v', 'lib-v', 'prov-s', 'mem-s', 'lib-s'])
      expect(defaultProps.onClose).toHaveBeenCalledTimes(1)
    })
  })

  it('ignores Ctrl+S / Cmd+S save shortcuts when clean (isAnyDirty === false)', () => {
    render(<SettingsModal {...defaultProps} />)
    fireEvent.keyDown(window, { key: 's', ctrlKey: true })
    expect(mockProviderValidate).not.toHaveBeenCalled()
    expect(mockProviderSave).not.toHaveBeenCalled()
  })

  it('triggers save via Ctrl+S when isAnyDirty === true', async () => {
    render(<SettingsModal {...defaultProps} />)
    act(() => {
      providerDirtyCb?.(true)
    })

    fireEvent.keyDown(window, { key: 's', ctrlKey: true })
    await waitFor(() => {
      expect(mockProviderValidate).toHaveBeenCalled()
      expect(mockProviderSave).toHaveBeenCalled()
    })
  })

  it('Phase 1 validation failure: if dirty Provider has invalid fields, Phase 1 aborts immediately, skipping Memory validate/save, making zero save calls, switching active tab to Provider, and displaying validation error in footer', async () => {
    mockProviderValidate.mockResolvedValue({ valid: false, error: 'API Key Provider wajib diisi' })
    render(<SettingsModal {...defaultProps} />)

    // Mark both Provider and Memory dirty
    act(() => {
      providerDirtyCb?.(true)
      memoryDirtyCb?.(true)
    })

    // User is currently viewing Memory tab
    fireEvent.click(screen.getByRole('tab', { name: 'Memory' }))
    expect(screen.getByRole('tab', { name: 'Memory' })).toHaveAttribute('aria-selected', 'true')

    const simpanBtn = screen.getByRole('button', { name: /Simpan/i })
    fireEvent.click(simpanBtn)

    await waitFor(() => {
      // Provider validate was called
      expect(mockProviderValidate).toHaveBeenCalledTimes(1)
      // Memory validate was aborted/skipped
      expect(mockMemoryValidate).not.toHaveBeenCalled()
      // Zero save calls were made
      expect(mockProviderSave).not.toHaveBeenCalled()
      expect(mockMemorySave).not.toHaveBeenCalled()
      // Active tab switched to Provider
      expect(screen.getByRole('tab', { name: 'Provider' })).toHaveAttribute('aria-selected', 'true')
      // Footer displays error in alert role
      const alert = screen.getByRole('alert')
      expect(alert).toHaveTextContent('API Key Provider wajib diisi')
    })
  })

  it('Phase 2 persistence only executes after all dirty panels return { valid: true } from Phase 1', async () => {
    const executionOrder: string[] = []
    mockProviderValidate.mockImplementation(async () => {
      executionOrder.push('provider-val')
      return { valid: true }
    })
    mockMemoryValidate.mockImplementation(async () => {
      executionOrder.push('memory-val')
      return { valid: true }
    })
    mockProviderSave.mockImplementation(async () => {
      executionOrder.push('provider-save')
      return { success: true }
    })
    mockMemorySave.mockImplementation(async () => {
      executionOrder.push('memory-save')
      return { success: true }
    })

    render(<SettingsModal {...defaultProps} />)
    act(() => {
      providerDirtyCb?.(true)
      memoryDirtyCb?.(true)
    })

    const simpanBtn = screen.getByRole('button', { name: /Simpan/i })
    fireEvent.click(simpanBtn)

    await waitFor(() => {
      expect(executionOrder).toEqual([
        'provider-val',
        'memory-val',
        'provider-save',
        'memory-save',
      ])
    })
  })

  it('partial Phase 2 failure: if Memory save() fails after Provider save() succeeds, Provider stays committed and clean, modal stays open, active tab switches to Memory, and footer displays error', async () => {
    mockProviderSave.mockImplementation(async () => {
      // Simulate child panel resetting its dirty state on successful save
      providerDirtyCb?.(false)
      return { success: true }
    })
    mockMemorySave.mockResolvedValue({ success: false, error: 'Database disk full pada Memory' })

    render(<SettingsModal {...defaultProps} />)
    act(() => {
      providerDirtyCb?.(true)
      memoryDirtyCb?.(true)
    })

    const simpanBtn = screen.getByRole('button', { name: /Simpan/i })
    fireEvent.click(simpanBtn)

    await waitFor(() => {
      expect(mockProviderSave).toHaveBeenCalledTimes(1)
      expect(mockMemorySave).toHaveBeenCalledTimes(1)
      expect(defaultProps.onSaved).not.toHaveBeenCalled()
      expect(defaultProps.onClose).not.toHaveBeenCalled()
      // Active tab switched to failing Memory panel
      expect(screen.getByRole('tab', { name: 'Memory' })).toHaveAttribute('aria-selected', 'true')
      // Footer displays persistence error
      expect(screen.getByRole('alert')).toHaveTextContent('Database disk full pada Memory')
    })
  })

  it('subsequent save attempt after partial Phase 2 failure executes only on remaining dirty panels (Memory), skipping clean panels (Provider)', async () => {
    mockProviderSave.mockImplementation(async () => {
      providerDirtyCb?.(false)
      return { success: true }
    })
    mockMemorySave.mockResolvedValueOnce({ success: false, error: 'Error awal' })
      .mockResolvedValueOnce({ success: true })

    render(<SettingsModal {...defaultProps} />)
    act(() => {
      providerDirtyCb?.(true)
      memoryDirtyCb?.(true)
    })

    // First attempt -> Memory save fails
    const simpanBtn = screen.getByRole('button', { name: /Simpan/i })
    fireEvent.click(simpanBtn)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Error awal')
    })

    // Clear mocks to verify 2nd attempt calls
    mockProviderValidate.mockClear()
    mockProviderSave.mockClear()
    mockMemoryValidate.mockClear()
    mockMemorySave.mockClear()

    // 2nd attempt: click Simpan again
    fireEvent.click(simpanBtn)

    await waitFor(() => {
      // Provider is clean, so it must be skipped in both validate and save
      expect(mockProviderValidate).not.toHaveBeenCalled()
      expect(mockProviderSave).not.toHaveBeenCalled()
      // Memory is still dirty, so it is validated and saved
      expect(mockMemoryValidate).toHaveBeenCalledTimes(1)
      expect(mockMemorySave).toHaveBeenCalledTimes(1)
      // onSaved and onClose invoked after success
      expect(defaultProps.onSaved).toHaveBeenCalledTimes(1)
      expect(defaultProps.onClose).toHaveBeenCalledTimes(1)
    })
  })

  it('asserts that if all panels succeed but onSaved rejects, modal stays open, active tab remains unchanged, and error renders in footer', async () => {
    const failingOnSaved = vi.fn().mockRejectedValue(new Error('Sinkronisasi global gagal'))
    render(<SettingsModal {...defaultProps} onSaved={failingOnSaved} />)

    act(() => {
      memoryDirtyCb?.(true)
    })

    // Select memory tab
    fireEvent.click(screen.getByRole('tab', { name: 'Memory' }))

    const simpanBtn = screen.getByRole('button', { name: /Simpan/i })
    fireEvent.click(simpanBtn)

    await waitFor(() => {
      expect(mockMemoryValidate).toHaveBeenCalled()
      expect(mockMemorySave).toHaveBeenCalled()
      expect(failingOnSaved).toHaveBeenCalled()
      expect(defaultProps.onClose).not.toHaveBeenCalled()
      // Active tab remains Memory
      expect(screen.getByRole('tab', { name: 'Memory' })).toHaveAttribute('aria-selected', 'true')
      // Footer displays rejection error
      expect(screen.getByRole('alert')).toHaveTextContent('Sinkronisasi global gagal')
    })
  })

  it('clears inline footer error indicator on tab switch, on child input modification, and on save retries', async () => {
    mockProviderValidate.mockResolvedValue({ valid: false, error: 'Validasi awal gagal' })
    render(<SettingsModal {...defaultProps} />)

    act(() => {
      providerDirtyCb?.(true)
    })

    const simpanBtn = screen.getByRole('button', { name: /Simpan/i })
    fireEvent.click(simpanBtn)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Validasi awal gagal')
    })

    // 1. Clears on manual tab switch
    fireEvent.click(screen.getByRole('tab', { name: 'Memory' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    // Re-trigger error
    fireEvent.click(simpanBtn)
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Validasi awal gagal')
    })

    // 2. Clears on child input modification (bubbling onChange / onInput)
    const input = screen.getByTestId('provider-input')
    fireEvent.input(input, { target: { value: 'sk-123' } })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    // Re-trigger error
    fireEvent.click(simpanBtn)
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Validasi awal gagal')
    })

    // 3. Clears on re-clicking Simpan
    mockProviderValidate.mockResolvedValue({ valid: true })
    fireEvent.click(simpanBtn)
    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      expect(defaultProps.onClose).toHaveBeenCalled()
    })
  })

  it('invokes onClose after all dirty panels and onSaved succeed', async () => {
    render(<SettingsModal {...defaultProps} />)
    act(() => {
      providerDirtyCb?.(true)
    })

    const simpanBtn = screen.getByRole('button', { name: /Simpan/i })
    fireEvent.click(simpanBtn)

    await waitFor(() => {
      expect(mockProviderValidate).toHaveBeenCalledTimes(1)
      expect(mockProviderSave).toHaveBeenCalledTimes(1)
      expect(defaultProps.onSaved).toHaveBeenCalledTimes(1)
      expect(defaultProps.onClose).toHaveBeenCalledTimes(1)
    })
  })
})
