import { tauriInvoke } from '../../shared/utils/tauri'
import type { StateCreator } from 'zustand'
import type { DatasetAlgorithmCandidate, RecommendedAlgorithm, PlannedStep } from '../../types'
import type { AlgorithmSlice, PipelineStore } from './types'

export const createAlgorithmSlice: StateCreator<
  PipelineStore,
  [],
  [],
  AlgorithmSlice
> = (set, get) => ({
  algorithm: null,
  planMode: 'not_selected',
  trainingMode: 'multi',
  multiModelCandidates: [],
  algorithmRecommendation: null,
  datasetAlgorithmCandidates: [],
  algorithmValidationResult: null,
  isValidatingAlgorithm: false,
  isRecommendingAlgorithm: false,
  userOverrodeWarning: false,
  isAlgorithmLocked: false,
  setPlanMode: (mode) => {
    set({ planMode: mode })
    get().recordPersistedMutation()
  },
  setTrainingMode: (mode) => {
    if (get().isApplyingAlgorithmChange) return
    set({ trainingMode: mode })
    get().recordPersistedMutation()
    const { previewPlan, multiModelCandidates } = get()
    if (!previewPlan || previewPlan.length === 0) return

    if (mode === 'single') {
      const filtered = previewPlan.filter((s) => s.step_type !== 'model_comparison')
      const reindexed = filtered.map((s, idx) => ({ ...s, step_order: idx + 1 }))
      set({ previewPlan: reindexed })
    } else if (mode === 'multi' && !previewPlan.some((s) => s.step_type === 'model_comparison')) {
      const trainIdx = previewPlan.findIndex((s) => s.step_type === 'training')
      const insertPos = trainIdx !== -1 ? trainIdx + 1 : previewPlan.length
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
      const updated = [...previewPlan]
      updated.splice(insertPos, 0, comparisonStep)
      const reindexed = updated.map((s, idx) => ({ ...s, step_order: idx + 1 }))
      set({ previewPlan: reindexed })
    }
  },
  setMultiModelCandidates: (candidates) => {
    if (get().isApplyingAlgorithmChange) return
    set({ multiModelCandidates: candidates })
    get().recordPersistedMutation()
    const { previewPlan } = get()
    if (!previewPlan || previewPlan.length === 0) return
    const compIdx = previewPlan.findIndex((s) => s.step_type === 'model_comparison')
    if (compIdx !== -1) {
      const candidateNames = candidates.length > 0 ? candidates.join(', ') : 'Kandidat Multi-Model'
      const updated = [...previewPlan]
      updated[compIdx] = {
        ...updated[compIdx],
        reason: `Evaluasi 5-fold cross-validation empiris pada ${candidateNames} untuk memilih model terbaik.`,
        parameters: [
          {
            key: 'candidates',
            label: 'Kandidat Algoritma',
            description: 'Daftar algoritma yang dievaluasi dalam 5-Fold Cross Validation',
            param_type: 'list',
            value: candidates,
            default: candidates,
            options: candidates,
          },
        ],
      }
      set({ previewPlan: updated })
    }
  },
  setSelectedAlgorithm: (algo) => {
    if (get().isApplyingAlgorithmChange) return
    set({ algorithm: algo })
    get().recordPersistedMutation()
  },
  lockAlgorithm: () => set({ isAlgorithmLocked: true }),
  unlockAlgorithm: () => set({ isAlgorithmLocked: false }),

  fetchDatasetAlgorithms: async () => {
    const { projectGeneration, objectiveSpec } = get()
    try {
      const candidates = await tauriInvoke<DatasetAlgorithmCandidate[]>('cmd_get_dataset_algorithms')
      if (get().projectGeneration !== projectGeneration || get().objectiveSpec !== objectiveSpec) return
      set({ datasetAlgorithmCandidates: candidates })
    } catch (e) {
      console.warn('Failed to fetch dataset algorithm candidates:', e)
    }
  },

  recommendAlgorithm: async () => {
    const { objective, targetColumn, datasetProfile, goalMode, projectGeneration } = get()
    if (get().isApplyingAlgorithmChange || get().objectiveSpec) return get().algorithm
    const initialAlgorithm = get().algorithm
    const current = () => get().projectGeneration === projectGeneration && !get().objectiveSpec && !get().isApplyingAlgorithmChange && get().algorithm === initialAlgorithm
    if (!goalMode || !datasetProfile) return null

    const objectiveText = objective || (targetColumn ? `Prediksi kolom ${targetColumn}` : 'Analisis dataset')

    set({ algorithmRecommendation: null, isRecommendingAlgorithm: true })
    try {
      const rec = await tauriInvoke<RecommendedAlgorithm>('cmd_recommend_algorithm', { objective: objectiveText })
      if (!current()) return null
      set({ algorithmRecommendation: rec, algorithm: rec.algorithm, isRecommendingAlgorithm: false })
      return rec.algorithm
    } catch (e) {
      console.warn('AI recommendation fallback:', e)
      const probType = (datasetProfile.problem_type || '').toLowerCase()
      const fallbackAlgo = (probType === 'clustering' || probType === 'unsupervised' || goalMode === 'whole_data')
        ? 'K-Means Clustering'
        : probType === 'regression'
        ? 'Random Forest Regressor'
        : 'Random Forest'

      if (!current()) return null
      set({
        algorithmRecommendation: {
          algorithm: fallbackAlgo,
          confidence: 'Sedang',
          explanation: 'Rekomendasi fallback digunakan karena rekomendasi AI belum tersedia. Algoritma dipilih berdasarkan tipe masalah dataset.',
        },
        algorithm: fallbackAlgo,
        isRecommendingAlgorithm: false,
      })
      return fallbackAlgo
    } finally {
      if (get().projectGeneration === projectGeneration) set({ isRecommendingAlgorithm: false })
    }
  },

  validateAlgorithm: async (algo: string) => {
    set({ isValidatingAlgorithm: true, algorithmValidationResult: null })
    try {
      const result = await tauriInvoke<string>('cmd_validate_algorithm', { algorithm: algo })
      const isOk = result.trim().toUpperCase() === 'OK'
      set({ algorithmValidationResult: result, isValidatingAlgorithm: false })
      return isOk
    } catch (e) {
      set({ isValidatingAlgorithm: false })
      console.error('validateAlgorithm error:', e)
      return false
    }
  },

  overrideWarning: () => set({ userOverrodeWarning: true }),
})
