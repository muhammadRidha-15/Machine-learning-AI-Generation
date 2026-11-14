import { useEffect, useRef, useState } from 'react'
import { usePipelineStore } from '../../../stores/pipeline'
import { getAlgorithmChangeContext, type AlgorithmChangeContext } from '../algorithmChange.service'
import type { ObjectiveSpec } from '../interview.types'
import { getAlgorithmStrategyError } from '../algorithmStrategy'

interface Draft { algorithm: string; mode: 'single' | 'multi'; candidates: string[] }
const sameDraft = (a: Draft, b: Draft) => a.algorithm === b.algorithm && a.mode === b.mode &&
  (a.mode === 'single' || [...a.candidates].sort().join('\n') === [...b.candidates].sort().join('\n'))

export function useAlgorithmDraft(spec: ObjectiveSpec, externallyBusy: boolean) {
  const store = usePipelineStore()
  const activeSpec = store.objectiveSpec ?? spec
  const isClustering = ['clustering', 'unsupervised'].includes(activeSpec.problem_type.toLowerCase()) || store.goalMode === 'whole_data'
  const isRegression = !isClustering && activeSpec.problem_type.toLowerCase() === 'regression'
  const activeAlgorithm = store.algorithm ?? activeSpec.algorithm ?? ''
  const defaults = isRegression ? ['Ridge', 'Random Forest Regressor', 'Gradient Boosting Regressor']
    : ['Logistic Regression', 'Random Forest Classifier', 'Gradient Boosting Classifier']
  const active: Draft = {
    algorithm: activeAlgorithm,
    mode: isClustering ? 'single' : activeSpec.training_mode ?? 'single',
    candidates: activeSpec.multi_model_candidates ?? store.multiModelCandidates,
  }
  const activeKey = JSON.stringify([store.projectGeneration, activeSpec, active])
  const [draft, setDraft] = useState(active)
  const [context, setContext] = useState<AlgorithmChangeContext | null>(null)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const inFlight = useRef(false)
  const generation = store.projectGeneration
  const identity = useRef(activeKey)
  identity.current = activeKey
  useEffect(() => { setDraft(active); setContext(null); setError(null); setChecking(false) }, [activeKey])
  const dirty = !sameDraft(active, draft)
  const validationError = getAlgorithmStrategyError(draft.algorithm, draft.mode, draft.candidates)
  const busy = externallyBusy || checking || store.isApplyingAlgorithmChange || store.isLoading || store.isPlanningPreview ||
    store.isRecommendingAlgorithm || store.regeneratingStepIds.length > 0

  const apply = async (confirmed = false) => {
    if (!dirty || busy || inFlight.current) return
    const requestKey = activeKey
    inFlight.current = true
    setChecking(true); setError(null); setInfo(null)
    try {
      if (validationError) throw new Error(validationError)
      const checked = confirmed && context ? context : await getAlgorithmChangeContext()
      if (identity.current !== requestKey || usePipelineStore.getState().projectGeneration !== generation) return
      if (store.currentSession && checked.session_id !== store.currentSession.id) throw new Error('Sesi aktif berubah. Buka kembali proyek sebelum menerapkan pilihan.')
      if (checked.training_started === null) throw new Error('TRAINING_STATE_UNKNOWN: Riwayat training proyek lama belum dapat dibuktikan. Jalankan training pada sesi ini atau mulai sesi baru.')
      if (checked.training_started && !confirmed) { setContext(checked); return }
      const reset = await store.applyAlgorithmDraft({ ...activeSpec, algorithm: draft.algorithm, training_mode: draft.mode, multi_model_candidates: draft.candidates }, checked, confirmed)
      if (usePipelineStore.getState().projectGeneration !== generation) return
      setContext(null)
      setInfo(reset ? 'Algoritma berhasil diubah. Pipeline disiapkan ulang; jalankan preprocessing, lalu tekan Jalankan pada training. Training belum dijalankan.' : null)
    } catch (e) {
      if (identity.current === requestKey) { setContext(null); setError(`Gagal mengubah algoritma. ${String(e)} Pilihan draft tetap tersedia; coba Ubah lagi.`) }
    } finally {
      inFlight.current = false
      if (usePipelineStore.getState().projectGeneration === generation) setChecking(false)
    }
  }

  return { activeSpec, activeAlgorithm, draft, dirty, busy, error, info, validationError, isClustering, isRegression,
    modalOpen: context !== null, applying: store.isApplyingAlgorithmChange || checking,
    edit: (next: Partial<Draft>) => { if (!busy) {
      setDraft(previous => ({ ...previous, ...next,
        ...(next.mode === 'multi' && previous.candidates.length === 0 ? { candidates: Array.from(new Set([activeAlgorithm, ...defaults].filter(Boolean))) } : {}),
      }))
      setError(null); setInfo(null)
    } },
    cancel: () => { if (!busy) { setDraft(active); setContext(null); setError(null); setInfo(null) } },
    closeModal: () => { if (!busy) setContext(null) }, apply,
  }
}
