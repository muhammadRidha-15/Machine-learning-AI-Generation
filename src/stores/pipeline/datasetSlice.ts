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
  targetColumn: null,
  targetColumns: [],
  objective: '',
  goalMode: null,
  objectiveExplanation: null,
  isInterpretingObjective: false,
  setTargetColumn: (col) => set({ targetColumn: col }),
  setObjective: (val) => set({ objective: val }),

  uploadCSV: async (path) => {
    set({ isLoading: true, error: null })
    try {
      const profile = await tauriInvoke<DatasetProfile>('cmd_upload_csv', { path })
      const initialTarget = profile.target_candidates && profile.target_candidates.length > 0 ? profile.target_candidates[0] : null
      const initialTargets = initialTarget ? [initialTarget] : []

      set({
        csvPath: path,
        datasetProfile: profile,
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
