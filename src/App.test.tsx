// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, act, screen, fireEvent, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { open, save } from '@tauri-apps/plugin-dialog'
import { invoke } from '@tauri-apps/api/core'
import { usePipelineStore } from './stores/pipeline'
import type { DatasetProfile, ObjectiveSpec } from './types'

// ── heavy Tauri / store mocks ───────────────────────────────────────────────
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(), save: vi.fn(), ask: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))

vi.mock('./features/projectPersistence/tauriCloseGuardAdapter', () => ({
  tauriCloseGuardAdapter: {
    listenForClose: () => () => undefined,
    listenForBackendClose: () => () => undefined,
  },
  tauriCloseGuardBackend: {},
}))

vi.mock('./features/pipeline/pipeline.service', () => ({ createInitialLoadStep: vi.fn(() => null) }))
vi.mock('./features/pipeline/components/PipelinePanel', () => ({ PipelinePanel: () => null }))
vi.mock('./features/pipeline/components/PipelineToolbar', () => ({ PipelineToolbar: () => null }))
vi.mock('./features/pipeline/components/full-edit/FullEditorView', () => ({ FullEditorView: () => null }))
vi.mock('./features/pipeline/components/ObjectiveChangeConfirmModal', () => ({ ObjectiveChangeConfirmModal: () => null }))
vi.mock('./features/objective', () => ({ ObjectiveInterview: () => <div>Objective Interview</div>, ObjectiveSpecCard: () => null }))
vi.mock('./features/chat/components/ChatPanel', () => ({ ChatPanel: () => <div>Panel Chat</div> }))
vi.mock('./features/settings', () => ({ SettingsModal: () => null }))
vi.mock('./features/ai-memory', () => ({ PromptPatchReviewModal: () => null }))
vi.mock('./features/library-manager', () => ({ LibraryManagerModal: () => null }))
vi.mock('./features/navbar', () => ({
  Navbar: ({ onToggleRightPanel, onNewFile, onOpenProject }: {
    onToggleRightPanel: () => void
    onNewFile: () => void
    onOpenProject: () => void
  }) => (
    <>
      <button onClick={onToggleRightPanel}>Toggle chat</button>
      <button onClick={onNewFile}>New File</button>
      <button onClick={onOpenProject}>Open Project</button>
    </>
  ),
}))
vi.mock('./features/workspace', () => ({
  ActivityBar: () => null,
  SidebarHeader: () => null,
  FilesView: () => null,
  DataPreviewView: () => null,
  GraphicView: () => null,
  PipelineOutline: () => null,
}))
vi.mock('./shared/hooks', () => ({
  useAIStatus: () => ({ status: 'connected', reconnect: vi.fn(), refresh: vi.fn() }),
  useResizablePanel: () => {
    const [showRight, setShowRight] = useState(true)
    return {
      leftW: 240, rightW: 320, showLeft: true, showRight, setShowRight,
      isDragging: false, containerRef: { current: null },
      onDividerMouseDown: () => () => undefined,
      resetPanels: vi.fn(), toggleLeftPanel: vi.fn(), toggleRightPanel: () => setShowRight((value) => !value),
    }
  },
  useTokenUsage: () => ({ tokenUsage: null, resetUsage: vi.fn() }),
}))
vi.mock('./shared/components/TokenBadge', () => ({ TokenBadge: () => null }))
vi.mock('./shared/constants', () => ({
  AI_STATUS_LABELS: { connected: 'Terhubung', disconnected: 'Terputus', reconnecting: 'Menghubungkan...', checking: 'Memeriksa...' },
}))
vi.mock('./App.styles', () => ({
  appStyles: {
    header: {},
    logo: { container: {}, icon: {} },
    divider: { base: {}, left: {}, right: {} },
    statusButton: () => ({}),
    statusDot: () => ({}),
    statusLabel: () => ({}),
  },
}))

import App from './App'

const profile: DatasetProfile = {
  shape: [2, 1], columns: ['age'], dtypes: { age: 'int64' },
  missing_values: { age: 0 }, missing_ratio: { age: 0 }, numeric_cols: ['age'],
  categorical_cols: [], text_cols: [], unique_counts: { age: 2 }, sample: [{ age: 20 }],
  problem_type: 'classification', target_candidates: ['age'],
}

const csv = 'C:/data/input.csv'
const filtered = 'C:/app/projects/input.csv'
const project = 'C:/projects/project.mlflow'
const fingerprint = {
  fileSize: 1, modifiedAtMs: 1, fileIdentity: null, contentHash: 'a'.repeat(64), objectKind: 'regular-file',
}

beforeEach(() => {
  vi.resetAllMocks()
  usePipelineStore.setState(usePipelineStore.getInitialState(), true)
})

