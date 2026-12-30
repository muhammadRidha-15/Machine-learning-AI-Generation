import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BackendBridge, type BackendBridgeAdapter } from '../../../../shared/utils/tauri'
import { usePipelineStore } from '../../../../stores/pipeline'
import type { StepCatalogEntry } from '../../../../types'
import { CustomStepModal } from './CustomStepModal'

const MOCK_CATALOG: StepCatalogEntry[] = [
  {
    step_type: 'load_data',
    display_name: 'Import & Load Data',
    phase: 'pre_split',
    description: 'Muat dataset',
    origin: 'builtin',
    status: 'active',
    usage_count: 0,
  },
  {
    step_type: 'imputation',
    display_name: 'Imputasi Missing Values',
    phase: 'post_split_feature',
    description: 'Mengisi nilai kosong pada train.',
    origin: 'builtin',
    status: 'active',
    usage_count: 0,
  },
  {
    step_type: 'currency_parse',
    display_name: 'Parse Mata Uang',
    phase: 'pre_split',
    description: 'Bersihkan simbol mata uang.',
    origin: 'custom',
    status: 'active',
    usage_count: 3,
  },
  {
    step_type: 'domain_clean',
    display_name: 'Domain Clean',
    phase: 'post_split_feature',
    description: 'Kandidat sesi aktif.',
    origin: 'candidate',
    status: 'session',
    usage_count: 1,
  },
]

describe('CustomStepModal (Dynamic Step Catalog)', () => {
  const insertStep = vi.fn()
  const addCustomStep = vi.fn()

  beforeEach(() => {
    insertStep.mockReset().mockResolvedValue(null)
    addCustomStep.mockReset().mockResolvedValue(undefined)
    usePipelineStore.setState({
      insertStep,
      addCustomStep,
      plannedSteps: [],
      isLoading: false,
    })
  })

  afterEach(() => {
    BackendBridge.resetAdapter()
  })

  it('loads builtin, promoted custom, and session candidate steps from cmd_list_step_catalog and inserts selected step', async () => {
    const invoke = vi.fn(async (command: string) => {
      if (command === 'cmd_list_step_catalog') return MOCK_CATALOG
      return null
    })
    BackendBridge.setAdapter({
      invoke: invoke as unknown as BackendBridgeAdapter['invoke'],
    })

    const onClose = vi.fn()
    render(<CustomStepModal targetPosition={2} onClose={onClose} />)

    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('cmd_list_step_catalog', undefined)
    })

    const select = await screen.findByLabelText('Jenis Step Katalog')
    expect(select).toBeTruthy()
    expect(screen.queryByRole('option', { name: /load_data/i })).toBeNull()
    expect(screen.getByRole('option', { name: /imputation/i })).toBeTruthy()
    expect(screen.getByRole('option', { name: /currency_parse/i })).toBeTruthy()
    expect(screen.getByRole('option', { name: /domain_clean/i })).toBeTruthy()

    fireEvent.change(select, { target: { value: 'currency_parse' } })
    expect(screen.getByText('Pre-Split')).toBeTruthy()
    expect(screen.getByText('Promoted')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Tambahkan' }))

    await waitFor(() => {
      expect(insertStep).toHaveBeenCalledWith({
        step_type: 'currency_parse',
        step_name: 'Parse Mata Uang',
        target_position: 2,
        reason: 'Bersihkan simbol mata uang.',
      })
    })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('falls back gracefully to custom mode when catalog command fails', async () => {
    BackendBridge.setAdapter({
      invoke: (async () => {
        throw new Error('offline')
      }) as unknown as BackendBridgeAdapter['invoke'],
    })

    const onClose = vi.fn()
    render(<CustomStepModal targetPosition={1} onClose={onClose} />)

    const nameInput = await screen.findByPlaceholderText(/Custom Feature Extraction/i)
    fireEvent.change(nameInput, { target: { value: 'Langkah Manual' } })
    fireEvent.click(screen.getByRole('button', { name: 'Tambahkan' }))

    await waitFor(() => {
      expect(addCustomStep).toHaveBeenCalledWith('Langkah Manual', 'custom', '', 1)
    })
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
