import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { usePipelineStore } from '../../../stores/pipeline'
import { tauriInvoke } from '../../../shared/utils/tauri'
import { ObjectiveSpecCard } from './ObjectiveSpecCard'
import type { ObjectiveSpec } from '../interview.types'

vi.mock('../../../shared/utils/tauri', () => ({ tauriInvoke: vi.fn() }))
const spec: ObjectiveSpec = { objective_text: 'Predict target', problem_type: 'classification', target_column: 'target', algorithm: 'Random Forest', training_mode: 'single', multi_model_candidates: ['Random Forest', 'XGBoost'] }
const oldStep = { id: 'old', step_type: 'training', step_name: 'Training', step_order: 1, reason: '', status: 'success' as const, generated_script: 'old_model.fit()' }
const nextStep = { ...oldStep, id: 'new', status: 'pending' as const, generated_script: undefined, recommended_technique: 'XGBoost' }
const context = { session_id: 'session', fingerprint: 'before', training_started: false }
const invoke = vi.mocked(tauriInvoke)

beforeEach(() => {
  usePipelineStore.setState(usePipelineStore.getInitialState(), true)
  usePipelineStore.setState({ objectiveSpec: spec, algorithm: 'Random Forest', trainingMode: 'single', previewPlan: [oldStep], plannedSteps: [], datasetAlgorithmCandidates: [
    { name: 'Random Forest', is_recommended: true, confidence: 90, explanation: 'Baseline' },
    { name: 'XGBoost', is_recommended: false, confidence: 85, explanation: 'Alternative' },
  ] })
  invoke.mockReset()
  invoke.mockImplementation(async (command, args) => {
    if (command === 'cmd_algorithm_change_context') return context
    if (command === 'cmd_apply_algorithm_change') return { spec: args?.spec, steps: [nextStep], profile: null, reset_required: true }
    throw new Error(`Unexpected command: ${command}`)
  })
})
afterEach(cleanup)
const renderCard = () => render(<ObjectiveSpecCard spec={spec} />)
const choose = () => fireEvent.click(screen.getByRole('button', { name: 'XGBoost' }))

