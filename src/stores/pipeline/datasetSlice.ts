import { tauriInvoke } from '../../shared/utils/tauri'
import type { StateCreator } from 'zustand'
import type { DatasetProfile, ObjectiveResult, SecondaryFile, PlannedStep, StepStatus } from '../../types'
import type { DatasetSlice, PipelineStore } from './types'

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
> = (set, get) => ({
  ...initialWorkspaceState,
  setSelectedPreviewVar: (varName) => set({ selectedPreviewVar: varName }),
  setTargetColumn: (col) => {
    set({ targetColumn: col })
    get().recordPersistedMutation()
  },
  setObjective: (val) => {
    set({ objective: val })
    get().recordPersistedMutation()
  },
  setObjectiveSpec: (spec) => {
    set({ objectiveSpec: spec })
    get().recordPersistedMutation()
  },
  setIsInterviewDone: (done) => set({ isInterviewDone: done, interviewPhase: done ? 'done' : 'interview' }),
  setInterviewPhase: (phase) => set({ interviewPhase: phase, isInterviewDone: phase === 'done' }),
  resetWorkspaceState: () => set(initialWorkspaceState),

  addSecondaryFile: (filePath: string, config) => {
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
    set((state) => ({
      secondaryFiles: state.secondaryFiles.map((f) =>
        f.filePath === filePath ? { ...f, ...config } : f
      ),
    }))
    get().recordPersistedMutation()
  },

  removeSecondaryFile: (filePath: string) => {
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

  buildPreviewPlan: async () => {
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

      const steps = await tauriInvoke<PlannedStep[]>('cmd_plan_pipeline', {
        targetColumns: effectiveTargets,
        objective: effectiveObj,
        algorithm: effectiveAlgo,
        trainingMode: trainingMode,
        multiModelCandidates: multiModelCandidates,
        userOverrodeWarning,
        secondaryFiles: secondaryFiles.map((f) => f.filePath),
      })

      let finalSteps = steps.map((s) => ({ ...s, status: 'pending' as StepStatus }))

      if (trainingMode === 'multi' && !finalSteps.some((s) => s.step_type === 'model_comparison')) {
        const trainIdx = finalSteps.findIndex((s) => s.step_type === 'training')
        const insertPos = trainIdx !== -1 ? trainIdx + 1 : finalSteps.length
        const candidateNames =
          multiModelCandidates.length > 0 ? multiModelCandidates.join(', ') : 'Kandidat Multi-Model'
        const comparisonStep: PlannedStep = {
          id: 'step-model-comparison',
          step_type: 'model_comparison',
          step_name: 'Perbandingan Model (Multi-Model)',
          step_order: insertPos + 1,
          reason: `Evaluasi 5-fold cross-validation empiris pada ${candidateNames} untuk memilih model terbaik.`,
          status: 'pending',
          recommended_technique: '5-Fold Cross Validation',
          technique_reason: 'Evaluasi empiris kandidat model pada data train',
          parameters: [
            {
              key: 'candidates',
              label: 'Kandidat Algoritma',
              description: 'Daftar algoritma yang dievaluasi dalam 5-Fold Cross Validation',
              param_type: 'list',
              value: multiModelCandidates,
              default: multiModelCandidates,
              options: multiModelCandidates,
            },
          ],
        }
        finalSteps.splice(insertPos, 0, comparisonStep)
        finalSteps.forEach((s, idx) => {
          s.step_order = idx + 1
        })
      }

      set({
        previewPlan: finalSteps,
        isPlanningPreview: false,
        planningPreviewError: null,
      })
    } catch (err) {
      console.error('buildPreviewPlan error:', err)
      set({
        isPlanningPreview: false,
        planningPreviewError: String(err),
      })
    }
  },

  confirmPreviewPlan: () => {
    const { previewPlan, targetColumns, targetColumn, objectiveSpec } = get()
    const effTargets = objectiveSpec?.target_column
      ? [objectiveSpec.target_column]
      : targetColumns.length > 0
      ? targetColumns
      : targetColumn
      ? [targetColumn]
      : []

    set({
      plannedSteps: previewPlan,
      targetColumns: effTargets,
      targetColumn: effTargets[0] ?? null,
      interviewPhase: 'done',
      isInterviewDone: true,
    })
    get().recordPersistedMutation()
  },
})
