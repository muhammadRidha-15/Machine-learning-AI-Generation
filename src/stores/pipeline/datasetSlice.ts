import { tauriInvoke } from '../../shared/utils/tauri'
import type { StateCreator } from 'zustand'
import type { DatasetProfile, ObjectiveResult, SecondaryFile, PlannedStep, StepStatus } from '../../types'
import type { DatasetSlice, PipelineStore } from './types'
import { getAlgorithmChangeContext, previewPipeline } from '../../features/objective/algorithmChange.service'
import { getAlgorithmStrategyError } from '../../features/objective/algorithmStrategy'
import { datasetAccessService } from '../../features/dataset-access/datasetAccess.service'

export const generateLoadDataScript = (primaryCsvPath: string | null, secondaryFiles: SecondaryFile[]) => {
  const cleanPrimary = (primaryCsvPath || '').replace(/\\/g, '/')
  let script = `import pandas as pd\n\ndf = pd.read_csv(r"${cleanPrimary}")\nprint(f"Dataset utama (df) berhasil di-load: {df.shape[0]} baris, {df.shape[1]} kolom")`
  secondaryFiles.forEach((file) => {
    const cleanSec = file.filePath.replace(/\\/g, '/')
    const varName = file.varName || 'df2'
    script += `\n\n# Load ${file.fileName} (${varName})\n${varName} = pd.read_csv(r"${cleanSec}")\nprint(f"Dataset sekunder (${varName}) berhasil di-load: {${varName}.shape[0]} baris, {${varName}.shape[1]} kolom")`
  })
  return script
}

export const initialWorkspaceState = {
  csvPath: null,
  datasetProfile: null,
  datasetAccessMode: null,
  isDatasetAccessModalOpen: false,
  secondaryFiles: [] as SecondaryFile[],
  selectedPreviewVar: 'df',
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
  setSelectedPreviewVar: (varName) => set({ selectedPreviewVar: varName }),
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

  addSecondaryFile: (filePath: string, config) => {
    if (get().isApplyingAlgorithmChange) return
    const state = get()
    if (state.secondaryFiles.some((f) => f.filePath === filePath) || filePath === state.csvPath) {
      return
    }

    const fileName = filePath.split(/[/\\]/).pop() || 'secondary.csv'
    const nextIdx = state.secondaryFiles.length + 2
    const assignedVarName = config?.varName || `df${nextIdx}`
    const newFile: SecondaryFile = {
      filePath,
      fileName,
      varName: assignedVarName,
    }
    const updatedSecFiles = [...state.secondaryFiles, newFile]

    set({ secondaryFiles: updatedSecFiles })
    get().recordPersistedMutation()

    const loadStep = state.plannedSteps.find((s) => s.step_type === 'load_data')
    if (loadStep) {
      const updatedScript = generateLoadDataScript(state.csvPath, updatedSecFiles)
      void state.saveStepScript(loadStep.id, updatedScript)
    }

    void tauriInvoke<DatasetProfile>('cmd_profile_secondary_csv', { path: filePath })
      .then((secProf) => {
        const currentProfile = get().datasetProfile
        if (!currentProfile) return
        const existingSecProfiles = currentProfile.secondary_profiles || {}
        set({
          datasetProfile: {
            ...currentProfile,
            secondary_profiles: {
              ...existingSecProfiles,
              [assignedVarName]: secProf,
            },
          },
        })
      })
      .catch((err) => {
        console.warn('Auto profile secondary CSV failed:', err)
      })
  },

  updateSecondaryFile: (filePath: string, config) => {
    if (get().isApplyingAlgorithmChange) return
    set((state) => ({
      secondaryFiles: state.secondaryFiles.map((f) =>
        f.filePath === filePath ? { ...f, ...config } : f
      ),
    }))
    get().recordPersistedMutation()
  },

  removeSecondaryFile: (filePath: string) => {
    if (get().isApplyingAlgorithmChange) return
    const state = get()
    const updatedSecFiles = state.secondaryFiles.filter((f) => f.filePath !== filePath)

    set({ secondaryFiles: updatedSecFiles })
    get().recordPersistedMutation()

    const loadStep = state.plannedSteps.find((s) => s.step_type === 'load_data')
    if (loadStep) {
      const updatedScript = generateLoadDataScript(state.csvPath, updatedSecFiles)
      void state.saveStepScript(loadStep.id, updatedScript)
    }

    void tauriInvoke('cmd_sync_secondary_csvs', { paths: updatedSecFiles.map((f) => f.filePath) })
  },

  uploadCSV: async (path) => {
    if (get().isApplyingAlgorithmChange) return
    set({ isLoading: true, error: null })
    try {
      const profile = await tauriInvoke<DatasetProfile>('cmd_upload_csv', { path })
      const initialTarget = profile.target_candidates && profile.target_candidates.length > 0 ? profile.target_candidates[0] : null
      const initialTargets = initialTarget ? [initialTarget] : []

      get().resetWorkspaceState()
      get().beginNewProject()
      set({
        csvPath: path,
        datasetProfile: profile,
        datasetAccessMode: null,
        isDatasetAccessModalOpen: true,
        targetColumn: initialTarget,
        targetColumns: initialTargets,
      })
      get().recordPersistedMutation()
      void get().fetchDatasetAlgorithms()
    } catch (e) {
      set({ error: String(e) })
    } finally {
      set({ isLoading: false })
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
        secondaryFiles,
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
        const result = await previewPipeline(spec, context, secondaryFiles.map(f => f.filePath), userOverrodeWarning)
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
        secondaryFiles: secondaryFiles.map((f) => f.filePath),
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
