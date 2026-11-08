// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { ProjectTargetInspection } from '../../../stores/pipeline/projectPersistence.types'
import { ProjectFileDialogs } from './ProjectFileDialogs'
import { ProjectFileDialogController } from '../projectFileDialogController'

const supportedConflict: ProjectTargetInspection = {
  status: 'conflict',
  displayPath: 'C:/work/project.mlflow',
  fingerprint: { fileSize: 1, modifiedAtMs: 2, fileIdentity: 'file', contentHash: 'hash', objectKind: 'regular-file' },
  approvalToken: 'opaque-token',
}

describe('ProjectFileDialogs', () => {
  it('offers overwrite only for a safely replaceable target and restores focus after cancel', async () => {
    const controller = new ProjectFileDialogController()
    const opener = document.createElement('button')
    opener.textContent = 'Save project'
    document.body.appendChild(opener)
    opener.focus()
    render(<ProjectFileDialogs controller={controller} />)

    let result: Promise<string>
    await act(async () => {
      result = controller.dialogs.resolveTargetInspection(supportedConflict)
    })
    expect(await screen.findByRole('alertdialog', { name: /file proyek sudah ada/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /ganti file/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /simpan sebagai/i })).toHaveFocus()
    expect(screen.queryByRole('button', { name: /reload from disk/i })).not.toBeInTheDocument()
    expect(screen.getByText('project.mlflow')).toBeInTheDocument()
    expect(screen.getByText('C:/work/')).toBeInTheDocument()
    expect(screen.getByText('Mengganti file akan menimpa isinya.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /^batal$/i }))
    await expect(result!).resolves.toBe('cancel')
    expect(opener).toHaveFocus()
    opener.remove()
  })

  it('keeps Save As available but hides overwrite when the backend cannot replace safely', async () => {
    const controller = new ProjectFileDialogController()
    render(<ProjectFileDialogs controller={controller} />)
    let result: Promise<string>
    await act(async () => {
      result = controller.dialogs.resolveTargetInspection({
        status: 'overwrite-unsupported',
        displayPath: 'C:/work/project.mlflow',
        reason: 'overwrite-unsupported',
      })
    })

    expect(await screen.findByRole('button', { name: /simpan sebagai/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /reload from disk/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /ganti file/i })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /simpan sebagai/i }))
    await expect(result!).resolves.toBe('save-as')
  })

  it('retains the dirty decision dialog after a save failure', async () => {
    const controller = new ProjectFileDialogController()
    const onSave = vi.fn().mockResolvedValue(false)
    render(<ProjectFileDialogs controller={controller} onSaveDirty={onSave} />)
    act(() => controller.openDirtyDialog('open-project'))

    fireEvent.click(await screen.findByRole('button', { name: /^simpan$/i }))
    await act(async () => undefined)

    expect(onSave).toHaveBeenCalledOnce()
    expect(screen.getByRole('alertdialog', { name: /perubahan belum disimpan/i })).toBeInTheDocument()
  })

  it('displays the open error dialog and closes it when dismissed', async () => {
    const controller = new ProjectFileDialogController()
    render(<ProjectFileDialogs controller={controller} />)
    act(() => controller.setOpenError('Format proyek tidak didukung'))

    expect(await screen.findByRole('alertdialog', { name: /gagal membuka proyek/i })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Format proyek tidak didukung')

    fireEvent.click(screen.getByRole('button', { name: /tutup/i }))
    expect(screen.queryByRole('alertdialog', { name: /gagal membuka proyek/i })).not.toBeInTheDocument()
  })
})
