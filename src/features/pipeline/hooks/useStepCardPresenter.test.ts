// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import type { PlannedStep, RegenerateResult } from '../../../types'

// Mock Tauri event and dialog
const eventListeners: Record<string, ((event: any) => void)[]> = {}
vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn((eventName: string, handler: (event: any) => void) => {
    if (!eventListeners[eventName]) {
      eventListeners[eventName] = []
    }
    eventListeners[eventName].push(handler)
    return Promise.resolve(() => {
      eventListeners[eventName] = eventListeners[eventName].filter((h) => h !== handler)
    })
  }),
}))

vi.mock('@tauri-apps/plugin-dialog', () => ({
  save: vi.fn(),
}))

const mockTauriInvoke = vi.fn()
vi.mock('../../../shared/utils/tauri', () => ({
  tauriInvoke: (...args: unknown[]) => mockTauriInvoke(...args),
}))

import { usePipelineStore } from '../../../stores/pipeline'
import { useStepCardPresenter } from './useStepCardPresenter'

describe('useStepCardPresenter - TASK-145 Connect to StepSlice regeneration state', () => {
  const sampleStep: PlannedStep = {
    id: 'step-1',
    step_type: 'scaling',
    step_name: 'Feature Scaling',
    step_order: 1,
    status: 'pending',
    reason: 'Scale numerical features using StandardScaler',
    recommended_technique: 'StandardScaler',
    generated_script: 'import pandas as pd\n# step 1 script',
    parameters: [
      {
        key: 'with_mean',
        label: 'With Mean',
        description: 'Center data before scaling',
        param_type: 'boolean',
        value: true,
        default: true,
      },
    ],
  }

  const mockRegenerateStep = vi.fn()
  const mockRunStep = vi.fn()
  const mockResetSessionKernel = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    for (const key of Object.keys(eventListeners)) {
      delete eventListeners[key]
    }

    usePipelineStore.setState({
      regeneratingStepIds: [],
      regenerateStep: mockRegenerateStep,
      runStep: mockRunStep,
      resetSessionKernel: mockResetSessionKernel,
      isLoading: false,
    } as any)
  })

  it('initializes with isRegenerating false when regeneratingStepIds is empty', () => {
    const { result } = renderHook(() =>
      useStepCardPresenter({ step: sampleStep })
    )

    expect(result.current.isRegenerating).toBe(false)
    expect(result.current.isInputLocked).toBe(false)
    expect(result.current.isParameterApplying).toBe(false)
  })

  it('derives regeneration state and parameter-apply loading state from regeneratingStepIds.has(step.id)', () => {
    usePipelineStore.setState({
      regeneratingStepIds: ['step-1'],
    })

    const { result } = renderHook(() =>
      useStepCardPresenter({ step: sampleStep })
    )

    expect(result.current.isRegenerating).toBe(true)
    expect(result.current.isParameterApplying).toBe(true)
    expect(result.current.isInputLocked).toBe(true)
  })

  it('ignores other steps in regeneratingStepIds and keeps isRegenerating false', () => {
    usePipelineStore.setState({
      regeneratingStepIds: ['step-99', 'step-42'],
    })

    const { result } = renderHook(() =>
      useStepCardPresenter({ step: sampleStep })
    )

    expect(result.current.isRegenerating).toBe(false)
    expect(result.current.isParameterApplying).toBe(false)
    expect(result.current.isInputLocked).toBe(false)
  })

  it('performs lookup using regeneratingStepIds.has', () => {
    const hasSpy = vi.fn().mockImplementation((id: string) => id === 'step-1')
    usePipelineStore.setState({
      regeneratingStepIds: { has: hasSpy } as any,
    })

    const { result } = renderHook(() =>
      useStepCardPresenter({ step: sampleStep })
    )

    expect(hasSpy).toHaveBeenCalledWith('step-1')
    expect(result.current.isRegenerating).toBe(true)
    expect(result.current.isParameterApplying).toBe(true)
  })

  it('locks inputs and prevents handleApplyParameters during active regeneration', async () => {
    usePipelineStore.setState({
      regeneratingStepIds: ['step-1'],
    })

    const { result } = renderHook(() =>
      useStepCardPresenter({ step: sampleStep })
    )

    expect(result.current.isInputLocked).toBe(true)

    await act(async () => {
      await result.current.handleApplyParameters({ with_mean: false })
    })

    expect(mockRegenerateStep).not.toHaveBeenCalled()
  })

  it('locks inputs and prevents handleConfirmTechniqueChange during active regeneration', async () => {
    usePipelineStore.setState({
      regeneratingStepIds: ['step-1'],
    })

    const { result } = renderHook(() =>
      useStepCardPresenter({ step: sampleStep })
    )

    act(() => {
      result.current.setPendingTechnique('RobustScaler')
    })

    await act(async () => {
      await result.current.handleConfirmTechniqueChange()
    })

    expect(mockRegenerateStep).not.toHaveBeenCalled()
  })

  it('locks inputs when locked prop is true', () => {
    const { result } = renderHook(() =>
      useStepCardPresenter({ step: sampleStep, locked: true })
    )

    expect(result.current.isInputLocked).toBe(true)
  })

  it('calls regenerateStep with undefined instruction on handleApplyParameters', async () => {
    const expectedRegResult: RegenerateResult = {
      step_id: 'step-1',
      script: 'updated script from params',
      provider_used: 'openai',
      parameters: [
        {
          key: 'with_mean',
          label: 'With Mean',
          description: 'Center data before scaling',
          param_type: 'boolean',
          value: false,
          default: true,
        },
      ],
    }
    mockRegenerateStep.mockResolvedValueOnce(expectedRegResult)

    const { result } = renderHook(() =>
      useStepCardPresenter({ step: sampleStep })
    )

    await act(async () => {
      await result.current.handleApplyParameters({ with_mean: false })
    })

    expect(mockRegenerateStep).toHaveBeenCalledWith(
      'step-1',
      'scaling',
      'StandardScaler',
      undefined,
      { with_mean: false }
    )
    expect(result.current.parameters).toEqual(expectedRegResult.parameters)
  })

  it('preserves existing step:script_ready step_id guard', () => {
    const { result } = renderHook(() =>
      useStepCardPresenter({ step: sampleStep })
    )

    const readyHandlers = eventListeners['step:script_ready'] ?? []
    expect(readyHandlers.length).toBeGreaterThan(0)

    // Trigger event for different step ID -> should be ignored
    act(() => {
      readyHandlers[0]({
        payload: {
          step_id: 'other-step-999',
          script: 'ignored script',
        },
      })
    })
    expect(result.current.script).toBe(sampleStep.generated_script)

    // Trigger event for matching step ID -> should update script
    act(() => {
      readyHandlers[0]({
        payload: {
          step_id: 'step-1',
          script: 'new ready script',
        },
      })
    })
    expect(result.current.script).toBe('new ready script')
  })

  it('preserves existing step:regenerated step_id guard', () => {
    const { result } = renderHook(() =>
      useStepCardPresenter({ step: sampleStep })
    )

    const regeneratedHandlers = eventListeners['step:regenerated'] ?? []
    expect(regeneratedHandlers.length).toBeGreaterThan(0)

    // Trigger event for different step ID -> should be ignored
    act(() => {
      regeneratedHandlers[0]({
        payload: {
          step_id: 'different-step',
          script: 'ignored script',
          parameters: [],
        },
      })
    })
    expect(result.current.script).toBe(sampleStep.generated_script)

    // Trigger event for matching step ID -> should update script and reset result
    act(() => {
      regeneratedHandlers[0]({
        payload: {
          step_id: 'step-1',
          script: 'new regenerated script',
          parameters: [
            {
              key: 'with_mean',
              label: 'With Mean',
              description: 'Center data before scaling',
              param_type: 'boolean',
              value: false,
              default: true,
            },
          ],
        },
      })
    })
    expect(result.current.script).toBe('new regenerated script')
    expect(result.current.result).toBeNull()
    expect(result.current.decided).toBe(false)
  })

  it('locks the StepCard execution action while a run is pending and keeps rich output', async () => {
    let resolveRun: (value: any) => void = () => {}
    mockRunStep.mockImplementationOnce(() => new Promise((resolve) => {
      resolveRun = resolve
    }))
    const { result } = renderHook(() =>
      useStepCardPresenter({ step: sampleStep })
    )

    let runPromise: Promise<void>
    act(() => {
      runPromise = result.current.handleRun()
    })
    expect(result.current.running).toBe(true)

    await act(async () => {
      resolveRun({
        success: true,
        stdout: 'completed',
        stderr: '',
        output_csv_path: null,
        new_profile: null,
        execution_time_ms: 12,
        generated_script: sampleStep.generated_script,
        provider_used: 'system',
        execution_output: {
          preview: 'feature  target',
          displays: [{ mime_type: 'text/plain', data: 'table preview', is_base64: false }],
          error: null,
          diagnostics: { execution_count: 1, states: ['busy', 'idle'], discarded_display_count: 0, truncated: false },
        },
      })
      await runPromise!
    })

    expect(mockRunStep).toHaveBeenCalledWith('step-1', 'scaling')
    expect(result.current.running).toBe(false)
    expect(result.current.result?.execution_output?.displays[0].data).toBe('table preview')
  })

  it('retries a structured execution failure and replaces it with the retry result', async () => {
    mockRunStep
      .mockResolvedValueOnce({ success: false, stdout: '', stderr: 'kernel timeout', output_csv_path: null, new_profile: null, execution_time_ms: 1, generated_script: '', provider_used: 'system', error_code: 'EXECUTION_TIMEOUT', recovery_action: 'retry' })
      .mockResolvedValueOnce({ success: true, stdout: 'recovered', stderr: '', output_csv_path: null, new_profile: null, execution_time_ms: 1, generated_script: '', provider_used: 'system' })
    const { result } = renderHook(() =>
      useStepCardPresenter({ step: sampleStep })
    )

    await act(async () => {
      await result.current.handleRun()
      await result.current.handleRerun()
    })

    expect(mockRunStep).toHaveBeenCalledTimes(2)
    expect(result.current.result?.success).toBe(true)
    expect(result.current.result?.stdout).toBe('recovered')
  })

  it('clears the visible result only after a successful session reset', async () => {
    mockResetSessionKernel.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    const stepWithResult: PlannedStep = {
      ...sampleStep,
      execution_result: {
        success: false,
        stdout: '',
        stderr: 'retryable failure',
        output_csv_path: null,
        new_profile: null,
        execution_time_ms: 1,
        generated_script: '',
        provider_used: 'system',
      },
    }
    const { result } = renderHook(() =>
      useStepCardPresenter({ step: stepWithResult })
    )

    await act(async () => {
      await result.current.handleResetSession()
    })
    expect(result.current.result?.stderr).toBe('retryable failure')

    await act(async () => {
      await result.current.handleResetSession()
    })
    expect(mockResetSessionKernel).toHaveBeenCalledTimes(2)
    expect(result.current.result).toBeNull()
  })
})
