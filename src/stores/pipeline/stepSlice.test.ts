import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { PlannedStep, RegenerateResult } from '../../types'
import { initialWorkspaceState } from './datasetSlice'

const mockTauriInvoke = vi.fn()
vi.mock('../../shared/utils/tauri', () => ({
  tauriInvoke: (...args: unknown[]) => mockTauriInvoke(...args),
}))

import { usePipelineStore } from './index'
import { useNotificationStore } from '../../features/notifications'
import { createChatSlice } from './chatSlice'

describe('StepSlice Regeneration State (TASK-143)', () => {
  const initialPlannedStep1: PlannedStep = {
    id: 'step-1',
    step_type: 'scaling',
    step_name: 'Scaling Step',
    step_order: 1,
    status: 'success',
    reason: 'Scaling reason',
    generated_script: 'old script 1',
    execution_result: {
      success: true,
      stdout: 'ok',
      stderr: '',
      output_csv_path: null,
      new_profile: null,
      execution_time_ms: 120,
      generated_script: 'old script 1',
      provider_used: 'openai',
    },
    user_decision: 'approved',
    parameters: [{
      key: 'with_mean',
      label: 'With Mean',
      description: 'Center data before scaling',
      param_type: 'boolean',
      value: false,
      default: false,
    }],
  }

  const initialPlannedStep2: PlannedStep = {
    id: 'step-2',
    step_type: 'encoding',
    step_name: 'Encoding Step',
    step_order: 2,
    status: 'failed',
    reason: 'Encoding reason',
    generated_script: 'old script 2',
    execution_result: {
      success: false,
      stdout: 'err',
      stderr: 'error details',
      output_csv_path: null,
      new_profile: null,
      execution_time_ms: 50,
      generated_script: 'old script 2',
      provider_used: 'deepseek',
    },
    user_decision: 'skipped',
  }

  beforeEach(() => {
    vi.clearAllMocks()
    useNotificationStore.getState().clearAll()
    usePipelineStore.setState({
      plannedSteps: [initialPlannedStep1, initialPlannedStep2],
      regeneratingStepIds: [],
      cancellingStepIds: [],
      error: null,
    })
  })

  it('keeps old script and parameters and shows notice when regeneration is cancelled', async () => {
    mockTauriInvoke.mockRejectedValueOnce(new Error('EXECUTION_CANCELLED: Step dibatalkan oleh pengguna.'))

    const result = await usePipelineStore.getState().regenerateStep(
      'step-1',
      'scaling',
      'StandardScaler',
      undefined,
      { with_mean: true }
    )

    expect(result).toBeNull()
    expect(usePipelineStore.getState().error).toBeNull()
    expect(usePipelineStore.getState().regeneratingStepIds).toEqual([])
    const step = usePipelineStore.getState().plannedSteps.find((s) => s.id === 'step-1')
    expect(step?.generated_script).toBe('old script 1')
    expect(step?.parameters).toEqual(initialPlannedStep1.parameters)
    expect(step?.status).toBe('success')
    expect(useNotificationStore.getState().toasts).toHaveLength(1)
    expect(useNotificationStore.getState().toasts[0]).toMatchObject({ level: 'info', title: 'Proses dibatalkan' })
  })

  it('tracks cancelling state while cmd_cancel_step_execution is in flight', async () => {
    let resolveInvoke!: (value: unknown) => void
    mockTauriInvoke.mockImplementation(() => new Promise((resolve) => { resolveInvoke = resolve }))

    const promise = usePipelineStore.getState().cancelStepExecution('step-1')
    expect(usePipelineStore.getState().cancellingStepIds).toEqual(['step-1'])
    expect(mockTauriInvoke).toHaveBeenCalledWith('cmd_cancel_step_execution', { stepId: 'step-1' })

    resolveInvoke({ step_id: 'step-1', signalled: true })
    await promise

    expect(usePipelineStore.getState().cancellingStepIds).toEqual([])
  })

  it('shows warning toast when kernel interrupt reports an error', async () => {
    mockTauriInvoke.mockResolvedValueOnce({
      step_id: 'step-1',
      signalled: true,
      kernel_interrupted: false,
      interrupt_error: 'Interrupt session failed (500): kernel busy',
    })

    await usePipelineStore.getState().cancelStepExecution('step-1')

    expect(usePipelineStore.getState().cancellingStepIds).toEqual([])
    expect(useNotificationStore.getState().toasts).toHaveLength(1)
    expect(useNotificationStore.getState().toasts[0]).toMatchObject({
      level: 'warning',
      title: 'Gagal menghentikan kernel',
      message: 'Interrupt session failed (500): kernel busy',
    })
  })

  it('cleans up loading-state on success and updates planned step', async () => {
    const mockResult: RegenerateResult = {
      step_id: 'step-1',
      script: 'import pandas as pd\n# new script',
      provider_used: 'deepseek',
      parameters: [{
        key: 'with_mean',
        label: 'With Mean',
        description: 'Center data before scaling',
        param_type: 'boolean',
        value: true,
        default: true,
      }],
    }

    let resolveInvoke!: (val: RegenerateResult) => void
    mockTauriInvoke.mockImplementation(() => new Promise<RegenerateResult>((resolve) => {
      resolveInvoke = resolve
    }))

    const promise = usePipelineStore.getState().regenerateStep(
      'step-1',
      'scaling',
      'StandardScaler',
      'ignore this instruction',
      { with_mean: true }
    )

    // While in-flight, step-1 must be in regeneratingStepIds
    expect(usePipelineStore.getState().regeneratingStepIds).toContain('step-1')

    resolveInvoke(mockResult)
    const result = await promise

    expect(result).toEqual(mockResult)
    // After resolution, step-1 must be removed from regeneratingStepIds
    expect(usePipelineStore.getState().regeneratingStepIds).not.toContain('step-1')

    const updatedStep = usePipelineStore.getState().plannedSteps.find((s) => s.id === 'step-1')
    expect(updatedStep).toBeDefined()
    expect(updatedStep?.status).toBe('pending')
    expect(updatedStep?.generated_script).toBe(mockResult.script)
    expect(updatedStep?.parameters).toEqual(mockResult.parameters)
    expect(updatedStep?.execution_result).toBeUndefined()
    expect(updatedStep?.user_decision).toBeUndefined()
  })

  it('cleans up loading-state on failure and records error', async () => {
    let rejectInvoke!: (err: Error) => void
    mockTauriInvoke.mockImplementation(() => new Promise<RegenerateResult>((_, reject) => {
      rejectInvoke = reject
    }))

    const promise = usePipelineStore.getState().regenerateStep(
      'step-1',
      'scaling',
      'StandardScaler'
    )

    expect(usePipelineStore.getState().regeneratingStepIds).toContain('step-1')

    rejectInvoke(new Error('AI inference failed'))
    const result = await promise

    expect(result).toBeNull()
    expect(usePipelineStore.getState().regeneratingStepIds).not.toContain('step-1')
    expect(usePipelineStore.getState().error).toContain('AI inference failed')
  })

  it('tracks concurrent step IDs in regeneratingStepIds', async () => {
    let resolve1!: (val: RegenerateResult) => void
    let resolve2!: (val: RegenerateResult) => void

    mockTauriInvoke.mockImplementation((_cmd, args: { stepId: string }) => {
      if (args.stepId === 'step-1') {
        return new Promise<RegenerateResult>((resolve) => { resolve1 = resolve })
      }
      return new Promise<RegenerateResult>((resolve) => { resolve2 = resolve })
    })

    const promise1 = usePipelineStore.getState().regenerateStep('step-1', 'scaling', 'StandardScaler')
    const promise2 = usePipelineStore.getState().regenerateStep('step-2', 'encoding', 'OneHotEncoder')

    // Both step-1 and step-2 must be tracked concurrently
    const currentIds = usePipelineStore.getState().regeneratingStepIds
    expect(currentIds).toContain('step-1')
    expect(currentIds).toContain('step-2')
    expect(currentIds.length).toBe(2)

    resolve1({ step_id: 'step-1', script: 's1', provider_used: 'p1' })
    resolve2({ step_id: 'step-2', script: 's2', provider_used: 'p2' })

    await Promise.all([promise1, promise2])
    expect(usePipelineStore.getState().regeneratingStepIds).toEqual([])
  })

  it('supports independent active regeneration cleanup when one finishes before the other', async () => {
    let resolve1!: (val: RegenerateResult) => void
    let reject2!: (err: Error) => void

    mockTauriInvoke.mockImplementation((_cmd, args: { stepId: string }) => {
      if (args.stepId === 'step-1') {
        return new Promise<RegenerateResult>((resolve) => { resolve1 = resolve })
      }
      return new Promise<RegenerateResult>((_, reject) => { reject2 = reject })
    })

    const promise1 = usePipelineStore.getState().regenerateStep('step-1', 'scaling', 'StandardScaler')
    const promise2 = usePipelineStore.getState().regenerateStep('step-2', 'encoding', 'OneHotEncoder')

    expect(usePipelineStore.getState().regeneratingStepIds).toEqual(['step-1', 'step-2'])

    // Finish step-1 first
    resolve1({ step_id: 'step-1', script: 's1', provider_used: 'p1' })
    await promise1

    // step-1 is removed, but step-2 must still remain in regeneratingStepIds
    expect(usePipelineStore.getState().regeneratingStepIds).toEqual(['step-2'])

    // Now fail step-2
    reject2(new Error('Step 2 failure'))
    await promise2

    // Both now removed
    expect(usePipelineStore.getState().regeneratingStepIds).toEqual([])
  })

  it('accepts but does not forward instruction parameter to tauriInvoke', async () => {
    mockTauriInvoke.mockResolvedValue({
      step_id: 'step-1',
      script: 'script',
      provider_used: 'deepseek',
    })

    await usePipelineStore.getState().regenerateStep(
      'step-1',
      'scaling',
      'StandardScaler',
      'do not forward instruction',
      { param: 'val' }
    )

    expect(mockTauriInvoke).toHaveBeenCalledTimes(1)
    expect(mockTauriInvoke).toHaveBeenCalledWith('cmd_regenerate_step', {
      stepId: 'step-1',
      stepType: 'scaling',
      technique: 'StandardScaler',
      parameters: { param: 'val' },
    })

    const callArgs = mockTauriInvoke.mock.calls[0][1]
    expect(callArgs).not.toHaveProperty('instruction')
  })

  it('removes obsolete pendingProposal and regeneratingStepId from dataset initialWorkspaceState', () => {
    expect(initialWorkspaceState).not.toHaveProperty('pendingProposal')
    expect(initialWorkspaceState).not.toHaveProperty('regeneratingStepId')
  })

  it('does not have regenerateStep on chatSlice to prevent slice method collision', () => {
    const chatSlice = createChatSlice(
      vi.fn(),
      () => ({} as any),
      {} as any
    )
    expect((chatSlice as any).regenerateStep).toBeUndefined()
  })
})
