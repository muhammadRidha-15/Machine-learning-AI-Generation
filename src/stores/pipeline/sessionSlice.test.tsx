import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockTauriInvoke = vi.fn()
vi.mock('../../shared/utils/tauri', () => ({
  tauriInvoke: (...args: unknown[]) => mockTauriInvoke(...args),
}))

import { usePipelineStore } from './index'

describe('sessionSlice chat restore', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    usePipelineStore.setState({
      chatHistory: [],
      plannedSteps: [],
      isLoading: false,
      isPlanningPreview: false,
      isApplyingAlgorithmChange: false,
      error: null,
      currentSession: null,
    })
  })

  it('preserves related_step_id from restored chat history', async () => {
    mockTauriInvoke.mockResolvedValue({
      session_id: 'ses-1',
      dataset_name: 'data.csv',
      dataset_path: null,
      algorithm: null,
      dataset_profile: null,
      dataset_access_mode: null,
      objective: null,
      planned_steps: [
        {
          id: 'step-1',
          step_type: 'preprocessing',
          step_name: 'Preprocessing',
          step_order: 1,
          reason: 'Restored',
          status: 'pending',
          render_mode: 'template',
        },
      ],
      chat_history: [
        {
          id: 11,
          session_id: 'ses-1',
          created_at: '2026-12-19T10:00:00.000Z',
          role: 'assistant',
          content: 'Saran perbaikan',
          related_step_id: 'step-1',
          provider_used: 'deepseek',
        },
        {
          id: 12,
          session_id: 'ses-1',
          created_at: '2026-12-19T10:01:00.000Z',
          role: 'user',
          content: 'Terima kasih',
          related_step_id: null,
          provider_used: null,
        },
      ],
    })

    const ok = await usePipelineStore.getState().loadSession('ses-1')

    expect(ok).toBe(true)
    expect(usePipelineStore.getState().plannedSteps[0].render_mode).toBe('template')
    const history = usePipelineStore.getState().chatHistory
    expect(history).toHaveLength(2)
    expect(history[0]).toMatchObject({
      role: 'assistant',
      content: 'Saran perbaikan',
      related_step_id: 'step-1',
    })
    expect(history[1]).toMatchObject({
      role: 'user',
      content: 'Terima kasih',
      related_step_id: null,
    })
  })
})
