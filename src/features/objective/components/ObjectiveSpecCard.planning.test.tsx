import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { usePipelineStore } from '../../../stores/pipeline'
import { tauriInvoke } from '../../../shared/utils/tauri'
import { ObjectiveSpecCard } from './ObjectiveSpecCard'
import type { ObjectiveSpec } from '../interview.types'

vi.mock('../../../shared/utils/tauri', () => ({ tauriInvoke: vi.fn() }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => {}) }))
const invoke = vi.mocked(tauriInvoke)
const spec: ObjectiveSpec = { objective_text: 'Predict target', problem_type: 'classification', target_column: 'target', algorithm: 'XGBoost', training_mode: 'multi', multi_model_candidates: ['XGBoost', 'Logistic Regression'] }
const context = { session_id: 'session', fingerprint: 'before', training_started: false }
const step = { id: 'new', step_type: 'training', step_name: 'Training', step_order: 1, reason: '', recommended_technique: 'Random Forest', status: 'pending' as const }

beforeEach(() => {
  usePipelineStore.setState(usePipelineStore.getInitialState(), true)
  usePipelineStore.setState({ objectiveSpec: spec, algorithm: 'XGBoost', trainingMode: 'multi', multiModelCandidates: spec.multi_model_candidates ?? [], datasetAlgorithmCandidates: [
    { name: 'Random Forest', is_recommended: true, confidence: 90, explanation: 'Baseline' },
    { name: 'XGBoost', is_recommended: false, confidence: 85, explanation: 'Alternative' },
  ] })
  invoke.mockReset()
  invoke.mockImplementation(async (command, args) => {
    if (command === 'cmd_algorithm_change_context') return context
    if (command === 'cmd_plan_pipeline') return [step]
    if (command === 'cmd_preview_pipeline') return { spec: args?.spec, steps: [step], context: { ...context, fingerprint: 'after' } }
    throw new Error(`Unexpected command: ${command}`)
  })
})
afterEach(cleanup)

