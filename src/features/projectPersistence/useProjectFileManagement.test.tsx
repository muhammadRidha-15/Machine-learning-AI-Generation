// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, renderHook, act, screen, waitFor, cleanup } from '@testing-library/react'
import type { ProjectOperationResult } from './projectOperationQueue.types'

// ── minimal store mock ───────────────────────────────────────────────────────
const storeState = {
  dirty: false,
  revision: 0,
  activePath: null as string | null,
  datasetProfile: null as object | null,
  csvPath: null as string | null,
  currentSession: null as object | null,
  plannedSteps: [] as unknown[],
  projectGeneration: 0,
  exportedRevision: 0,
  activeFingerprint: null,
  activePathTrust: 'none' as const,
  persistedPayload: null,
  replaceActiveProject: vi.fn(),
  loadSession: vi.fn(),
  uploadCSV: vi.fn(),
  addSecondaryFile: vi.fn(),
  clearError: vi.fn(),
  isLoading: false,
  loadingMessage: null as string | null,
  error: null,
  createExportSnapshot: vi.fn().mockReturnValue({}),
  reconcileExportResult: vi.fn(),
  applyActivePathRevalidation: vi.fn(),
}

vi.mock('../../stores/pipeline', () => ({
  usePipelineStore: (selector?: (s: typeof storeState) => unknown) => {
    if (selector) return selector(storeState)
    return storeState
  },
}))
// also expose getState/subscribe for class consumers
const usePipelineStoreMock = await import('../../stores/pipeline')
;(usePipelineStoreMock.usePipelineStore as unknown as { getState: () => typeof storeState; subscribe: (fn: () => void) => () => void }).getState = () => storeState
;(usePipelineStoreMock.usePipelineStore as unknown as { getState: () => typeof storeState; subscribe: (fn: () => void) => () => void }).subscribe = () => () => undefined

// ── mock runtime (injected via spy on ProjectPersistenceRuntime) ─────────────
const mockRuntimeRequest = vi.fn()
const mockAutoSave = { enabled: false, runtime: { status: 'idle' }, setEnabled: vi.fn(), retry: vi.fn(), dispose: vi.fn(), notifyProjectReplaced: vi.fn(), recordMutation: vi.fn() }

vi.mock('./projectPersistenceRuntime', () => ({
  ProjectPersistenceRuntime: vi.fn().mockImplementation(() => ({
    queue: {},
    autoSave: mockAutoSave,
    request: mockRuntimeRequest,
    dispose: vi.fn(),
  })),
}))

vi.mock('./tauriCloseGuardAdapter', () => ({
  tauriCloseGuardAdapter: {},
  tauriCloseGuardBackend: {},
}))

vi.mock('./closeGuardController', () => ({
  ProjectCloseGuardController: vi.fn().mockImplementation(() => ({
    attach: vi.fn(),
    dispose: vi.fn(),
    cancel: vi.fn(),
    save: vi.fn(),
    discard: vi.fn(),
  })),
}))

vi.mock('./components/ProjectFileDialogs', () => ({
  ProjectFileDialogs: () => null,
}))

const dragDrop = vi.hoisted(() => ({ listener: null as null | ((event: unknown) => void) }))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ onDragDropEvent: async (listener: (event: unknown) => void) => {
    dragDrop.listener = listener
    return () => { dragDrop.listener = null }
  } }),
}))

import { useProjectFileManagement } from './useProjectFileManagement'
import { CSVUploader } from '../upload/components/CSVUploader'

