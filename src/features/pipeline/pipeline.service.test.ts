import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PipelineOrchestrator } from './pipeline.service'
import type { PlannedStep, StepResult } from '../../types'
import type { PipelineStore } from '../../stores/pipeline/types'
import { tauriInvoke } from '../../shared/utils/tauri'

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
