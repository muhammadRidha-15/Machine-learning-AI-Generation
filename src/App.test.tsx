// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, act, screen, fireEvent } from '@testing-library/react'
import { useState } from 'react'

// ── heavy Tauri / store mocks ───────────────────────────────────────────────
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(), save: vi.fn(), ask: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))

const mockRequestSave = vi.hoisted(() => vi.fn().mockResolvedValue({ status: 'exported' }))
const mockRequestSaveAs = vi.hoisted(() => vi.fn().mockResolvedValue({ status: 'exported' }))
const mockRequestOpen = vi.hoisted(() => vi.fn().mockResolvedValue({ status: 'imported' }))

vi.mock('./features/projectPersistence', () => ({
  useProjectFileManagement: () => ({
    dirty: false,
    autoSave: { enabled: false, runtime: { status: 'idle' } },
    requestSave: mockRequestSave,
    requestSaveAs: mockRequestSaveAs,
    requestOpen: mockRequestOpen,
    setAutoSaveEnabled: vi.fn(),
    retryAutoSave: vi.fn(),
    dialogs: null,
  }),
}))

const storeStateMock = vi.hoisted(() => ({
  datasetProfile: null as object | null,
  plannedSteps: [] as unknown[],
  interviewPhase: 'idle',
  objectiveSpec: null as object | null,
  csvPath: null as string | null,
  secondaryFiles: [],
  interpretObjective: vi.fn(),
  resetPipeline: vi.fn(),
  uploadCSV: vi.fn(),
  activePath: null as string | null,
  dirty: false,
  projectGeneration: 0,
  revision: 0,
}))

vi.mock('./stores/pipeline', () => {
  const store = Object.assign(
    (selector: (s: typeof storeStateMock) => unknown) => selector(storeStateMock),
    {
      getState: () => storeStateMock,
      subscribe: () => () => undefined,
    },
  )
  return { usePipelineStore: store }
})

vi.mock('./features/pipeline/pipeline.service', () => ({ createInitialLoadStep: vi.fn(() => null) }))
vi.mock('./features/pipeline/components/PipelinePanel', () => ({ PipelinePanel: () => null }))
vi.mock('./features/pipeline/components/PipelineToolbar', () => ({ PipelineToolbar: () => null }))
vi.mock('./features/pipeline/components/full-edit/FullEditorView', () => ({ FullEditorView: () => null }))
vi.mock('./features/pipeline/components/ObjectiveChangeConfirmModal', () => ({ ObjectiveChangeConfirmModal: () => null }))
vi.mock('./features/objective', () => ({ ObjectiveInterview: () => null, ObjectiveSpecCard: () => null }))
vi.mock('./features/chat/components/ChatPanel', () => ({ ChatPanel: () => <div>Panel Chat</div> }))
vi.mock('./features/settings', () => ({ SettingsModal: () => null }))
vi.mock('./features/ai-memory', () => ({ PromptPatchReviewModal: () => null }))
vi.mock('./features/library-manager', () => ({ LibraryManagerModal: () => null }))
vi.mock('./features/navbar', () => ({ Navbar: ({ onToggleRightPanel }: { onToggleRightPanel: () => void }) => <button onClick={onToggleRightPanel}>Toggle chat</button> }))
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

describe('App — Ctrl+S / Cmd+S shortcut', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRequestSave.mockResolvedValue({ status: 'exported' })
  })

  it('calls requestSave on Ctrl+S and prevents default', async () => {
    render(<App />)
    const event = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true })
    await act(async () => { window.dispatchEvent(event) })
    expect(event.defaultPrevented).toBe(true)
    expect(mockRequestSave).toHaveBeenCalledOnce()
  })

  it('calls requestSave on Ctrl+S (uppercase S)', async () => {
    render(<App />)
    const event = new KeyboardEvent('keydown', { key: 'S', ctrlKey: true, bubbles: true, cancelable: true })
    await act(async () => { window.dispatchEvent(event) })
    expect(event.defaultPrevented).toBe(true)
    expect(mockRequestSave).toHaveBeenCalledOnce()
  })

  it('calls requestSave on Cmd+S (metaKey)', async () => {
    render(<App />)
    const event = new KeyboardEvent('keydown', { key: 's', metaKey: true, bubbles: true, cancelable: true })
    await act(async () => { window.dispatchEvent(event) })
    expect(event.defaultPrevented).toBe(true)
    expect(mockRequestSave).toHaveBeenCalledOnce()
  })

  it('does not call requestSave on plain S key', async () => {
    render(<App />)
    const event = new KeyboardEvent('keydown', { key: 's', bubbles: true, cancelable: true })
    await act(async () => { window.dispatchEvent(event) })
    expect(mockRequestSave).not.toHaveBeenCalled()
  })
})

describe('App ? interview chat panel', () => {
  beforeEach(() => {
    storeStateMock.datasetProfile = {}
    storeStateMock.interviewPhase = 'interview'
    storeStateMock.objectiveSpec = null
    storeStateMock.plannedSteps = []
  })

  it('opens chat on spec creation and still allows the user to close it', () => {
    const { rerender } = render(<App />)
    expect(screen.queryByText('Panel Chat')).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('Toggle chat'))
    storeStateMock.objectiveSpec = {}
    rerender(<App />)
    expect(screen.getByText('Panel Chat')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Toggle chat'))
    expect(screen.queryByText('Panel Chat')).not.toBeInTheDocument()
    storeStateMock.datasetProfile = null
    storeStateMock.interviewPhase = 'idle'
    storeStateMock.objectiveSpec = null
  })
})
