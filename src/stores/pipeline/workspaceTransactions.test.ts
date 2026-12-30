import { beforeEach, describe, expect, it, vi } from 'vitest'
import { usePipelineStore } from './index'
import { tauriInvoke } from '../../shared/utils/tauri'
import type { ObjectiveSpec } from '../../types'

vi.mock('../../shared/utils/tauri', () => ({ tauriInvoke: vi.fn() }))
const invoke = vi.mocked(tauriInvoke)
const spec: ObjectiveSpec = { objective_text: 'Predict', problem_type: 'classification', target_column: 'target', algorithm: 'Random Forest', training_mode: 'single' }
const step = { id: 'new', step_type: 'training', step_name: 'Train', step_order: 0, reason: 'Train', status: 'pending' as const }
const context = { session_id: 's', fingerprint: 'fingerprint', training_started: false }
const restored = { session_id: 's', dataset_name: 'data.csv', dataset_path: 'data.csv', algorithm: 'Random Forest', dataset_profile: null, objective: spec, planned_steps: [step] }
const store = () => usePipelineStore.getState()

beforeEach(() => {
  usePipelineStore.setState(usePipelineStore.getInitialState(), true)
  usePipelineStore.setState({ objectiveSpec: spec, algorithm: 'Random Forest', trainingMode: 'single' })
  invoke.mockReset()
})

describe('workspace transactions', () => {
  it('discards a load reply after a project generation change', async () => {
    let resolve!: (value: unknown) => void
    invoke.mockImplementationOnce(() => new Promise(r => { resolve = r }))
    const loading = store().loadSession('s')
    store().beginNewProject()
    usePipelineStore.setState({ algorithm: 'XGBoost', isLoading: true })
    resolve(restored)
    await loading
    expect(store().algorithm).toBe('XGBoost')
    expect(store().currentSession).toBeNull()
    expect(store().isLoading).toBe(true)
  })

  it('clears state belonging to the previous project before applying a restored session', async () => {
    usePipelineStore.setState({ previewPlan: [step], planningPreviewError: 'Old error', customStepReview: {} as never, isAlgorithmLocked: true,
      persistedPayload: { ...store().persistedPayload, artifacts: [{ id: 'old' } as never] } })
    invoke.mockResolvedValueOnce(restored)
    await store().loadSession('s')
    expect(store().previewPlan).toEqual([])
    expect(store().planningPreviewError).toBeNull()
    expect(store().persistedPayload.artifacts).toEqual([])
    expect(store().artifactSnapshotLease).toBeNull()
    expect(store().customStepReview).toBeNull()
    expect(store().isAlgorithmLocked).toBe(false)
    expect(store().objectiveSpec).toEqual(spec)
    expect(store().plannedSteps[0].status).toBe('pending')
  })

  it('plans without persisting and waits for explicit confirmation before promoting the plan', async () => {
    invoke.mockResolvedValueOnce(context).mockResolvedValueOnce({ spec, steps: [step], context }).mockResolvedValueOnce(undefined)
    await store().buildPreviewPlan()
    expect(invoke).toHaveBeenLastCalledWith('cmd_preview_pipeline', {
      sessionId: context.session_id,
      fingerprint: context.fingerprint,
      spec,
      userOverrodeWarning: false,
    })
    expect(store().plannedSteps).toEqual([])
    expect(store().revision).toBe(0)
    await store().confirmPreviewPlan()
    expect(invoke).toHaveBeenLastCalledWith('cmd_confirm_pipeline_plan', expect.objectContaining({ sessionId: 's', fingerprint: context.fingerprint }))
    expect(store().plannedSteps).toEqual([step])
    expect(store().revision).toBe(1)
  })

  it('plans for the primary dataset without an objective spec', async () => {
    usePipelineStore.setState({ objectiveSpec: null, targetColumns: ['target'] })
    invoke.mockResolvedValueOnce(context).mockResolvedValueOnce([step])
    await store().buildPreviewPlan()
    expect(invoke).toHaveBeenLastCalledWith('cmd_plan_pipeline', {
      targetColumns: ['target'],
      objective: 'Prediksi target target',
      algorithm: 'Random Forest',
      trainingMode: 'single',
      multiModelCandidates: [],
      userOverrodeWarning: false,
      preview: true,
    })
    expect(store().previewPlan).toEqual([step])
  })

  it('retains active steps when confirmation fails and reports recovery', async () => {
    usePipelineStore.setState({ previewPlan: [step], previewPlanContext: context })
    invoke.mockRejectedValueOnce(new Error('Disk penuh'))
    await store().confirmPreviewPlan()
    expect(store().plannedSteps).toEqual([])
    expect(store().revision).toBe(0)
    expect(store().planningPreviewError).toContain('Bangun ulang rencana')
    expect(store().isPlanningPreview).toBe(false)
  })

  it('does not revive an old preview after switching projects', async () => {
    let resolve!: (value: unknown) => void
    invoke.mockResolvedValueOnce(context).mockImplementationOnce(() => new Promise(r => { resolve = r }))
    const planning = store().buildPreviewPlan()
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(2))
    store().resetWorkspaceState()
    store().beginNewProject()
    resolve({ spec, steps: [step], context })
    await planning
    expect(store().previewPlan).toEqual([])
    expect(store().isPlanningPreview).toBe(false)
  })

  it('never confirms an empty or failed preview', async () => {
    await store().confirmPreviewPlan()
    usePipelineStore.setState({ previewPlan: [step], planningPreviewError: 'Planning failed' })
    await store().confirmPreviewPlan()
    expect(invoke).not.toHaveBeenCalled()
    expect(store().isInterviewDone).toBe(false)
  })
})
