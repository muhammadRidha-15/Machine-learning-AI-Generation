import { tauriInvoke } from '../../shared/utils/tauri'
import type { StateCreator } from 'zustand'
import type { ObjectiveResult, PlannedStep, StepStatus } from '../../types'
import type { DatasetSlice, PipelineStore } from './types'
import { getAlgorithmChangeContext, previewPipeline } from '../../features/objective/algorithmChange.service'
import { getAlgorithmStrategyError } from '../../features/objective/algorithmStrategy'
import { prepareDatasetReview, prepareReviewedDataset } from '../../features/dataset-access/datasetReview'
import { datasetAccessService } from '../../features/dataset-access/datasetAccess.service'

export const generateLoadDataScript = (primaryCsvPath: string | null) => {
  const cleanPrimary = (primaryCsvPath || '').replace(/\\/g, '/')
  return `import pandas as pd\n\ndf = pd.read_csv(r"${cleanPrimary}")\nprint(f"Dataset utama (df) berhasil di-load: {df.shape[0]} baris, {df.shape[1]} kolom")`
}

export const initialWorkspaceState = {
  csvPath: null,
  datasetProfile: null,
  datasetAccessMode: null,
  isDatasetAccessModalOpen: false,
  pendingDatasetReview: null,
  isNewReviewedImport: false,
  targetColumn: null,
  targetColumns: [] as string[],
  objective: '',
  objectiveSpec: null,
  isInterviewDone: false,
  interviewPhase: 'interview' as const,
  goalMode: null,
  objectiveExplanation: null,
  isInterpretingObjective: false,
  isPlanningPreview: false,
  previewPlan: [] as PlannedStep[],
  previewPlanContext: null,
  planningPreviewError: null,
  currentSession: null,
  algorithm: null,
  planMode: 'not_selected' as const,
  algorithmRecommendation: null,
  datasetAlgorithmCandidates: [],
  algorithmValidationResult: null,
  isValidatingAlgorithm: false,
  isRecommendingAlgorithm: false,
  userOverrodeWarning: false,
  isAlgorithmLocked: false,
  isApplyingAlgorithmChange: false,
  trainingMode: 'multi' as const,
  multiModelCandidates: [] as string[],
  plannedSteps: [],
  steps: [],
  activeStepId: null,
  customStepReview: null,
  chatHistory: [],
  error: null,
}

export const createDatasetSlice: StateCreator<
  PipelineStore,
  [],
  [],
  DatasetSlice
