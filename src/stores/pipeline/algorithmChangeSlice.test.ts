import { beforeEach, describe, expect, it, vi } from 'vitest'
import { usePipelineStore } from './index'
import { tauriInvoke } from '../../shared/utils/tauri'

vi.mock('../../shared/utils/tauri', () => ({ tauriInvoke: vi.fn() }))
beforeEach(() => { usePipelineStore.setState(usePipelineStore.getInitialState(), true); vi.mocked(tauriInvoke).mockReset() })
describe('stale algorithm responses', () => {
  it('does not overwrite a replacement workspace or release its loading state', async () => {
    let resolve!: (value: unknown) => void
    vi.mocked(tauriInvoke).mockImplementationOnce(() => new Promise(r => { resolve = r }))
    const request = usePipelineStore.getState().applyAlgorithmDraft({ objective_text: '', problem_type: 'classification', target_column: 'y', algorithm: 'XGBoost' }, { session_id: 'old', fingerprint: 'old', training_started: false }, false)
    usePipelineStore.getState().beginNewProject()
    usePipelineStore.setState({ algorithm: 'New workspace', isLoading: true })
    resolve({ spec: {}, steps: [], profile: null, reset_required: true })
    await expect(request).rejects.toThrow('Workspace berubah')
    expect(usePipelineStore.getState().algorithm).toBe('New workspace')
    expect(usePipelineStore.getState().isLoading).toBe(true)
  })
  it('ignores recommendations arriving after a new objective became active', async () => {
    let resolve!: (value: unknown) => void
    vi.mocked(tauriInvoke).mockImplementationOnce(() => new Promise(r => { resolve = r }))
    usePipelineStore.setState({ goalMode: 'specific', datasetProfile: { problem_type: 'classification' } as never })
    const pending = usePipelineStore.getState().recommendAlgorithm()
    usePipelineStore.setState({ objectiveSpec: { objective_text: '', problem_type: 'classification', target_column: 'y', algorithm: 'XGBoost' }, algorithm: 'XGBoost' })
    resolve({ algorithm: 'Random Forest' })
    await pending
    expect(usePipelineStore.getState().algorithm).toBe('XGBoost')
  })
})
