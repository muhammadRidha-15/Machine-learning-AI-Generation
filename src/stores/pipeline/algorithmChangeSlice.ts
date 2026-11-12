import type { StateCreator } from 'zustand'
import { applyAlgorithmChange } from '../../features/objective/algorithmChange.service'
import type { PipelineStore, AlgorithmChangeSlice } from './types'

export const createAlgorithmChangeSlice: StateCreator<PipelineStore, [], [], AlgorithmChangeSlice> = (set, get) => ({
  isApplyingAlgorithmChange: false,
  applyAlgorithmDraft: async (spec, context, confirmed) => {
    const before = get()
    if (before.isApplyingAlgorithmChange || before.isLoading || before.isPlanningPreview || before.regeneratingStepIds.length) {
      throw new Error('Tunggu operasi pipeline selesai, lalu coba Ubah lagi.')
    }
    const generation = before.projectGeneration
    set({ isApplyingAlgorithmChange: true, isLoading: true, error: null })
    try {
      const result = await applyAlgorithmChange(spec, context, confirmed)
      if (get().projectGeneration !== generation || get().objectiveSpec !== before.objectiveSpec) {
        throw new Error('Workspace berubah. Buka kembali proyek aktif untuk memuat kondisi terbaru.')
      }
      if (!result.reset_required) return false
      const steps = result.steps.map(step => ({ ...step, status: 'pending' as const }))
      const confirmedPipeline = before.plannedSteps.length > 0
      set({
        objectiveSpec: result.spec,
        algorithm: result.spec.algorithm ?? null,
        trainingMode: result.spec.training_mode ?? 'single',
        multiModelCandidates: result.spec.multi_model_candidates ?? [],
        ...(result.reset_required ? {
          plannedSteps: confirmedPipeline ? steps : [],
          previewPlan: steps,
          previewPlanContext: null,
          steps: [], activeStepId: null, customStepReview: null,
          csvPath: before.csvPath, datasetProfile: result.profile,
          artifactSnapshotLease: null,
          persistedPayload: { ...before.persistedPayload, scripts: [], executionResults: [], artifacts: [], jupyter: { replayManifest: null, checkpoints: [] } },
          currentSession: before.currentSession ? { ...before.currentSession, algorithm: result.spec.algorithm ?? null, final_accuracy: null } : null,
        } : {}),
      })
      get().recordPersistedMutation()
      return result.reset_required
    } finally {
      if (get().projectGeneration === generation) set({ isApplyingAlgorithmChange: false, isLoading: false })
    }
  },
})