> = (set, get) => {
  let previewRequest = 0
  return ({
  ...initialWorkspaceState,
  setTargetColumn: (col) => {
    if (get().isApplyingAlgorithmChange) return
    set({ targetColumn: col })
    get().recordPersistedMutation()
  },
  setObjective: (val) => {
    if (get().isApplyingAlgorithmChange) return
    set({ objective: val })
    get().recordPersistedMutation()
  },
  setObjectiveSpec: (spec) => {
    if (get().isApplyingAlgorithmChange) return
    set({ objectiveSpec: spec, previewPlan: [], previewPlanContext: null })
    get().recordPersistedMutation()
  },
  setIsInterviewDone: (done) => set({ isInterviewDone: done, interviewPhase: done ? 'done' : 'interview' }),
  setInterviewPhase: (phase) => set({ interviewPhase: phase, isInterviewDone: phase === 'done' }),
  resetWorkspaceState: () => { if (!get().isApplyingAlgorithmChange) set(initialWorkspaceState) },
  saveDatasetAccessMode: async (mode) => {
    await datasetAccessService.setMode(mode)
    set({ datasetAccessMode: mode, isDatasetAccessModalOpen: false })
    get().recordPersistedMutation()
  },
  setDatasetAccessModalOpen: (open) => set({ isDatasetAccessModalOpen: open }),

  uploadCSV: async (path) => {
    const before = get()
    if (before.isApplyingAlgorithmChange || before.isLoading || before.pendingDatasetReview) return
    set({ isLoading: true, error: null })
    try {
      const pendingDatasetReview = await prepareDatasetReview(path)
      if (get().projectGeneration === before.projectGeneration) set({ pendingDatasetReview })
    } catch (error) {
      if (get().projectGeneration === before.projectGeneration) set({ error: String(error) })
    } finally {
      if (get().projectGeneration === before.projectGeneration) set({ isLoading: false })
    }
  },

  cancelDatasetReview: () => {
    if (!get().isLoading) set({ pendingDatasetReview: null })
  },

  confirmDatasetReview: async (selected) => {
    const { pendingDatasetReview, isLoading, isApplyingAlgorithmChange, projectGeneration } = get()
    if (!pendingDatasetReview || isLoading || isApplyingAlgorithmChange || !selected.length) return
    set({ isLoading: true })
    try {
      const { csv_path, profile } = await prepareReviewedDataset(pendingDatasetReview, selected)
      if (get().projectGeneration !== projectGeneration || get().pendingDatasetReview !== pendingDatasetReview) return
      const target = profile.target_candidates?.[0] ?? null
      get().resetWorkspaceState()
      get().beginNewProject()
      set({
        csvPath: csv_path,
        datasetProfile: profile,
        datasetAccessMode: 'reviewed_columns',
        isNewReviewedImport: true,
        isLoading: false,
        targetColumn: target,
        targetColumns: target ? [target] : [],
      })
      get().recordPersistedMutation()
      void get().fetchDatasetAlgorithms()
    } finally {
      if (get().projectGeneration === projectGeneration) set({ isLoading: false })
    }
  },

  interpretObjective: async (objective) => {
    if (get().isApplyingAlgorithmChange) return
    set({
      isInterpretingObjective: true,
      error: null,
      algorithmRecommendation: null,
      algorithm: null,
      plannedSteps: [],
      steps: [],
      activeStepId: null,
      isAlgorithmLocked: false,
    })
    try {
      const result = await tauriInvoke<ObjectiveResult>('cmd_interpret_objective', { objective })
      const currentProfile = get().datasetProfile
      const updatedProfile = currentProfile
        ? { ...currentProfile, problem_type: result.problem_type as any }
        : null

      set({
        datasetProfile: updatedProfile,
        targetColumns: result.target_columns,
        targetColumn: result.target_columns[0] ?? null,
        goalMode: result.goal_mode,
        objective,
        objectiveExplanation: result.explanation,
        planMode: 'auto',
      })
      get().recordPersistedMutation()
      void get().fetchDatasetAlgorithms()
      void get().recommendAlgorithm()
    } catch (e) {
      set({ error: String(e) })
    } finally {
      set({ isInterpretingObjective: false })
    }
  },

  buildPreviewPlan: async (draftSpec) => {
    if (get().isApplyingAlgorithmChange || get().isLoading || get().isPlanningPreview || get().isRecommendingAlgorithm || get().regeneratingStepIds.length) return
    const before = get()
    const request = ++previewRequest
    const ownsRequest = () => previewRequest === request && get().projectGeneration === before.projectGeneration
    const isCurrent = () => ownsRequest() && get().objectiveSpec === before.objectiveSpec && get().revision === before.revision
    const spec = draftSpec ?? before.objectiveSpec
    const validationError = spec && getAlgorithmStrategyError(spec.algorithm, spec.training_mode, spec.multi_model_candidates)
    if (validationError) {
      set({ planningPreviewError: validationError })
      return
    }
    set({ isPlanningPreview: true, planningPreviewError: null })
    try {
      const state = get()
      const {
        objectiveSpec,
        objective,
        targetColumn,
        targetColumns,
        datasetProfile,
        algorithm,
        trainingMode,
        multiModelCandidates,
        userOverrodeWarning,
      } = state

      const effectiveTargets = objectiveSpec?.target_column
        ? [objectiveSpec.target_column]
        : targetColumns.length > 0
        ? targetColumns
        : targetColumn
        ? [targetColumn]
        : datasetProfile?.target_candidates ?? []

      const effectiveObj =
        objectiveSpec?.objective_text ||
        objective ||
        (effectiveTargets.length > 0
          ? `Prediksi target ${effectiveTargets.join(', ')}`
          : 'Analisis dataset dan bangun model Machine Learning')

      const effectiveAlgo = algorithm || objectiveSpec?.algorithm || 'Tidak Spesifik'

      const context = await getAlgorithmChangeContext()
      if (!isCurrent()) return
      if (before.currentSession && context.session_id !== before.currentSession.id) throw new Error('Sesi aktif berubah. Buka kembali proyek.')
      if (spec) {
        const result = await previewPipeline(spec, context, userOverrodeWarning)
        if (!isCurrent()) return
        if (result.steps.length === 0) throw new Error('Rencana pipeline kosong. Coba rancang ulang.')
        set({ objectiveSpec: result.spec, algorithm: result.spec.algorithm ?? null,
          trainingMode: result.spec.training_mode ?? 'single', multiModelCandidates: result.spec.multi_model_candidates ?? [],
          previewPlan: result.steps.map(s => ({ ...s, status: 'pending' as StepStatus })), previewPlanContext: result.context,
          currentSession: before.currentSession ? { ...before.currentSession, algorithm: result.spec.algorithm ?? null } : null,
          isPlanningPreview: false, planningPreviewError: null })
        if (JSON.stringify(before.objectiveSpec) !== JSON.stringify(result.spec)) get().recordPersistedMutation()
        return
      }
      const steps = await tauriInvoke<PlannedStep[]>('cmd_plan_pipeline', {
        targetColumns: effectiveTargets,
        objective: effectiveObj,
        algorithm: effectiveAlgo,
        trainingMode: trainingMode,
        multiModelCandidates: multiModelCandidates,
        userOverrodeWarning,
        preview: true,
      })

      if (!isCurrent()) return
      const finalSteps = steps.map((s) => ({ ...s, status: 'pending' as StepStatus }))


      set({
        previewPlan: finalSteps,
        previewPlanContext: context,
        isPlanningPreview: false,
        planningPreviewError: null,
      })
    } catch (err) {
      if (!isCurrent()) return
      console.error('buildPreviewPlan error:', err)
      set({
        isPlanningPreview: false,
        planningPreviewError: String(err),
      })
    } finally {
      if (ownsRequest()) set({ isPlanningPreview: false })
    }
  },

  confirmPreviewPlan: async () => {
    const before = get()
    const { previewPlan, previewPlanContext, targetColumns, targetColumn, objectiveSpec } = before
    if (before.isApplyingAlgorithmChange || before.isLoading || before.isPlanningPreview || before.planningPreviewError || previewPlan.length === 0) return
    const isCurrent = () => get().projectGeneration === before.projectGeneration && get().objectiveSpec === objectiveSpec && get().previewPlan === previewPlan
    const effTargets = objectiveSpec?.target_column
      ? [objectiveSpec.target_column]
      : targetColumns.length > 0
      ? targetColumns
      : targetColumn
      ? [targetColumn]
      : []

    set({ isPlanningPreview: true, planningPreviewError: null })
    try {
      const context = previewPlanContext ?? await getAlgorithmChangeContext()
      if (!isCurrent()) return
      await tauriInvoke('cmd_confirm_pipeline_plan', {
        sessionId: context.session_id, fingerprint: context.fingerprint,
        algorithm: before.algorithm || objectiveSpec?.algorithm || 'Tidak Spesifik', steps: previewPlan,
      })
      if (!isCurrent()) return
      set({ plannedSteps: previewPlan, targetColumns: effTargets, targetColumn: effTargets[0] ?? null,
        interviewPhase: 'done', isInterviewDone: true })
      get().recordPersistedMutation()
    } catch (err) {
      if (isCurrent()) set({ planningPreviewError: `Konfirmasi gagal. ${String(err)} Bangun ulang rencana lalu coba lagi.` })
    } finally {
      if (get().projectGeneration === before.projectGeneration) set({ isPlanningPreview: false })
    }
  },
  })
}
