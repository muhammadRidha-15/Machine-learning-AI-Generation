import { useState } from 'react'
import { LuPlay, LuLoaderCircle } from 'react-icons/lu'
import { usePipelineStore } from '../../../stores/pipeline'
import { AlgorithmWarningModal } from './AlgorithmWarningModal'
import { AlgorithmConfirmationModal } from './AlgorithmConfirmationModal'

export function PipelineHeaderActions() {
  const datasetProfile = usePipelineStore((s) => s.datasetProfile)
  const targetColumn = usePipelineStore((s) => s.targetColumn)
  const targetColumns = usePipelineStore((s) => s.targetColumns)
  const goalMode = usePipelineStore((s) => s.goalMode)
  const objective = usePipelineStore((s) => s.objective)
  const plannedSteps = usePipelineStore((s) => s.plannedSteps)
  const planPipeline = usePipelineStore((s) => s.planPipeline)
  const isLoading = usePipelineStore((s) => s.isLoading)

  const planMode = usePipelineStore((s) => s.planMode)
  const algorithm = usePipelineStore((s) => s.algorithm)
  const trainingMode = usePipelineStore((s) => s.trainingMode)
  const setTrainingMode = usePipelineStore((s) => s.setTrainingMode)
  const multiModelCandidates = usePipelineStore((s) => s.multiModelCandidates)
  const setMultiModelCandidates = usePipelineStore((s) => s.setMultiModelCandidates)
  const validateAlgorithm = usePipelineStore((s) => s.validateAlgorithm)
  const isValidatingAlgorithm = usePipelineStore((s) => s.isValidatingAlgorithm)
  const overrideWarning = usePipelineStore((s) => s.overrideWarning)
  const recommendation = usePipelineStore((s) => s.algorithmRecommendation)
  const setSelectedAlgorithm = usePipelineStore((s) => s.setSelectedAlgorithm)
  const isAlgorithmLocked = usePipelineStore((s) => s.isAlgorithmLocked)
  const lockAlgorithm = usePipelineStore((s) => s.lockAlgorithm)

  const error = usePipelineStore((s) => s.error)
  const clearError = usePipelineStore((s) => s.clearError)

  const isRecommendingAlgorithm = usePipelineStore((s) => s.isRecommendingAlgorithm)
  const recommendAlgorithm = usePipelineStore((s) => s.recommendAlgorithm)
  const runAllSteps = usePipelineStore((s) => s.runAllSteps)

  const [isWarningModalOpen, setIsWarningModalOpen] = useState(false)
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false)

  const effectiveTargets =
    goalMode === 'whole_data' || datasetProfile?.problem_type === 'clustering'
      ? []
      : targetColumns.length > 0
      ? targetColumns
      : targetColumn
      ? [targetColumn]
      : datasetProfile?.target_candidates ?? []

  const effectiveAlgorithm = planMode === 'auto' ? recommendation?.algorithm ?? null : algorithm
  const isPendingRecommendation = planMode === 'auto' && isRecommendingAlgorithm
  const canStart = Boolean(effectiveAlgorithm) || isPendingRecommendation

  const startPipeline = async (algo?: string | null) => {
    clearError()
    const finalAlgo = algo || effectiveAlgorithm
    if (finalAlgo) {
      setSelectedAlgorithm(finalAlgo)
    }

    const targetsToUse =
      effectiveTargets.length > 0
        ? effectiveTargets
        : datasetProfile?.target_candidates && datasetProfile.target_candidates.length > 0
        ? datasetProfile.target_candidates
        : []

    const effectiveObj =
      objective.trim() ||
      (targetsToUse.length > 0
        ? `Prediksi target ${targetsToUse.join(', ')}`
        : 'Analisis dataset dan bangun model Machine Learning')

    await planPipeline(targetsToUse, effectiveObj)
  }

  const handleStart = async () => {
    let algoToUse = effectiveAlgorithm

    if (!algoToUse && planMode === 'auto') {
      algoToUse = await recommendAlgorithm()
    }

    if (!algoToUse) return

    if (planMode === 'manual') {
      const isValid = await validateAlgorithm(algoToUse)
      if (!isValid) {
        setIsWarningModalOpen(true)
        return
      }
    }

    if (!isAlgorithmLocked) {
      setIsConfirmModalOpen(true)
      return
    }

    await startPipeline(algoToUse)
  }

  const handleStartAndRunAll = async () => {
    clearError()
    let algoToUse = effectiveAlgorithm

    if (!algoToUse && planMode === 'auto') {
      algoToUse = await recommendAlgorithm()
    }

    if (!algoToUse) return

    if (planMode === 'manual') {
      const isValid = await validateAlgorithm(algoToUse)
      if (!isValid) {
        setIsWarningModalOpen(true)
        return
      }
    }

    if (!isAlgorithmLocked) {
      lockAlgorithm()
    }

    if (algoToUse) {
      setSelectedAlgorithm(algoToUse)
    }

    const targetsToUse =
      effectiveTargets.length > 0
        ? effectiveTargets
        : datasetProfile?.target_candidates && datasetProfile.target_candidates.length > 0
        ? datasetProfile.target_candidates
        : []

    const effectiveObj =
      objective.trim() ||
      (targetsToUse.length > 0
        ? `Prediksi target ${targetsToUse.join(', ')}`
        : 'Analisis dataset dan bangun model Machine Learning')

    if (plannedSteps.length === 0 || plannedSteps.every((s) => s.step_type === 'load_data')) {
      await planPipeline(targetsToUse, effectiveObj)
    }

    void runAllSteps()
  }

  const handleConfirmLockAndStart = async () => {
    lockAlgorithm()
    setIsConfirmModalOpen(false)
    await startPipeline()
  }

  const handleKeepChoice = async () => {
    overrideWarning()
    setIsWarningModalOpen(false)
    if (!isAlgorithmLocked) {
      setIsConfirmModalOpen(true)
      return
    }
    await startPipeline()
  }

  const handleSwitchToRecommended = async () => {
    if (recommendation) {
      setSelectedAlgorithm(recommendation.algorithm)
    }
    setIsWarningModalOpen(false)
    if (!isAlgorithmLocked) {
      setIsConfirmModalOpen(true)
      return
    }
    await startPipeline()
  }

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px 24px',
        backgroundColor: 'var(--color-surface)',
        border: '1px solid var(--color-border)',
        borderRadius: '12px',
        textAlign: 'center',
      }}
    >
      {error && (
        <div
          style={{
            width: '100%',
            maxWidth: '480px',
            marginBottom: '16px',
            padding: '10px 14px',
            borderRadius: '8px',
            backgroundColor: 'rgba(239, 68, 68, 0.1)',
            border: '1px solid rgba(239, 68, 68, 0.3)',
            color: '#ef4444',
            fontSize: '13px',
            textAlign: 'left',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span>{error}</span>
          <button
            onClick={clearError}
            style={{
              background: 'none',
              border: 'none',
              color: '#ef4444',
              cursor: 'pointer',
              fontWeight: 600,
              fontSize: '12px',
              marginLeft: '8px',
            }}
          >
            Tutup
          </button>
        </div>
      )}

      <h3
        style={{
          fontSize: '15px',
          fontWeight: 600,
          color: 'var(--color-text-primary)',
          margin: '0 0 6px',
        }}
      >
        Pipeline Siap Dibuat
      </h3>
      <p
        style={{
          fontSize: '13px',
          color: 'var(--color-text-secondary)',
          margin: '0 0 16px',
          maxWidth: '420px',
          lineHeight: 1.5,
        }}
      >
        AI akan menganalisis dataset dan menyusun alur preprocessing yang relevan.
      </p>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', justifyContent: 'center' }}>
        <button
          onClick={handleStart}
          disabled={!canStart || isLoading || isValidatingAlgorithm || isPendingRecommendation}
          style={{
            padding: '12px 24px',
            borderRadius: '10px',
            border: 'none',
            backgroundColor: canStart ? 'var(--color-primary)' : 'var(--color-border)',
            color: canStart ? 'white' : 'var(--color-text-tertiary)',
            fontSize: '14px',
            fontWeight: 500,
            cursor: canStart && !isLoading && !isValidatingAlgorithm && !isPendingRecommendation ? 'pointer' : 'not-allowed',
            fontFamily: 'inherit',
            transition: 'all 150ms ease-out',
            opacity: isLoading || isValidatingAlgorithm || isPendingRecommendation ? 0.7 : 1,
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            minWidth: '160px',
          }}
        >
          {isLoading || isValidatingAlgorithm || isPendingRecommendation ? (
            <>
              <LuLoaderCircle size={18} className="animate-spin" />
              <span>
                {isValidatingAlgorithm
                  ? 'Memvalidasi Algoritma...'
                  : isPendingRecommendation
                  ? 'Menyiapkan Rekomendasi...'
                  : 'Menyiapkan Pipeline...'}
              </span>
            </>
          ) : (
            <>
              <LuPlay size={18} />
              <span>Mulai Pipeline</span>
            </>
          )}
        </button>

        <button
          onClick={handleStartAndRunAll}
          disabled={!canStart || isLoading || isValidatingAlgorithm || isPendingRecommendation}
          style={{
            padding: '12px 24px',
            borderRadius: '10px',
            border: '1px solid var(--color-primary,#3D7A5F)',
            backgroundColor: canStart ? 'var(--color-primary-subtle,#3D7A5F1A)' : 'var(--color-surface)',
            color: canStart ? 'var(--color-primary,#3D7A5F)' : 'var(--color-text-tertiary)',
            fontSize: '14px',
            fontWeight: 600,
            cursor: canStart && !isLoading && !isValidatingAlgorithm && !isPendingRecommendation ? 'pointer' : 'not-allowed',
            fontFamily: 'inherit',
            transition: 'all 150ms ease-out',
            opacity: isLoading || isValidatingAlgorithm || isPendingRecommendation ? 0.7 : 1,
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            minWidth: '220px',
          }}
          title="Susun pipeline dan jalankan seluruh step dari awal sampai akhir secara otomatis"
        >
          {isLoading ? (
            <>
              <LuLoaderCircle size={18} className="animate-spin" />
              <span>Menjalankan Otomatis...</span>
            </>
          ) : (
            <>
              <LuPlay size={18} />
              <span>Jalankan Semua Step Otomatis</span>
            </>
          )}
        </button>
      </div>
      {!canStart && (
        <span style={{ fontSize: '12px', color: 'var(--color-warning)', marginTop: '8px' }}>
          Pilih algoritma model terlebih dahulu
        </span>
      )}

      <AlgorithmWarningModal
        isOpen={isWarningModalOpen}
        onClose={() => setIsWarningModalOpen(false)}
        onKeepChoice={handleKeepChoice}
        onSwitchToRecommended={handleSwitchToRecommended}
      />

      <AlgorithmConfirmationModal
        isOpen={isConfirmModalOpen}
        onClose={() => setIsConfirmModalOpen(false)}
        onConfirm={handleConfirmLockAndStart}
        algorithmName={effectiveAlgorithm || 'Algoritma ML'}
        planMode={planMode === 'auto' ? 'auto' : 'manual'}
        trainingMode={trainingMode}
        onTrainingModeChange={setTrainingMode}
        candidates={multiModelCandidates}
        onCandidatesChange={setMultiModelCandidates}
        problemType={datasetProfile?.problem_type || 'classification'}
      />
    </div>
  )
}
