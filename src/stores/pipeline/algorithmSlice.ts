import { tauriInvoke } from '../../shared/utils/tauri'
import type { StateCreator } from 'zustand'
import type { DatasetAlgorithmCandidate, RecommendedAlgorithm } from '../../types'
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
  tuningMode: 'balanced',
  algorithmRecommendation: null,
  datasetAlgorithmCandidates: [],
  algorithmValidationResult: null,
  isValidatingAlgorithm: false,
  isRecommendingAlgorithm: false,
  userOverrodeWarning: false,
  isAlgorithmLocked: false,
  setPlanMode: (mode) => set({ planMode: mode }),
  setTrainingMode: (mode) => set({ trainingMode: mode }),
  setMultiModelCandidates: (candidates) => set({ multiModelCandidates: candidates }),
  setTuningMode: (mode) => set({ tuningMode: mode }),
  setSelectedAlgorithm: (algo) => set({ algorithm: algo }),
  lockAlgorithm: () => set({ isAlgorithmLocked: true }),
  unlockAlgorithm: () => set({ isAlgorithmLocked: false }),

  fetchDatasetAlgorithms: async () => {
    try {
      const candidates = await tauriInvoke<DatasetAlgorithmCandidate[]>('cmd_get_dataset_algorithms')
      set({ datasetAlgorithmCandidates: candidates })
    } catch (e) {
      console.warn('Failed to fetch dataset algorithm candidates:', e)
    }
  },

  recommendAlgorithm: async () => {
    const { objective, targetColumn, datasetProfile, goalMode } = get()
    if (!goalMode || !datasetProfile) return null

    const objectiveText = objective || (targetColumn ? `Prediksi kolom ${targetColumn}` : 'Analisis dataset')

    set({ algorithmRecommendation: null, algorithm: null, isRecommendingAlgorithm: true })
    try {
      const rec = await tauriInvoke<RecommendedAlgorithm>('cmd_recommend_algorithm', { objective: objectiveText })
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