it.each(['single', 'multi'] as const)('uses the last single-model choice after a %s interview and promotes the complete configuration together', async mode => {
  usePipelineStore.setState({ objectiveSpec: { ...spec, training_mode: mode }, trainingMode: mode })
  render(<ObjectiveSpecCard spec={spec} />)
  fireEvent.click(screen.getByRole('button', { name: 'Satu Model' }))
  fireEvent.click(screen.getByRole('button', { name: 'Random Forest' }))
  expect(screen.queryByRole('button', { name: 'Ubah' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Batalkan' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Rancang Pipeline AI' })).toBeEnabled()
  expect(usePipelineStore.getState().objectiveSpec?.algorithm).toBe('XGBoost')
  fireEvent.click(screen.getByRole('button', { name: 'Rancang Pipeline AI' }))
  await waitFor(() => expect(invoke).toHaveBeenLastCalledWith('cmd_preview_pipeline', expect.objectContaining({
    sessionId: 'session', fingerprint: 'before', spec: expect.objectContaining({ training_mode: 'single', algorithm: 'Random Forest' }),
  })))
  await waitFor(() => expect(usePipelineStore.getState().previewPlan).toEqual([step]))
  expect(usePipelineStore.getState().objectiveSpec?.algorithm).toBe('Random Forest')
  expect(usePipelineStore.getState().trainingMode).toBe('single')
  expect(usePipelineStore.getState().algorithm).toBe('Random Forest')
  expect(usePipelineStore.getState().previewPlanContext?.fingerprint).toBe('after')
  expect(usePipelineStore.getState().plannedSteps).toEqual([])
  expect(screen.getByRole('button', { name: 'Ubah' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Batalkan' })).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
})

it.each(['single', 'multi'] as const)('uses the latest multi-model candidates after a %s interview', async mode => {
  usePipelineStore.setState({ objectiveSpec: { ...spec, training_mode: mode }, trainingMode: mode })
  render(<ObjectiveSpecCard spec={spec} />)
  fireEvent.click(screen.getByRole('button', { name: 'Multi-Model' }))
  fireEvent.change(screen.getByLabelText('Tambah kandidat model'), { target: { value: 'Random Forest' } })
  fireEvent.click(screen.getByLabelText('Hapus kandidat XGBoost'))
  fireEvent.click(screen.getByRole('button', { name: 'Rancang Pipeline AI' }))
  await waitFor(() => expect(invoke).toHaveBeenLastCalledWith('cmd_preview_pipeline', expect.objectContaining({
    spec: expect.objectContaining({ training_mode: 'multi', multi_model_candidates: ['Logistic Regression', 'Random Forest'] }),
  })))
  await waitFor(() => expect(usePipelineStore.getState().trainingMode).toBe('multi'))
  expect(usePipelineStore.getState().multiModelCandidates).toEqual(['Logistic Regression', 'Random Forest'])
  expect(usePipelineStore.getState().objectiveSpec?.multi_model_candidates).toEqual(['Logistic Regression', 'Random Forest'])
})

it('keeps a failed initial selection editable and retries with the latest draft', async () => {
  invoke.mockResolvedValueOnce(context).mockRejectedValueOnce(new Error('Planner gagal'))
  render(<ObjectiveSpecCard spec={spec} />)
  fireEvent.click(screen.getByRole('button', { name: 'Satu Model' }))
  fireEvent.click(screen.getByRole('button', { name: 'Random Forest' }))
  fireEvent.click(screen.getByRole('button', { name: 'Rancang Pipeline AI' }))
  await screen.findByText('Error: Planner gagal')
  expect(usePipelineStore.getState().objectiveSpec).toBe(spec)
  expect(usePipelineStore.getState().revision).toBe(0)
  expect(usePipelineStore.getState().previewPlan).toEqual([])
  fireEvent.click(screen.getByRole('button', { name: 'XGBoost' }))
  fireEvent.click(screen.getByRole('button', { name: 'Coba Rancang Ulang' }))
  await waitFor(() => expect(usePipelineStore.getState().trainingMode).toBe('single'))
  expect(invoke).toHaveBeenLastCalledWith('cmd_preview_pipeline', expect.objectContaining({ spec: expect.objectContaining({ training_mode: 'single', algorithm: 'XGBoost' }) }))
})

it.each([
  { isLoading: true },
  { regeneratingStepIds: ['step'] },
  { objectiveSpec: { ...spec, multi_model_candidates: ['XGBoost'] }, multiModelCandidates: ['XGBoost'] },
  { objectiveSpec: { ...spec, multi_model_candidates: ['XGBoost', ' XGBoost '] }, multiModelCandidates: ['XGBoost', ' XGBoost '] },
  { objectiveSpec: { ...spec, training_mode: 'single' as const, algorithm: '' }, algorithm: '' },
])('blocks designing while busy or with an invalid selection: %j', state => {
  usePipelineStore.setState(state)
  render(<ObjectiveSpecCard spec={spec} />)
  expect(screen.getByRole('button', { name: 'Rancang Pipeline AI' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Rancang Pipeline AI' }))
  expect(invoke).not.toHaveBeenCalled()
})

it('keeps Ubah and Batalkan after preview, and disables retry until the new draft is applied or cancelled', () => {
  usePipelineStore.setState({ previewPlan: [step] })
  render(<ObjectiveSpecCard spec={spec} />)
  fireEvent.click(screen.getByRole('button', { name: 'Satu Model' }))
  expect(screen.getByRole('button', { name: 'Ubah' })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Rancang Ulang' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Batalkan' }))
  expect(screen.getByRole('button', { name: 'Rancang Ulang' })).toBeEnabled()
  expect(invoke).not.toHaveBeenCalled()
})

it('blocks duplicate planning and ignores a response after a newer active choice', async () => {
  let resolve!: (value: unknown) => void
  invoke.mockResolvedValueOnce(context).mockImplementationOnce(() => new Promise(r => { resolve = r }))
  render(<ObjectiveSpecCard spec={spec} />)
  fireEvent.click(screen.getByRole('button', { name: 'Satu Model' }))
  fireEvent.click(screen.getByRole('button', { name: 'Rancang Pipeline AI' }))
  await waitFor(() => expect(invoke).toHaveBeenCalledTimes(2))
  await act(async () => { await usePipelineStore.getState().buildPreviewPlan() })
  expect(invoke).toHaveBeenCalledTimes(2)
  act(() => usePipelineStore.getState().setSelectedAlgorithm('Random Forest'))
  await act(async () => resolve({ spec: { ...spec, training_mode: 'single' }, steps: [step], context }))
  expect(usePipelineStore.getState().previewPlan).toEqual([])
  expect(usePipelineStore.getState().algorithm).toBe('Random Forest')
  expect(usePipelineStore.getState().isPlanningPreview).toBe(false)
})
