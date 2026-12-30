// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DatasetProfile } from '../../types'

const invokeMock = vi.hoisted(() => vi.fn())
vi.mock('@tauri-apps/api/core', () => ({ invoke: invokeMock }))
vi.mock('../../shared/utils/tauri', () => ({ tauriInvoke: invokeMock }))

import { usePipelineStore } from '../../stores/pipeline'
import { DatasetReviewModal } from './DatasetReviewModal'

const path = 'C:/data/customer.csv'
const projectedPath = 'C:/app/projects/safe/customer.csv'
const header = { columns: ['email', 'age', 'label'], fingerprint: 'file-version' }
const profile: DatasetProfile = {
  shape: [2, 1], columns: ['age'], dtypes: { age: 'int64' },
  missing_values: { age: 0 }, missing_ratio: { age: 0 }, numeric_cols: ['age'],
  categorical_cols: [], text_cols: [], unique_counts: { age: 2 }, sample: [{ age: 20 }],
  problem_type: 'classification', target_candidates: ['age'],
}

beforeEach(() => {
  usePipelineStore.getState().resetWorkspaceState()
  invokeMock.mockReset()
  invokeMock.mockImplementation(async (command: string) => {
    if (command === 'cmd_prepare_dataset_review') return { header, provider: 'deepseek' }
    if (command === 'cmd_review_dataset_columns') return [{ index: 0, category: 'contact', reason: 'Alamat email' }]
    if (command === 'cmd_upload_csv') return { csv_path: projectedPath, profile }
    if (command === 'cmd_get_dataset_algorithms') return []
  })
})
afterEach(cleanup)

async function startReview() {
  render(<DatasetReviewModal />)
  await act(async () => usePipelineStore.getState().uploadCSV(path))
}

