// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { DatasetProfile } from '../../types'

const invokeMock = vi.hoisted(() => vi.fn())

vi.mock('../../shared/utils/tauri', () => ({
  tauriInvoke: invokeMock,
}))

import { usePipelineStore } from '../../stores/pipeline'
import { DatasetAccessConsentModal } from './DatasetAccessConsentModal'
import { DatasetAccessSettingsSection } from './DatasetAccessSettingsSection'
import type { SettingsPanelHandle } from '../settings/settings.types'

const profile: DatasetProfile = {
  shape: [3, 2],
  columns: ['umur', 'label'],
  dtypes: { umur: 'int64', label: 'object' },
  missing_values: { umur: 0, label: 0 },
  missing_ratio: { umur: 0, label: 0 },
  numeric_cols: ['umur'],
  categorical_cols: ['label'],
  unique_counts: { umur: 3, label: 2 },
  sample: [{ umur: 20, label: 'ya' }],
  problem_type: 'classification',
  target_candidates: ['label'],
}

function resetStore() {
  usePipelineStore.getState().resetWorkspaceState()
  usePipelineStore.setState({ datasetAccessMode: null, isDatasetAccessModalOpen: false })
}

beforeEach(() => {
  invokeMock.mockReset()
  invokeMock.mockImplementation((command: string) => {
    if (command === 'cmd_get_active_provider') return Promise.resolve('gemini')
    if (command === 'cmd_set_dataset_access_mode') return Promise.resolve(undefined)
    if (command === 'cmd_upload_csv') return Promise.resolve(profile)
    if (command === 'cmd_load_session') return Promise.resolve(null)
    if (command === 'cmd_get_dataset_algorithms') return Promise.resolve([])
    return Promise.resolve(undefined)
  })
  resetStore()
})

afterEach(() => {
  cleanup()
  resetStore()
})

describe('DatasetAccessConsentModal', () => {
  it('saves the default structure-only mode without changing the selection', async () => {
    const onConfirmed = vi.fn()
    usePipelineStore.setState({ datasetProfile: profile, isDatasetAccessModalOpen: true })

    render(<DatasetAccessConsentModal onConfirmed={onConfirmed} />)

    expect(await screen.findByText(/Gemini/)).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Struktur dataset saja/i })).toBeChecked()
    expect(invokeMock).not.toHaveBeenCalledWith('cmd_set_dataset_access_mode', expect.anything())
    const confirm = screen.getByRole('button', { name: /Simpan Pilihan/i })
    expect(confirm).toBeEnabled()
    fireEvent.click(confirm)

    await waitFor(() => expect(onConfirmed).toHaveBeenCalledOnce())
    expect(invokeMock).toHaveBeenCalledWith('cmd_set_dataset_access_mode', { mode: 'structure_only' })
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('cannot be dismissed and saves explicitly selected sample access', async () => {
    const onConfirmed = vi.fn()
    usePipelineStore.setState({ datasetProfile: profile, isDatasetAccessModalOpen: true })

    render(<DatasetAccessConsentModal onConfirmed={onConfirmed} />)

    const confirm = screen.getByRole('button', { name: /Simpan Pilihan/i })
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    expect(await screen.findByText(/Gemini/)).toBeInTheDocument()
    expect(screen.getAllByText(/fallback/i).length).toBeGreaterThan(0)

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()

    const backdrop = document.querySelector('[aria-hidden="true"]')
    if (backdrop) fireEvent.click(backdrop)
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('radio', { name: /Izinkan contoh data/i }))

    await act(async () => {
      fireEvent.click(confirm)
    })

    await waitFor(() => expect(onConfirmed).toHaveBeenCalledOnce())
    expect(invokeMock).toHaveBeenCalledWith('cmd_set_dataset_access_mode', { mode: 'sample_data' })
    expect(usePipelineStore.getState().datasetAccessMode).toBe('sample_data')
    expect(usePipelineStore.getState().isDatasetAccessModalOpen).toBe(false)
  })
})

describe('dataset access store', () => {
  it('resets the mode and opens the consent modal on primary upload', async () => {
    usePipelineStore.setState({ datasetAccessMode: 'sample_data' })

    await act(async () => {
      await usePipelineStore.getState().uploadCSV('C:/data/baru.csv')
    })

    expect(usePipelineStore.getState().datasetAccessMode).toBeNull()
    expect(usePipelineStore.getState().isDatasetAccessModalOpen).toBe(true)
    expect(usePipelineStore.getState().datasetProfile).toEqual(profile)
  })

  it('restores a stored mode without prompting and prompts legacy projects without one', async () => {
    invokeMock.mockImplementation((command: string) => {
      if (command === 'cmd_load_session') {
        return Promise.resolve({
          session_id: 'ses-1',
          dataset_name: 'data.csv',
          dataset_path: 'C:/data.csv',
          algorithm: null,
          dataset_profile: profile,
          dataset_access_mode: 'structure_only',
          planned_steps: [],
        })
      }
      return Promise.resolve(undefined)
    })

    await act(async () => {
      await usePipelineStore.getState().loadSession('ses-1')
    })
    expect(usePipelineStore.getState().datasetAccessMode).toBe('structure_only')
    expect(usePipelineStore.getState().isDatasetAccessModalOpen).toBe(false)

    invokeMock.mockImplementation((command: string) => {
      if (command === 'cmd_load_session') {
        return Promise.resolve({
          session_id: 'ses-2',
          dataset_name: 'lama.csv',
          dataset_path: 'C:/lama.csv',
          algorithm: null,
          dataset_profile: profile,
          dataset_access_mode: null,
          planned_steps: [],
        })
      }
      return Promise.resolve(undefined)
    })

    await act(async () => {
      await usePipelineStore.getState().loadSession('ses-2')
    })
    expect(usePipelineStore.getState().datasetAccessMode).toBeNull()
    expect(usePipelineStore.getState().isDatasetAccessModalOpen).toBe(true)
  })
})

describe('DatasetAccessSettingsSection', () => {
  it('marks a changed mode dirty and saves it through the shared action', async () => {
    const onDirtyChange = vi.fn()
    const ref = { current: null as SettingsPanelHandle | null }
    usePipelineStore.setState({ datasetProfile: profile, datasetAccessMode: 'structure_only' })

    render(<DatasetAccessSettingsSection ref={ref} onDirtyChange={onDirtyChange} />)

    fireEvent.click(screen.getByRole('radio', { name: /Izinkan contoh data/i }))
    await waitFor(() => expect(onDirtyChange).toHaveBeenCalledWith(true))

    await act(async () => {
      const result = await ref.current?.save()
      expect(result).toEqual({ success: true })
    })

    expect(invokeMock).toHaveBeenCalledWith('cmd_set_dataset_access_mode', { mode: 'sample_data' })
    expect(usePipelineStore.getState().datasetAccessMode).toBe('sample_data')
  })
})
