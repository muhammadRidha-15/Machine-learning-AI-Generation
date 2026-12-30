import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PipelineOrchestrator } from './pipeline.service'
import type { PlannedStep, StepResult } from '../../types'
import type { PipelineStore } from '../../stores/pipeline/types'
import { tauriInvoke } from '../../shared/utils/tauri'
import { useNotificationStore } from '../notifications/stores/notificationStore'

vi.mock('../../shared/utils/tauri', () => ({ tauriInvoke: vi.fn() }))

const successResult: StepResult = {
  success: true,
  stdout: '',
  stderr: '',
  output_csv_path: null,
  new_profile: null,
  execution_time_ms: 0,
  generated_script: '',
  provider_used: 'system',
}

function makeStep(id: string, overrides: Partial<PlannedStep> = {}): PlannedStep {
  return {
    id,
    step_type: 'scaling',
    step_name: id,
    step_order: 0,
    reason: 'Test step',
    status: 'success',
    ...overrides,
  }
}

describe('PipelineOrchestrator.runStep automatic repair', () => {
  it.each([false, undefined, true])('uses backend permission %s, not provider label or script', async (allowed) => {
    const result = { ...successResult, success: false, provider_used: 'opaque',
      allow_automatic_repair: allowed, generated_script: 'SCRIPT_SENTINEL', stderr: 'SCRIPT_SENTINEL' }
    vi.mocked(tauriInvoke).mockResolvedValueOnce(result)
    const sendChat = vi.fn()
    const get = () => ({ plannedSteps: [makeStep('step')], sendChat,
      recordPersistedMutation: vi.fn() }) as unknown as PipelineStore

    expect(await PipelineOrchestrator.runStep('step', 'scaling', get, vi.fn())).toBe(result)
    if (allowed) {
      expect(sendChat).toHaveBeenCalledOnce()
      expect(sendChat).toHaveBeenCalledWith(expect.not.stringContaining('SCRIPT_SENTINEL'), 'step')
    } else {
      expect(sendChat).not.toHaveBeenCalled()
    }
  })
})

it('restores previous status and result without fake error or auto repair when runStep is cancelled', async () => {
  useNotificationStore.getState().clearAll()
  const previousResult = { ...successResult }
  const cancelled = {
    ...successResult,
    success: false,
    stderr: 'EXECUTION_CANCELLED: Step dibatalkan oleh pengguna.',
    error_code: 'EXECUTION_CANCELLED',
    allow_automatic_repair: true,
  }
  vi.mocked(tauriInvoke).mockResolvedValueOnce(cancelled)
  const sendChat = vi.fn()
  const state = {
    isApplyingAlgorithmChange: false,
    plannedSteps: [makeStep('step', { status: 'success', execution_result: previousResult, generated_script: 'old' })],
    recordPersistedMutation: vi.fn(),
    sendChat,
  } as unknown as PipelineStore
  const set = (update: any) => {
    Object.assign(state, typeof update === 'function' ? update(state) : update)
  }

  const result = await PipelineOrchestrator.runStep('step', 'scaling', () => state, set)

  expect(result).toBeNull()
  expect(state.plannedSteps[0]).toMatchObject({
    status: 'success',
    generated_script: 'old',
    execution_result: previousResult,
  })
  expect(state.error ?? null).toBeNull()
  expect(sendChat).not.toHaveBeenCalled()
  expect(useNotificationStore.getState().toasts).toHaveLength(1)
  expect(useNotificationStore.getState().toasts[0]).toMatchObject({ level: 'info', title: 'Proses dibatalkan' })
})