describe('privacy review for CSV import', () => {
  it('stages only the header, scans on request, and activates the projected dataset at confirmation', async () => {
    await startReview()
    expect(invokeMock.mock.calls).toEqual([['cmd_prepare_dataset_review', { path }]])
    const entryDialog = screen.getByRole('dialog', { name: 'Tinjau kolom untuk privasi' })
    expect(entryDialog).toHaveAccessibleDescription('customer.csv · 3 kolom')
    expect(entryDialog).toHaveTextContent('hanya nama kolom yang dikirim ke AI')
    expect(entryDialog).toHaveTextContent('kolom yang berpotensi mengidentifikasi seseorang')
    expect(entryDialog).toHaveTextContent('Jika memilih Tinjau manual, nama kolom tidak dikirim ke AI untuk pemeriksaan ini.')
    expect(entryDialog).not.toHaveTextContent(/deepseek/i)
    expect(usePipelineStore.getState().datasetProfile).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Periksa dengan AI' }))
    const dialog = await screen.findByRole('dialog', { name: 'Pilih kolom yang akan dihapus' })
    expect(dialog).toHaveAccessibleDescription('customer.csv · 3 kolom')
    expect(within(dialog).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      'Hapus', 'Nama kolom', 'Label', 'Tinjau Privasi',
    ])
    const email = screen.getByRole('checkbox', { name: /Hapus email/ })
    expect(email).toBeChecked()
    const emailRow = screen.getByRole('row', { name: /Hapus email/ })
    const cells = within(emailRow).getAllByRole('cell')
    expect(within(cells[2]).getByText('Kontak')).toHaveClass('border-error/20')
    expect(cells[3]).toHaveTextContent('Alamat email')
    const label = screen.getByRole('checkbox', { name: /Hapus label/ })
    expect(label).not.toBeChecked()
    fireEvent.click(label)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Gunakan 1 kolom' })))
    expect(invokeMock).toHaveBeenCalledWith('cmd_review_dataset_columns', { path, fingerprint: header.fingerprint, provider: 'deepseek' })
    expect(invokeMock).toHaveBeenCalledWith('cmd_upload_csv', { path, fingerprint: header.fingerprint, selected: [1] })
    expect(usePipelineStore.getState()).toMatchObject({
      csvPath: projectedPath, datasetProfile: profile, datasetAccessMode: 'reviewed_columns',
      pendingDatasetReview: null, isNewReviewedImport: true, exportedRevision: null,
    })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('restores exactly the AI exclusions after edits and after clearing', async () => {
    await startReview()
    fireEvent.click(screen.getByRole('button', { name: 'Periksa dengan AI' }))
    const email = await screen.findByRole('checkbox', { name: /Hapus email/ })
    const age = screen.getByRole('checkbox', { name: /Hapus age/ })
    expect(screen.getByRole('button', { name: 'Saran AI diterapkan' })).toBeDisabled()
    fireEvent.click(email)
    fireEvent.click(age)
    expect(screen.getByText('1 dihapus · 2 dipertahankan')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Pakai saran AI' }))
    expect(email).toBeChecked()
    expect(age).not.toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Bersihkan centang' }))
    expect(email).not.toBeChecked()
    expect(screen.getByText('0 dihapus · 3 dipertahankan')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Pakai saran AI' }))
    expect(email).toBeChecked()
    expect(age).not.toBeChecked()
    expect(screen.getByRole('button', { name: 'Saran AI diterapkan' })).toBeDisabled()
    expect(invokeMock.mock.calls.filter(([command]) => command === 'cmd_review_dataset_columns')).toHaveLength(1)
  })

  it('keeps all columns by default in manual review and blocks excluding every column', async () => {
    await startReview()
    fireEvent.click(screen.getByRole('button', { name: 'Tinjau manual' }))
    const checkboxes = screen.getAllByRole('checkbox')
    for (const checkbox of checkboxes) {
      expect(checkbox).not.toBeChecked()
      fireEvent.click(checkbox)
    }
    expect(screen.getByText('3 dihapus · 0 dipertahankan')).toBeVisible()
    expect(screen.getByText('Pertahankan minimal satu kolom.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Gunakan 0 kolom' })).toBeDisabled()
    expect(invokeMock.mock.calls).toEqual([['cmd_prepare_dataset_review', { path }]])
    fireEvent.click(screen.getByRole('button', { name: 'Bersihkan centang' }))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Gunakan 3 kolom' })))
    expect(invokeMock).toHaveBeenCalledWith('cmd_upload_csv', {
      path, fingerprint: header.fingerprint, selected: [0, 1, 2],
    })
  })

  it('cancel from manual review preserves the prior workspace without scanning', async () => {
    usePipelineStore.setState({ csvPath: projectedPath, datasetProfile: profile, datasetAccessMode: 'structure_only' })
    await startReview()
    fireEvent.click(screen.getByRole('button', { name: 'Tinjau manual' }))
    fireEvent.click(screen.getByRole('checkbox', { name: /Hapus age/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Batalkan impor' }))
    expect(invokeMock.mock.calls).toEqual([['cmd_prepare_dataset_review', { path }]])
    expect(usePipelineStore.getState()).toMatchObject({
      csvPath: projectedPath, datasetProfile: profile, datasetAccessMode: 'structure_only', pendingDatasetReview: null,
    })
  })

  it('allows manual review after an AI failure and retains selection after preparation fails', async () => {
    await startReview()
    invokeMock.mockRejectedValueOnce(new Error('scan failed'))
    fireEvent.click(screen.getByRole('button', { name: 'Periksa dengan AI' }))
    expect(await screen.findByText('Pemeriksaan AI gagal')).toBeVisible()
    const age = screen.getByRole('checkbox', { name: /Hapus age/ })
    expect(age).not.toBeChecked()
    fireEvent.click(age)
    invokeMock.mockRejectedValueOnce(new Error('CSV changed'))
    fireEvent.click(screen.getByRole('button', { name: 'Gunakan 2 kolom' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Pilihan dipertahankan')
    expect(screen.getByRole('checkbox', { name: /Hapus age/ })).toBeChecked()
    expect(usePipelineStore.getState().datasetProfile).toBeNull()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Coba simpan lagi' })))
    expect(invokeMock.mock.calls.filter(([command]) => command === 'cmd_upload_csv')).toEqual([
      ['cmd_upload_csv', { path, fingerprint: header.fingerprint, selected: [0, 2] }],
      ['cmd_upload_csv', { path, fingerprint: header.fingerprint, selected: [0, 2] }],
    ])
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