describe('App — Ctrl+S / Cmd+S shortcut', () => {
  beforeEach(() => {
    usePipelineStore.setState({ datasetProfile: profile })
    vi.mocked(save).mockResolvedValue(null)
  })

  it('calls requestSave on Ctrl+S and prevents default', async () => {
    render(<App />)
    const event = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true })
    await act(async () => { window.dispatchEvent(event) })
    expect(event.defaultPrevented).toBe(true)
    expect(save).toHaveBeenCalledOnce()
  })

  it('calls requestSave on Ctrl+S (uppercase S)', async () => {
    render(<App />)
    const event = new KeyboardEvent('keydown', { key: 'S', ctrlKey: true, bubbles: true, cancelable: true })
    await act(async () => { window.dispatchEvent(event) })
    expect(event.defaultPrevented).toBe(true)
    expect(save).toHaveBeenCalledOnce()
  })

  it('calls requestSave on Cmd+S (metaKey)', async () => {
    render(<App />)
    const event = new KeyboardEvent('keydown', { key: 's', metaKey: true, bubbles: true, cancelable: true })
    await act(async () => { window.dispatchEvent(event) })
    expect(event.defaultPrevented).toBe(true)
    expect(save).toHaveBeenCalledOnce()
  })

  it('does not call requestSave on plain S key', async () => {
    render(<App />)
    const event = new KeyboardEvent('keydown', { key: 's', bubbles: true, cancelable: true })
    await act(async () => { window.dispatchEvent(event) })
    expect(save).not.toHaveBeenCalled()
  })
})

describe('App — interview chat panel', () => {
  beforeEach(() => {
    usePipelineStore.setState({ datasetProfile: profile })
  })

  it('opens chat on spec creation and still allows the user to close it', () => {
    render(<App />)
    expect(screen.queryByText('Panel Chat')).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('Toggle chat'))
    act(() => usePipelineStore.setState({ objectiveSpec: {} as ObjectiveSpec }))
    expect(screen.getByText('Panel Chat')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Toggle chat'))
    expect(screen.queryByText('Panel Chat')).not.toBeInTheDocument()
  })
})