it('clears only downstream results after a single rerun, keeping scripts and skipped steps', async () => {
  const result = { ...successResult, downstream_invalidated: true }
  vi.mocked(tauriInvoke).mockResolvedValueOnce(result)
  const state = {
    plannedSteps: [
      makeStep('load', { step_order: 1, execution_result: successResult }),
      makeStep('encoding', { step_order: 2 }),
      makeStep('training', { step_order: 3, user_decision: 'approved', generated_script: 'model = None', execution_result: successResult }),
      makeStep('skipped', { step_order: 4, user_decision: 'skipped' }),
    ],
    recordPersistedMutation: vi.fn(),
  } as unknown as PipelineStore
  await PipelineOrchestrator.runStep('encoding', 'scaling', () => state, (update) => {
    Object.assign(state, typeof update === 'function' ? update(state) : update)
  })

  expect(tauriInvoke).toHaveBeenLastCalledWith('cmd_run_step', { stepId: 'encoding', stepType: 'scaling' })
  expect(state.plannedSteps[0].execution_result).toBe(successResult)
  expect(state.plannedSteps[1].execution_result).toBe(result)
  expect(state.plannedSteps[2]).toMatchObject({ status: 'pending', generated_script: 'model = None', execution_result: undefined, user_decision: undefined })
  expect(state.plannedSteps[3].user_decision).toBe('skipped')
})

it('blocks planning and training reruns when the active algorithm was removed', async () => {
  vi.mocked(tauriInvoke).mockClear()
  const set = vi.fn()
  const state = {
    isApplyingAlgorithmChange: false,
    algorithm: 'KNN',
    trainingMode: 'single',
    multiModelCandidates: [],
  } as unknown as PipelineStore

  await PipelineOrchestrator.planPipeline(['target'], 'objective', () => state, set)
  expect(tauriInvoke).not.toHaveBeenCalled()
  expect(set).toHaveBeenLastCalledWith({ error: expect.stringContaining('tidak lagi didukung') })

  set.mockClear()
  const result = await PipelineOrchestrator.runStep('train', 'training', () => state, set)
  expect(result).toBeNull()
  expect(tauriInvoke).not.toHaveBeenCalled()
  expect(set).toHaveBeenLastCalledWith({ error: expect.stringContaining('tidak lagi didukung') })
})

it('blocks legacy multi-mode training reruns when a candidate was removed', async () => {
  vi.mocked(tauriInvoke).mockClear()
  const set = vi.fn()
  const state = {
    isApplyingAlgorithmChange: false,
    algorithm: 'Random Forest',
    trainingMode: 'multi',
    multiModelCandidates: ['KNN', 'Random Forest'],
  } as unknown as PipelineStore

  const result = await PipelineOrchestrator.runStep('train', 'training', () => state, set)
  expect(result).toBeNull()
  expect(tauriInvoke).not.toHaveBeenCalled()
  expect(set).toHaveBeenLastCalledWith({ error: expect.stringContaining('KNN') })
  expect(set).toHaveBeenLastCalledWith({ error: expect.stringContaining('tidak lagi didukung') })
})

describe('PipelineOrchestrator.deleteStep', () => {
  it('deletes a failed step without resetting kernel when only upstream steps executed', async () => {
    vi.mocked(tauriInvoke).mockClear()
    vi.mocked(tauriInvoke).mockResolvedValueOnce(undefined)
    const state = {
      plannedSteps: [
        makeStep('load', { step_order: 0, status: 'success', execution_result: successResult }),
        makeStep('drop', { step_order: 1, status: 'failed', execution_result: { ...successResult, success: false } }),
        makeStep('scale', { step_order: 2, status: 'pending' }),
      ],
      steps: [],
      recordPersistedMutation: vi.fn(),
    } as unknown as PipelineStore

    await PipelineOrchestrator.deleteStep('drop', () => state, (update) => {
      Object.assign(state, typeof update === 'function' ? update(state) : update)
    })

    expect(tauriInvoke).toHaveBeenCalledTimes(1)
    expect(tauriInvoke).toHaveBeenCalledWith('cmd_delete_step', { stepId: 'drop' })
    expect(state.plannedSteps.map((s) => [s.id, s.step_order, s.status])).toEqual([
      ['load', 0, 'success'],
      ['scale', 1, 'pending'],
    ])
  })

  it('resets kernel and downstream executed steps after deleting an earlier step', async () => {
    vi.mocked(tauriInvoke).mockClear()
    vi.mocked(tauriInvoke).mockResolvedValue(undefined)
    const state = {
      plannedSteps: [
        makeStep('load', { step_order: 0, status: 'success', execution_result: successResult }),
        makeStep('drop', { step_order: 1, status: 'failed', execution_result: { ...successResult, success: false } }),
        makeStep('scale', { step_order: 2, status: 'success', execution_result: successResult }),
      ],
      steps: [],
      recordPersistedMutation: vi.fn(),
    } as unknown as PipelineStore

    await PipelineOrchestrator.deleteStep('drop', () => state, (update) => {
      Object.assign(state, typeof update === 'function' ? update(state) : update)
    })

    expect(tauriInvoke).toHaveBeenNthCalledWith(2, 'cmd_reset_session_kernel')
    expect(state.plannedSteps.map((s) => [s.id, s.step_order, s.status, s.execution_result])).toEqual([
      ['load', 0, 'success', successResult],
      ['scale', 1, 'pending', undefined],
    ])
  })
})

