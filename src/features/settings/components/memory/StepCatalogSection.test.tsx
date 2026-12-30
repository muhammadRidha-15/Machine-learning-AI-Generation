// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { BackendBridge, type BackendBridgeAdapter } from '../../../../shared/utils/tauri'
import type { StepCatalogEntry } from '../../../../types'
import { StepCatalogSection } from './StepCatalogSection'

const CATALOG: StepCatalogEntry[] = [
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
    step_type: 'currency_normalize',
    display_name: 'Normalisasi Mata Uang',
    phase: 'post_split_feature',
    description: 'Konversi string mata uang ke numerik.',
    origin: 'custom',
    status: 'active',
    usage_count: 3,
  },
  {
    step_type: 'session_dedupe',
    display_name: 'Deduplikasi Baris',
    phase: 'pre_split',
    description: 'Hapus baris duplikat.',
    origin: 'candidate',
    status: 'session',
    usage_count: 0,
  },
]

function setAdapter(invoke: ReturnType<typeof vi.fn>) {
  BackendBridge.setAdapter({ invoke: invoke as unknown as BackendBridgeAdapter['invoke'] })
}

describe('StepCatalogSection (TICK-953)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    cleanup()
    BackendBridge.resetAdapter()
  })

  it('renders custom, candidate, and builtin entries from cmd_list_step_catalog', async () => {
    const invoke = vi.fn(async () => CATALOG)
    setAdapter(invoke)

    render(<StepCatalogSection />)

    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('cmd_list_step_catalog', undefined)
    })
    expect(await screen.findByText('Normalisasi Mata Uang')).toBeTruthy()
    expect(screen.getByText('Deduplikasi Baris')).toBeTruthy()
    expect(screen.getByText('Kandidat Sesi')).toBeTruthy()
    expect(screen.getByText('Step Kustom Aktif (1)')).toBeTruthy()

    // Builtin tersembunyi di balik toggle read-only.
    expect(screen.queryByText('Import & Load Data')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /tampilkan/i }))
    expect(screen.getByText('Import & Load Data')).toBeTruthy()
  })

  it('archives custom entry with stepType and refreshes the catalog', async () => {
    const invoke = vi.fn(async (command: string) => {
      if (command === 'cmd_archive_step_catalog_entry') return null
      if (command === 'cmd_list_step_catalog') return CATALOG
      return null
    })
    setAdapter(invoke)

    render(<StepCatalogSection />)
    const archiveButtons = await screen.findAllByRole('button', { name: /arsipkan/i })
    expect(archiveButtons).toHaveLength(1)

    fireEvent.click(archiveButtons[0])

    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('cmd_archive_step_catalog_entry', {
        stepType: 'currency_normalize',
      })
    })
    await waitFor(() => {
      const listCalls = invoke.mock.calls.filter(([command]) => command === 'cmd_list_step_catalog')
      expect(listCalls).toHaveLength(2)
    })
  })

  it('shows no archive button for builtin and candidate entries', async () => {
    const invoke = vi.fn(async () => CATALOG)
    setAdapter(invoke)

    render(<StepCatalogSection />)
    await screen.findByText('Deduplikasi Baris')

    expect(screen.getAllByRole('button', { name: /arsipkan/i })).toHaveLength(1)
  })

  it('surfaces archive failure message', async () => {
    const invoke = vi.fn(async (command: string) => {
      if (command === 'cmd_archive_step_catalog_entry') {
        throw new Error('Katalog dalam mode benchmark beku (FrozenBenchmark); pengarsipan tidak diizinkan.')
      }
      return CATALOG
    })
    setAdapter(invoke)

    render(<StepCatalogSection />)
    fireEvent.click(await screen.findByRole('button', { name: /arsipkan/i }))

    expect(await screen.findByText(/FrozenBenchmark/)).toBeTruthy()
  })
})