describe('App — first save after column review', () => {
  beforeEach(() => {
    vi.mocked(invoke).mockImplementation(async (command) => {
      switch (command) {
        case 'cmd_prepare_dataset_review': return { header: { columns: ['email', 'age'], fingerprint: 'file-version' }, provider: 'deepseek' }
        case 'cmd_upload_csv': return { csv_path: filtered, profile }
        case 'cmd_get_dataset_algorithms': return []
        case 'cmd_inspect_project_target': return { status: 'missing', displayPath: project }
        case 'cmd_export_project': return { status: 'exported', activePath: project, exportedFingerprint: fingerprint }
        default: throw new Error(`Unexpected command ${command}`)
      }
    })
  })

  it.each(['upload', 'New File'] as const)('prepares the selected columns before Save on %s and opens Interview only after export', async (entry) => {
    let finishProjection!: (dataset: { csv_path: string; profile: DatasetProfile }) => void
    let finishSave!: (path: string) => void
    render(<App />)
    if (entry === 'upload') {
      await act(() => usePipelineStore.getState().uploadCSV(csv))
    } else {
      vi.mocked(open).mockResolvedValueOnce(csv)
      fireEvent.click(screen.getByRole('button', { name: 'New File' }))
    }
    fireEvent.click(await screen.findByRole('button', { name: 'Tinjau manual' }))
    fireEvent.click(screen.getByRole('checkbox', { name: /Hapus email/ }))
    vi.mocked(invoke).mockImplementationOnce(() => new Promise((resolve) => { finishProjection = resolve }))
    vi.mocked(save).mockImplementationOnce(() => new Promise((resolve) => { finishSave = resolve }))
    fireEvent.click(screen.getByRole('button', { name: 'Gunakan 1 kolom' }))
    expect(invoke).toHaveBeenCalledWith('cmd_upload_csv', { path: csv, fingerprint: 'file-version', selected: [1] })
    expect(save).not.toHaveBeenCalled()
    expect(screen.queryByText('Objective Interview')).not.toBeInTheDocument()

    await act(async () => finishProjection({ csv_path: filtered, profile }))
    expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      filters: [{ name: 'MLFlow Project', extensions: ['mlflow'] }],
    }))
    expect(usePipelineStore.getState().csvPath).toBe(filtered)
    expect(screen.queryByText('Objective Interview')).not.toBeInTheDocument()
    expect(screen.queryByText('Panel Chat')).not.toBeInTheDocument()
    fireEvent.keyDown(window, { key: 's', ctrlKey: true })
    expect(save).toHaveBeenCalledOnce()

    await act(async () => finishSave(project))
    expect(await screen.findByText('Objective Interview')).toBeVisible()
    expect(invoke).toHaveBeenCalledWith('cmd_export_project', { destinationPath: project, approvedTargetToken: undefined })
    expect(vi.mocked(invoke).mock.calls.filter(([command]) => command === 'cmd_inspect_project_target')).toHaveLength(1)
  })

  it.each(['cancelled', 'failed'] as const)('keeps Interview gated after a %s Save and offers retry', async (outcome) => {
    let failFirstExport = outcome === 'failed'
    vi.mocked(save).mockResolvedValueOnce(outcome === 'cancelled' ? null : project)
    vi.mocked(save).mockResolvedValueOnce(project)
    const invokeCommand = vi.mocked(invoke).getMockImplementation()!
    vi.mocked(invoke).mockImplementation(async (command, args) => {
      if (failFirstExport && command === 'cmd_export_project') {
        failFirstExport = false
        throw new Error('Disk penuh')
      }
      return invokeCommand(command, args)
    })
    render(<App />)
    await act(() => usePipelineStore.getState().uploadCSV(csv))
    fireEvent.click(screen.getByRole('button', { name: 'Tinjau manual' }))
    fireEvent.click(screen.getByRole('button', { name: 'Gunakan 2 kolom' }))
    if (outcome === 'failed') {
      expect(await screen.findByRole('alert')).toHaveTextContent('Disk penuh')
      fireEvent.click(screen.getByRole('button', { name: 'Tutup' }))
    }
    const retry = await screen.findByRole('button', { name: 'Simpan proyek' })
    expect(screen.queryByText('Objective Interview')).not.toBeInTheDocument()
    expect(vi.mocked(invoke).mock.calls.map(([command]) => command)).toEqual([
      'cmd_prepare_dataset_review', 'cmd_upload_csv', 'cmd_get_dataset_algorithms',
      ...(outcome === 'failed' ? ['cmd_inspect_project_target', 'cmd_export_project'] : []),
    ])
    fireEvent.click(retry)
    expect(await screen.findByText('Objective Interview')).toBeVisible()
    expect(save).toHaveBeenCalledTimes(2)
    expect(vi.mocked(invoke).mock.calls.filter(([command]) => command === 'cmd_upload_csv')).toHaveLength(1)
  })

  it('uses the existing filename conflict dialog and exports to the name picked in Save As', async () => {
    const alternatePath = 'C:/projects/reviewed.mlflow'
    vi.mocked(save).mockResolvedValueOnce(project).mockResolvedValueOnce(alternatePath)
    const invokeCommand = vi.mocked(invoke).getMockImplementation()!
    vi.mocked(invoke).mockImplementation(async (command, args) => {
      const destinationPath = args && 'destinationPath' in args ? args.destinationPath : undefined
      if (command === 'cmd_inspect_project_target' && destinationPath === project) {
        return { status: 'conflict', displayPath: project, fingerprint, approvalToken: 'replace-token' }
      }
      if (command === 'cmd_export_project') {
        return { status: 'exported', activePath: destinationPath, exportedFingerprint: fingerprint }
      }
      return invokeCommand(command, args)
    })
    render(<App />)
    await act(() => usePipelineStore.getState().uploadCSV(csv))
    fireEvent.click(screen.getByRole('button', { name: 'Tinjau manual' }))
    fireEvent.click(screen.getByRole('button', { name: 'Gunakan 2 kolom' }))
    expect(await screen.findByRole('alertdialog', { name: 'File proyek sudah ada' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Ganti file' })).toBeVisible()
    expect(screen.queryByText('Objective Interview')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Simpan sebagai/ }))
    expect(await screen.findByText('Objective Interview')).toBeVisible()
    expect(invoke).toHaveBeenCalledWith('cmd_export_project', { destinationPath: alternatePath, approvedTargetToken: undefined })
    expect(usePipelineStore.getState().activePath).toBe(alternatePath)
  })

  it.each(['reviewed_columns', 'structure_only'] as const)('restores %s projects without requiring another first Save', async (mode) => {
    vi.mocked(open).mockResolvedValueOnce(project)
    vi.mocked(invoke).mockImplementation(async (command) => {
      switch (command) {
        case 'cmd_import_project': return { sessionId: 'restored', validation: { activeSchemaVersion: 1, requiresResave: true } }
        case 'cmd_inspect_project_target': return { status: 'missing', displayPath: project }
        case 'cmd_load_session': return {
          session_id: 'restored', dataset_name: 'input.csv', dataset_path: filtered,
          dataset_profile: profile, dataset_access_mode: mode, planned_steps: [],
        }
        default: throw new Error(`Unexpected command ${command}`)
      }
    })
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Open Project' }))
    await waitFor(() => expect(usePipelineStore.getState().activePath).toBe(project))
    expect(await screen.findByText('Objective Interview')).toBeVisible()
    expect(save).not.toHaveBeenCalled()
  })
})