it('keeps UI and error state synced when runStep rejects in catch', async () => {
  vi.mocked(tauriInvoke).mockReset()
  vi.mocked(tauriInvoke).mockRejectedValueOnce(new Error('transport down'))
  const sendChat = vi.fn()
  const state = {
    plannedSteps: [makeStep('step', { status: 'pending' })],
    recordPersistedMutation: vi.fn(),
    sendChat,
    isLoading: false,
  } as unknown as PipelineStore
  const set = (update: any) => {
    Object.assign(state, typeof update === 'function' ? update(state) : update)
  }

  const result = await PipelineOrchestrator.runStep('step', 'scaling', () => state, set)

  expect(result).toBeNull()
  expect(state.plannedSteps[0].status).toBe('failed')
  expect(state.plannedSteps[0].execution_result).toMatchObject({ success: false, stderr: 'Error: transport down' })
  expect(state.error).toContain('transport down')
  expect(state.isLoading).toBe(false)
  expect(sendChat).not.toHaveBeenCalled()
})

describe('PipelineOrchestrator.rerunStepAndCascade', () => {
  beforeEach(() => {
    PipelineOrchestrator._abortController = null
  })

  it('runs downstream generated steps without execution results and skips steps with no code', async () => {
    const plannedSteps = [
      makeStep('start'),
      makeStep('generated-no-result', { generated_script: 'df = df.copy()' }),
      makeStep('result-only', {
        execution_result: { ...successResult, generated_script: 'df = df.copy()' },
      }),
      makeStep('empty'),
      makeStep('user-skipped', { generated_script: 'df = df.copy()', user_decision: 'skipped' }),
      makeStep('status-skipped', { generated_script: 'df = df.copy()', status: 'skipped' }),
    ]
    const runStep = vi.fn().mockResolvedValue(successResult)
    const get = () => ({ plannedSteps, runStep }) as unknown as PipelineStore
    const set = vi.fn()

    await PipelineOrchestrator.rerunStepAndCascade('start', get, set)

    expect(runStep.mock.calls.map(([id]) => id)).toEqual([
      'start',
      'generated-no-result',
      'result-only',
    ])
  })

  it('uses the latest planned steps after the starting step completes', async () => {
    const state: { plannedSteps: PlannedStep[] } = {
      plannedSteps: [makeStep('start'), makeStep('pending')],
    }
    const runStep = vi.fn(async (id: string) => {
      if (id === 'start') {
        state.plannedSteps = [
          state.plannedSteps[0],
          makeStep('generated-after-refresh', { generated_script: 'df = df.copy()' }),
        ]
      }
      return successResult
    })
    const get = () => ({ ...state, runStep }) as unknown as PipelineStore

    await PipelineOrchestrator.rerunStepAndCascade('start', get, vi.fn())

    expect(runStep.mock.calls.map(([id]) => id)).toEqual(['start', 'generated-after-refresh'])
  })
})
