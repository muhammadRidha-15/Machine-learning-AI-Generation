// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { createRef } from 'react'
import { MemorySettingsSection } from './MemorySettingsSection'
import { SettingsPanelHandle } from '../../settings.types'

// Mock usePipelineStore
vi.mock('../../../../stores/pipeline', () => ({
  usePipelineStore: () => ({
    memoryStats: {
      procedural_count: 5,
      user_created_steps_count: 3,
      episodic_count: 2,
      failure_count: 1,
      chat_context_count: 4,
    },
    pendingPatches: [],
    loadMemoryStats: vi.fn(),
    fetchPendingPatches: vi.fn(),
    clearMemory: vi.fn(),
    setPatchModalOpen: vi.fn(),
  }),
}))

describe('MemorySettingsSection (TASK-071 / TASK-074)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    cleanup()
  })

  it('exposes separate validate() and save() methods via SettingsPanelHandle ref', async () => {
    const ref = createRef<SettingsPanelHandle>()
    render(<MemorySettingsSection ref={ref} />)

    expect(ref.current).toBeDefined()
    expect(typeof ref.current?.validate).toBe('function')
    expect(typeof ref.current?.save).toBe('function')

    const valResult = await ref.current!.validate()
    expect(valResult).toEqual({ valid: true })

    const saveResult = await ref.current!.save()
    expect(saveResult).toEqual({ success: true })
  })

  it('notifies onDirtyChange reactively when optIn toggle changes and reverts', async () => {
    const onDirtyChange = vi.fn()
    render(<MemorySettingsSection onDirtyChange={onDirtyChange} />)

    const checkbox = screen.getByLabelText(/Memori Aktif/i) as HTMLInputElement
    expect(checkbox.checked).toBe(true)

    // Toggle off -> dirty
    fireEvent.click(checkbox)
    expect(checkbox.checked).toBe(false)
    await waitFor(() => {
      expect(onDirtyChange).toHaveBeenCalledWith(true)
    })

    // Toggle back on -> clean
    fireEvent.click(checkbox)
    expect(checkbox.checked).toBe(true)
    await waitFor(() => {
      expect(onDirtyChange).toHaveBeenCalledWith(false)
    })
  })

  it('synchronizes baseline on save and resets dirty status', async () => {
    const ref = createRef<SettingsPanelHandle>()
    const onDirtyChange = vi.fn()
    render(<MemorySettingsSection ref={ref} onDirtyChange={onDirtyChange} />)

    const checkbox = screen.getByLabelText(/Memori Aktif/i) as HTMLInputElement
    // Toggle off
    fireEvent.click(checkbox)
    await waitFor(() => {
      expect(onDirtyChange).toHaveBeenCalledWith(true)
    })

    // Save
    const saveResult = await ref.current!.save()
    expect(saveResult).toEqual({ success: true })
    expect(onDirtyChange).toHaveBeenLastCalledWith(false)

    // Toggling back to previous initial value (true) now marks dirty relative to new saved baseline (false)
    fireEvent.click(checkbox)
    await waitFor(() => {
      expect(onDirtyChange).toHaveBeenCalledWith(true)
    })
  })
})