describe('useProjectFileManagement — save feedback', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    storeState.datasetProfile = { columns: [] }
    storeState.csvPath = '/data.csv'
    storeState.plannedSteps = []
    storeState.currentSession = null
    storeState.dirty = true
    storeState.activePath = '/project.mlflow'
  })

  const makeResult = (status: ProjectOperationResult['status'], error?: string): ProjectOperationResult =>
    ({ status, error })

  it('returns result on successful export', async () => {
    mockRuntimeRequest.mockResolvedValue(makeResult('exported'))
    const { result } = renderHook(() => useProjectFileManagement())
    let saveResult: ProjectOperationResult | undefined
    await act(async () => { saveResult = await result.current.requestSave() })
    expect(saveResult?.status).toBe('exported')
  })

  it.each(['save', 'discard'] as const)('preserves a dropped path after dirty %s', async (action) => {
    mockRuntimeRequest.mockResolvedValueOnce(makeResult('exported')).mockResolvedValue(makeResult('imported'))
    const { result } = renderHook(() => useProjectFileManagement())
    await act(async () => { await result.current.requestOpen('C:/dropped.mlflow') })
    expect(mockRuntimeRequest).not.toHaveBeenCalled()
    const dialogs = result.current.dialogs.props
    await act(async () => { await (action === 'save' ? dialogs.onSaveDirty() : dialogs.onDiscardDirty()) })
    expect(mockRuntimeRequest).toHaveBeenLastCalledWith({
      kind: 'open-project', sourcePath: 'C:/dropped.mlflow',
      ...(action === 'discard' ? { discardConfirmed: true } : {}),
    })
  })

  it('handles failed status without throwing', async () => {
    mockRuntimeRequest.mockResolvedValue(makeResult('failed', 'Disk penuh'))
    const { result } = renderHook(() => useProjectFileManagement())
    let saveResult: ProjectOperationResult | undefined
    await act(async () => { saveResult = await result.current.requestSave() })
    expect(saveResult?.status).toBe('failed')
  })

  it('handles blocked-target status without throwing', async () => {
    mockRuntimeRequest.mockResolvedValue(makeResult('blocked-target', 'File terkunci'))
    const { result } = renderHook(() => useProjectFileManagement())
    let saveResult: ProjectOperationResult | undefined
    await act(async () => { saveResult = await result.current.requestSave() })
    expect(saveResult?.status).toBe('blocked-target')
  })

  it('handles superseded status without throwing', async () => {
    mockRuntimeRequest.mockResolvedValue(makeResult('superseded'))
    const { result } = renderHook(() => useProjectFileManagement())
    let saveResult: ProjectOperationResult | undefined
    await act(async () => { saveResult = await result.current.requestSave() })
    expect(saveResult?.status).toBe('superseded')
  })

  it('returns superseded immediately when workspace is empty (no dataset, no session, no steps)', async () => {
    storeState.datasetProfile = null
    storeState.csvPath = null
    storeState.currentSession = null
    storeState.plannedSteps = []
    const { result } = renderHook(() => useProjectFileManagement())
    let saveResult: ProjectOperationResult | undefined
    await act(async () => { saveResult = await result.current.requestSave() })
    // runtime.request should NOT be called — empty workspace short-circuits
    expect(mockRuntimeRequest).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'manual-save' }))
    expect(saveResult?.status).toBe('superseded')
  })
})

describe('project dropzone integration', () => {
  it('opens a dropped project inside the dropzone and ignores unsupported and outside drops', async () => {
    storeState.datasetProfile = null
    storeState.isLoading = false
    const onOpenProject = vi.fn()
    const { container } = render(<CSVUploader onOpenProject={onOpenProject} />)
    const dropzone = container.querySelector('[class="w-full max-w-2xl mx-auto"] > div')!
    vi.spyOn(dropzone, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, right: 100, bottom: 100 } as DOMRect)
    await waitFor(() => expect(dragDrop.listener).not.toBeNull())
    const drop = (path: string, x: number) => act(() => dragDrop.listener?.({ payload: {
      type: 'drop', paths: [path], position: { x: x * window.devicePixelRatio, y: 10 * window.devicePixelRatio },
    } }))
    drop('ignored.mlflow', 200)
    drop('ignored.txt', 10)
    expect(onOpenProject).not.toHaveBeenCalled()
    drop('C:/project.MLFLOW', 10)
    expect(onOpenProject).toHaveBeenCalledWith('C:/project.MLFLOW')
    cleanup()
  })

  it('displays the dynamic import message', () => {
    storeState.isLoading = true
    storeState.loadingMessage = 'Membuka & memulihkan proyek...'
    render(<CSVUploader />)
    expect(screen.getByText('Membuka & memulihkan proyek...')).toBeInTheDocument()
    cleanup()
    storeState.isLoading = false
    storeState.loadingMessage = null
  })
})