describe('algorithm draft transaction', () => {
  it('keeps active objective and pipeline unchanged until Ubah; Batalkan makes no IPC or persisted mutation', () => {
    renderCard(); choose()
    expect(usePipelineStore.getState().algorithm).toBe('Random Forest')
    expect(usePipelineStore.getState().objectiveSpec).toBe(spec)
    expect(usePipelineStore.getState().previewPlan).toEqual([oldStep])
    expect(usePipelineStore.getState().plannedSteps).toEqual([])
    expect(screen.getByText(/Draft: XGBoost/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Batalkan' }))
    expect(screen.getByRole('button', { name: 'Ubah' })).toBeDisabled()
    expect(invoke).not.toHaveBeenCalled()
    expect(usePipelineStore.getState().revision).toBe(0)
  })

  it('applies before training without a modal and leaves new training pending without running it', async () => {
    renderCard(); choose(); fireEvent.click(screen.getByRole('button', { name: 'Ubah' }))
    await waitFor(() => expect(usePipelineStore.getState().algorithm).toBe('XGBoost'))
    expect(usePipelineStore.getState().objectiveSpec?.algorithm).toBe('XGBoost')
    expect(usePipelineStore.getState().previewPlan[0].status).toBe('pending')
    expect(usePipelineStore.getState().previewPlan[0].execution_result).toBeUndefined()
    expect(usePipelineStore.getState().plannedSteps).toEqual([])
    expect(screen.getByRole('status').textContent).toContain('Training belum dijalankan')
    expect(invoke.mock.calls.map(c => c[0])).toEqual(['cmd_algorithm_change_context', 'cmd_apply_algorithm_change'])
  })

  it('requires confirmation after any training attempt; Batal preserves the draft and active configuration', async () => {
    invoke.mockResolvedValueOnce({ ...context, training_started: true })
    renderCard(); choose(); fireEvent.click(screen.getByRole('button', { name: 'Ubah' }))
    await screen.findByRole('alertdialog')
    fireEvent.click(screen.getByRole('button', { name: 'Batal' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.getByText(/Draft: XGBoost/)).toBeTruthy()
    expect(usePipelineStore.getState().algorithm).toBe('Random Forest')
    expect(invoke).toHaveBeenCalledTimes(1)
    invoke.mockResolvedValueOnce({ ...context, training_started: true })
    fireEvent.click(screen.getByRole('button', { name: 'Ubah' }))
    await screen.findByRole('alertdialog')
    fireEvent.click(screen.getByRole('button', { name: 'Ubah & Buat Ulang Training' }))
    await waitFor(() => expect(usePipelineStore.getState().algorithm).toBe('XGBoost'))
    expect(invoke).toHaveBeenLastCalledWith('cmd_apply_algorithm_change', expect.objectContaining({ confirmed: true }))
  })

  it('retains the active state and editable draft when regeneration or persistence fails', async () => {
    invoke.mockResolvedValueOnce(context).mockRejectedValueOnce(new Error('Disk penuh'))
    renderCard(); choose(); fireEvent.click(screen.getByRole('button', { name: 'Ubah' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Disk penuh')
    expect(usePipelineStore.getState().algorithm).toBe('Random Forest')
    expect(usePipelineStore.getState().previewPlan).toEqual([oldStep])
    expect(usePipelineStore.getState().plannedSteps).toEqual([])
    expect(usePipelineStore.getState().revision).toBe(0)
    expect(screen.getByText(/Draft: XGBoost/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Ubah' })).not.toBeDisabled()
  })

  it('stages mode and candidate edits and Batalkan restores them without persistence', () => {
    renderCard(); fireEvent.click(screen.getByRole('button', { name: 'Multi-Model' }))
    expect(usePipelineStore.getState().trainingMode).toBe('single')
    expect(screen.getByLabelText('Hapus kandidat Random Forest')).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Batalkan' }))
    expect(screen.queryByLabelText('Tambah kandidat model')).toBeNull()
    expect(invoke).not.toHaveBeenCalled()
  })

  it('blocks unproven legacy history with an actionable error', async () => {
    invoke.mockResolvedValueOnce({ ...context, training_started: null })
    renderCard(); choose(); fireEvent.click(screen.getByRole('button', { name: 'Ubah' }))
    expect((await screen.findByRole('alert')).textContent).toContain('TRAINING_STATE_UNKNOWN')
    expect(invoke).toHaveBeenCalledTimes(1)
  })

  it('ignores a preflight reply after switching workspaces', async () => {
    let resolve!: (value: unknown) => void
    invoke.mockImplementationOnce(() => new Promise(r => { resolve = r }))
    renderCard(); choose(); fireEvent.click(screen.getByRole('button', { name: 'Ubah' }))
    act(() => usePipelineStore.getState().beginNewProject())
    await act(async () => resolve(context))
    expect(invoke).toHaveBeenCalledTimes(1)
    expect(usePipelineStore.getState().algorithm).toBe('Random Forest')
  })

  it('disables draft editing during execution', () => {
    usePipelineStore.setState({ isLoading: true })
    renderCard(); choose()
    expect(screen.getByRole('button', { name: 'Ubah' })).toBeDisabled()
    expect(screen.queryByText(/Draft: XGBoost/)).toBeNull()
  })

  it('uses the same legacy single-mode fallback as the backend and supports keyboard selection', () => {
    usePipelineStore.setState({ objectiveSpec: { ...spec, training_mode: undefined }, trainingMode: 'multi' })
    renderCard()
    expect(screen.getByRole('button', { name: 'Ubah' })).toBeDisabled()
    fireEvent.keyDown(screen.getByRole('button', { name: 'XGBoost' }), { key: 'Enter' })
    expect(screen.getByText(/Draft: XGBoost/)).toBeTruthy()
    expect(usePipelineStore.getState().algorithm).toBe('Random Forest')
  })

  it('warns about and blocks unsupported algorithms from a legacy session in preview phase', () => {
    const legacySpec = {
      ...spec,
      algorithm: 'KNN',
      training_mode: 'multi' as const,
      multi_model_candidates: ['KNN', 'Random Forest', 'Decision Tree'],
    }
    usePipelineStore.setState({
      objectiveSpec: legacySpec,
      algorithm: 'KNN',
      trainingMode: 'multi',
      multiModelCandidates: legacySpec.multi_model_candidates,
      previewPlan: [oldStep],
      plannedSteps: [],
      planningPreviewError: 'Rencana gagal disusun.',
    })
    const onConfirm = vi.fn()
    render(<ObjectiveSpecCard spec={legacySpec} showActions onConfirm={onConfirm} confirmText="Konfirmasi" />)
    expect(screen.getByText(/Algoritma lama/i)).toBeInTheDocument()
    expect(screen.getByText(/sebelum melatih ulang/i)).toBeInTheDocument()
    const apply = screen.getByRole('button', { name: 'Ubah' })
    const confirm = screen.getByRole('button', { name: 'Konfirmasi' })
    const retry = screen.getByRole('button', { name: /Coba Rancang Ulang/i })
    expect(apply).toBeDisabled()
    expect(confirm).toBeDisabled()
    expect(retry).toBeDisabled()
    fireEvent.click(apply)
    fireEvent.click(confirm)
    fireEvent.click(retry)
    expect(onConfirm).not.toHaveBeenCalled()
    expect(invoke).not.toHaveBeenCalled()
  })

  it('disables duplicate submits and draft edits while apply is pending', async () => {
    let resolve!: (value: unknown) => void
    invoke.mockResolvedValueOnce(context).mockImplementationOnce(() => new Promise(r => { resolve = r }))
    renderCard(); choose(); fireEvent.click(screen.getByRole('button', { name: 'Ubah' }))
    await waitFor(() => expect(usePipelineStore.getState().isApplyingAlgorithmChange).toBe(true))
    fireEvent.click(screen.getByRole('button', { name: 'Ubah' }))
    fireEvent.click(screen.getByRole('button', { name: 'Random Forest' }))
    expect(invoke).toHaveBeenCalledTimes(2)
    expect(screen.getByText(/Draft: XGBoost/)).toBeTruthy()
    await act(async () => resolve({ spec: { ...spec, algorithm: 'XGBoost' }, steps: [nextStep], profile: null, reset_required: true }))
    expect(usePipelineStore.getState().algorithm).toBe('XGBoost')
  })
})

describe('algorithm draft phase boundaries', () => {
  it.each([
    { showActions: true, previewPlan: [], plannedSteps: [oldStep] },
    { showActions: true, previewPlan: [oldStep], plannedSteps: [oldStep] },
    { showActions: false, previewPlan: [oldStep], plannedSteps: [] },
    { showActions: false, previewPlan: [], plannedSteps: [] },
    { showActions: false, previewPlan: [], plannedSteps: [oldStep] },
  ])('hides draft controls and preserves the summary outside editable phases: %j', ({ showActions, ...plans }) => {
    usePipelineStore.setState(plans)
    render(<ObjectiveSpecCard spec={spec} showActions={showActions} />)
    expect(screen.queryByRole('button', { name: 'Ubah' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Batalkan' })).toBeNull()
    expect(screen.queryByText('Strategi pelatihan (draft)')).toBeNull()
    expect(screen.queryByText('Rekomendasi Algoritma Berbasis Data')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Satu Model' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Multi-Model' })).toBeNull()
    for (const name of ['Random Forest', 'XGBoost']) {
      expect(screen.queryByRole('button', { name })).toBeNull()
    }
    expect(screen.getByRole('heading', { name: 'Spesifikasi Proyek Machine Learning' })).toBeInTheDocument()
    expect(screen.getByText(spec.objective_text)).toBeInTheDocument()
    expect(screen.getByText('Target: target')).toBeInTheDocument()
    expect(screen.getByText('Random Forest')).toBeInTheDocument()
    expect(screen.queryByText(/Draft:/)).toBeNull()
    expect(usePipelineStore.getState().algorithm).toBe('Random Forest')
    expect(invoke).not.toHaveBeenCalled()
  })

  it.each([true, false])('hides multi-model candidate controls and preserves the summary with showActions=%s', showActions => {
    const multiSpec = { ...spec, training_mode: 'multi' as const, multi_model_candidates: [...spec.multi_model_candidates!, 'Logistic Regression'] }
    usePipelineStore.setState({ objectiveSpec: multiSpec, plannedSteps: showActions ? [oldStep] : [] })
    render(<ObjectiveSpecCard spec={multiSpec} showActions={showActions} />)
    expect(screen.queryByText('Strategi pelatihan (draft)')).toBeNull()
    expect(screen.queryByText('Rekomendasi Algoritma Berbasis Data')).toBeNull()
    expect(screen.queryByLabelText('Tambah kandidat model')).toBeNull()
    for (const name of multiSpec.multi_model_candidates) {
      expect(screen.queryByLabelText(`Hapus kandidat ${name}`)).toBeNull()
    }
    expect(screen.getByRole('heading', { name: 'Spesifikasi Proyek Machine Learning' })).toBeInTheDocument()
    expect(screen.getByText(multiSpec.objective_text)).toBeInTheDocument()
    expect(screen.getByText('Multi-Model (3 Model)')).toBeInTheDocument()
  })

  it.each([
    { phase: 'interview', previewPlan: [] },
    { phase: 'preview', previewPlan: [oldStep] },
  ])('shows working draft controls and the summary during $phase', ({ previewPlan }) => {
    usePipelineStore.setState({ previewPlan, plannedSteps: [] })
    render(<ObjectiveSpecCard spec={spec} showActions />)
    expect(screen.getByRole('heading', { name: 'Strategi pelatihan (draft)' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Rekomendasi Algoritma Berbasis Data' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Satu Model' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Multi-Model' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Random Forest' })).toHaveAttribute('aria-disabled', 'false')
    choose()
    expect(screen.getByRole('button', { name: 'XGBoost' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Multi-Model' }))
    fireEvent.change(screen.getByLabelText('Tambah kandidat model'), { target: { value: 'Logistic Regression' } })
    expect(screen.getByLabelText('Hapus kandidat Logistic Regression')).toBeEnabled()
    expect(screen.getByRole('heading', { name: 'Spesifikasi Proyek Machine Learning' })).toBeInTheDocument()
    expect(screen.getByText(spec.objective_text)).toBeInTheDocument()
    expect(usePipelineStore.getState().objectiveSpec).toBe(spec)
    expect(invoke).not.toHaveBeenCalled()
  })
})
