import { tauriInvoke } from '../../shared/utils/tauri'
import type { StateCreator } from 'zustand'
import type { DatasetProfile, ObjectiveResult } from '../../types'
import type { DatasetSlice, PipelineStore } from './types'

export const createDatasetSlice: StateCreator<
  PipelineStore,
  [],
  [],
  DatasetSlice
> = (set, get) => ({
  csvPath: null,
  datasetProfile: null,
  secondaryFiles: [],
  targetColumn: null,
  targetColumns: [],
  objective: '',
  goalMode: null,
  objectiveExplanation: null,
  isInterpretingObjective: false,
  multiFileModalState: null,
  setTargetColumn: (col) => set({ targetColumn: col }),
  setObjective: (val) => set({ objective: val }),
  setMultiFileModalState: (payload) => set({ multiFileModalState: payload }),

  addSecondaryFile: (filePath: string) => {
    const fileName = filePath.split(/[/\\]/).pop() || 'secondary.csv'
    set((state) => {
      if (state.secondaryFiles.some((f) => f.filePath === filePath) || filePath === state.csvPath) {
        return state
      }
      return {
        secondaryFiles: [...state.secondaryFiles, { filePath, fileName }],
      }
    })
  },

  removeSecondaryFile: (filePath: string) => {
    set((state) => ({
      secondaryFiles: state.secondaryFiles.filter((f) => f.filePath !== filePath),
    }))
  },

  confirmMultiFileIngestion: async ({ filePath, varName, mode }) => {
    const fileName = filePath.split(/[/\\]/).pop() || 'secondary.csv'
    const { plannedSteps, saveStepScript, insertStep, objective, interpretObjective } = get()

    // Ensure secondaryFiles list is updated in state
    set((state) => {
      const exists = state.secondaryFiles.some((f) => f.filePath === filePath)
      if (exists) return state
      return {
        secondaryFiles: [...state.secondaryFiles, { filePath, fileName }],
      }
    })

    const loadStep = plannedSteps.find((s) => s.step_type === 'load_data')

    // If pipeline is already planned (plannedSteps exists with backend steps)
    if (loadStep) {
      const cleanPrimaryPath = (get().csvPath || '').replace(/\\/g, '/')
      const currentScript = loadStep.generated_script || `import pandas as pd\n\ndf = pd.read_csv(r"${cleanPrimaryPath}")`
      const cleanSecPath = filePath.replace(/\\/g, '/')
      const appendLine = `\n${varName} = pd.read_csv(r"${cleanSecPath}")\nprint(f"Dataset sekunder (${varName}) berhasil di-load: {${varName}.shape[0]} baris, {${varName}.shape[1]} kolom")`
      const updatedScript = currentScript.includes(varName)
        ? currentScript
        : currentScript + appendLine

      await saveStepScript(loadStep.id, updatedScript)

      if (mode === 'merge') {
        const existingMerge = plannedSteps.find((s) => s.step_type === 'merge_data')
        if (!existingMerge) {
          const mergeScript = `import pandas as pd\n\n# Dynamic merge dataset utama (df) dan sekunder (${varName})\n# Menghindari duplikasi kolom dan suffix explosion\ndf = pd.merge(df, ${varName}, how='inner')\nprint(f"Dataset gabungan baru: {df.shape[0]} baris, {df.shape[1]} kolom")`
          const mergeReason = `Menggabungkan dataset utama (df) dan dataset sekunder (${varName}) menjadi satu data utuh agar seluruh informasi terintegrasi.`

          await insertStep({
            step_type: 'merge_data',
            step_name: 'Penggabungan Dataset (Merge)',
            target_position: 1,
            reason: mergeReason,
            generated_script: mergeScript,
          })
        }
      }
    }

    // Auto re-interpret objective if user already specified an objective
    if (objective && objective.trim().length > 0) {
      void interpretObjective(objective)
    }
  },

  uploadCSV: async (path) => {
    set({ isLoading: true, error: null })
    try {
      const profile = await tauriInvoke<DatasetProfile>('cmd_upload_csv', { path })
      const initialTarget = profile.target_candidates && profile.target_candidates.length > 0 ? profile.target_candidates[0] : null
      const initialTargets = initialTarget ? [initialTarget] : []

      set({
        csvPath: path,
        datasetProfile: profile,
        secondaryFiles: [],
        targetColumn: initialTarget,
        targetColumns: initialTargets,
        objective: '',
        goalMode: null,
        objectiveExplanation: null,
        isInterpretingObjective: false,
        algorithm: null,
        planMode: 'not_selected',
        algorithmRecommendation: null,
        datasetAlgorithmCandidates: [],
        algorithmValidationResult: null,
        isRecommendingAlgorithm: false,
        userOverrodeWarning: false,
        isAlgorithmLocked: false,
        plannedSteps: [],
        steps: [],
        activeStepId: null,
        chatHistory: [],
        pendingProposal: null,
      })
      void get().fetchDatasetAlgorithms()
    } catch (e) {
      set({ error: String(e) })
    } finally {
      set({ isLoading: false })
    }
  },

  interpretObjective: async (objective) => {
    set({ isInterpretingObjective: true, error: null, algorithmRecommendation: null, algorithm: null })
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
      void get().fetchDatasetAlgorithms()
      void get().recommendAlgorithm()
    } catch (e) {
      set({ error: String(e) })
    } finally {
      set({ isInterpretingObjective: false })
    }
  },
})
