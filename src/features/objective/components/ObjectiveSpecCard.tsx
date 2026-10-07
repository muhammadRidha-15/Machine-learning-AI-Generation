import { useState, useEffect } from 'react'
import { LuArrowRight, LuLoaderCircle } from 'react-icons/lu'
import { usePipelineStore } from '../../../stores/pipeline'
import { getAlgorithmsByCategory } from '../../../types/algorithms'
import type { ObjectiveSpec } from '../interview.types'
import {
  ObjectiveSpecHeader,
  AlgorithmSelectionGrid,
  TrainingStrategySection,
  PipelinePlanPreview,
} from './spec-card'

export interface ObjectiveSpecCardProps {
  spec: ObjectiveSpec
  onEdit?: () => void
  onConfirm?: () => void
  isConfirmLoading?: boolean
  showActions?: boolean
  confirmText?: string
  showAlgoExpand?: boolean
}

export function ObjectiveSpecCard({
  spec,
  onEdit,
  onConfirm,
  isConfirmLoading = false,
  showActions = true,
  confirmText = 'Setuju & Jalankan Pipeline',
  showAlgoExpand = true,
}: ObjectiveSpecCardProps) {
  const [isAlgoExpanded, setIsAlgoExpanded] = useState(false)
  const [selectedToAdd, setSelectedToAdd] = useState('')

  const selectedAlgorithm = usePipelineStore((s) => s.algorithm)
  const setSelectedAlgorithm = usePipelineStore((s) => s.setSelectedAlgorithm)
  const recommendation = usePipelineStore((s) => s.algorithmRecommendation)
  const datasetAlgorithmCandidates = usePipelineStore((s) => s.datasetAlgorithmCandidates)
  const datasetProfile = usePipelineStore((s) => s.datasetProfile)
  const goalMode = usePipelineStore((s) => s.goalMode)

  const trainingMode = usePipelineStore((s) => s.trainingMode)
  const setTrainingMode = usePipelineStore((s) => s.setTrainingMode)
  const multiModelCandidates = usePipelineStore((s) => s.multiModelCandidates)
  const setMultiModelCandidates = usePipelineStore((s) => s.setMultiModelCandidates)
  const tuningMode = usePipelineStore((s) => s.tuningMode)
  const setTuningMode = usePipelineStore((s) => s.setTuningMode)

  const isPlanningPreview = usePipelineStore((s) => s.isPlanningPreview)
  const previewPlan = usePipelineStore((s) => s.previewPlan)
  const planningPreviewError = usePipelineStore((s) => s.planningPreviewError)
  const buildPreviewPlan = usePipelineStore((s) => s.buildPreviewPlan)

  const currentDisplayAlgo = selectedAlgorithm || spec.algorithm || recommendation?.algorithm || 'Auto Select'

  const normProbType = (spec.problem_type || datasetProfile?.problem_type || '').toLowerCase()
  const isClustering = normProbType === 'clustering' || normProbType === 'unsupervised' || goalMode === 'whole_data'
  const isRegression = !isClustering && normProbType === 'regression'

  const manualOptions = isClustering
    ? [
        ...getAlgorithmsByCategory('clustering').map((a) => a.name),
        ...getAlgorithmsByCategory('anomaly_detection').map((a) => a.name),
      ]
    : isRegression
    ? getAlgorithmsByCategory('regression').map((a) => a.name)
    : getAlgorithmsByCategory('classification').map((a) => a.name)

  const defaultList = isRegression
    ? ['Ridge', 'Random Forest Regressor', 'Gradient Boosting Regressor']
    : ['Logistic Regression', 'Random Forest Classifier', 'Gradient Boosting Classifier']

  useEffect(() => {
    if (multiModelCandidates.length === 0) {
      const primary = currentDisplayAlgo !== 'Auto Select' ? currentDisplayAlgo : defaultList[0]
      const initial = Array.from(new Set([primary, ...defaultList]))
      setMultiModelCandidates(initial)
    }
  }, [currentDisplayAlgo, defaultList, multiModelCandidates.length, setMultiModelCandidates])

  const category = isRegression ? 'regression' : isClustering ? 'clustering' : 'classification'
  const availableAlgMeta = getAlgorithmsByCategory(category)
  const availableToAdd = availableAlgMeta
    .map((a) => a.name)
    .filter((name) => !multiModelCandidates.includes(name))

  const handleRemoveCandidate = (nameToRemove: string) => {
    if (multiModelCandidates.length <= 2) return
    setMultiModelCandidates(multiModelCandidates.filter((c) => c !== nameToRemove))
  }

  const handleAddCandidate = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value
    if (val && !multiModelCandidates.includes(val)) {
      setMultiModelCandidates([...multiModelCandidates, val])
      setSelectedToAdd('')
    }
  }

  const getConfidenceScore = (name: string): number => {
    const recName = recommendation?.algorithm?.toLowerCase() || spec.algorithm?.toLowerCase() || ''
    const lowerName = name.toLowerCase()
    if (recName && (lowerName.includes(recName) || recName.includes(lowerName))) return 95
    if (lowerName.includes('random forest') || lowerName.includes('xgboost') || lowerName.includes('lightgbm')) return 88
    if (lowerName.includes('decision tree') || lowerName.includes('logistic') || lowerName.includes('linear regression')) return 76
    if (lowerName.includes('svm') || lowerName.includes('svr') || lowerName.includes('kmeans') || lowerName.includes('hierarchical')) return 64
    if (lowerName.includes('naive bayes') || lowerName.includes('knn') || lowerName.includes('gmm')) return 52
    return 60
  }

  const getExplanation = (name: string, isTopRec: boolean): string => {
    if (isTopRec && recommendation?.explanation) return recommendation.explanation
    const lowerName = name.toLowerCase()
    if (lowerName.includes('random forest')) return 'Sangat unggul untuk data tabular dengan relasi non-linear, tahan terhadap outlier.'
    if (lowerName.includes('xgboost')) return 'Akurasi sangat tinggi untuk pola data kompleks dan fitur heterogen.'
    if (lowerName.includes('decision tree')) return 'Struktur pohon keputusan sangat mudah diinterpretasikan.'
    if (lowerName.includes('logistic') || lowerName.includes('linear regression')) return 'Model linier sederhana yang cepat dan efisien sebagai baseline.'
    if (lowerName.includes('svm') || lowerName.includes('svr')) return 'Efektif pada dataset berdimensi tinggi.'
    if (lowerName.includes('naive bayes')) return 'Komputasi sangat cepat dan ringan untuk baseline awal.'
    if (lowerName.includes('kmeans') || lowerName.includes('hierarchical') || lowerName.includes('gmm')) return 'Cocok untuk segmentasi data tanpa supervisi label target.'
    if (lowerName.includes('knn')) return 'Sederhana dan fleksibel tanpa asumsi distribusi data.'
    return 'Model alternatif dengan karakteristik standar untuk pengujian pembanding.'
  }

  const scoredAlgorithms =
    datasetAlgorithmCandidates.length > 0
      ? datasetAlgorithmCandidates.map((c) => ({
          name: c.name,
          isTopRec: c.is_recommended,
          confidence: c.confidence,
          explanation: c.explanation,
        }))
      : manualOptions
          .map((name) => {
            const recName = spec.algorithm?.toLowerCase() || recommendation?.algorithm?.toLowerCase() || ''
            const lowerName = name.toLowerCase()
            const isTopRec = recName ? lowerName === recName || recName.includes(lowerName) : false
            const confidence = isTopRec ? 95 : getConfidenceScore(name)
            const explanation = getExplanation(name, isTopRec)
            return { name, isTopRec, confidence, explanation }
          })
          .sort((a, b) => b.confidence - a.confidence)

  const isActionDisabled = isConfirmLoading || isPlanningPreview

  return (
    <div
      style={{
        marginTop: '12px',
        padding: '16px',
        backgroundColor: 'var(--color-ground)',
        border: '1px solid var(--color-primary)',
        borderRadius: '12px',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
      }}
    >
      {/* ── 1. Header & Summary Grid ── */}
      <ObjectiveSpecHeader
        spec={spec}
        currentDisplayAlgo={currentDisplayAlgo}
        showAlgoExpand={showAlgoExpand}
        isAlgoExpanded={isAlgoExpanded}
        onToggleAlgoExpand={() => setIsAlgoExpanded((prev) => !prev)}
      />

      {/* ── 2. Expanded Grid Kandidat Algoritma ── */}
      {showAlgoExpand && isAlgoExpanded && (
        <AlgorithmSelectionGrid
          scoredAlgorithms={scoredAlgorithms}
          selectedAlgorithm={selectedAlgorithm}
          currentDisplayAlgo={currentDisplayAlgo}
          onSelectAlgorithm={setSelectedAlgorithm}
        />
      )}

      {/* ── 3. Strategi Pelatihan & Hyperparameter Tuning ── */}
      <TrainingStrategySection
        trainingMode={trainingMode}
        setTrainingMode={setTrainingMode}
        multiModelCandidates={multiModelCandidates}
        currentDisplayAlgo={currentDisplayAlgo}
        availableToAdd={availableToAdd}
        selectedToAdd={selectedToAdd}
        onSelectToAdd={setSelectedToAdd}
        onRemoveCandidate={handleRemoveCandidate}
        onAddCandidate={handleAddCandidate}
        tuningMode={tuningMode}
        setTuningMode={setTuningMode}
      />

      {/* ── 4. Vertical Pipeline Plan Preview (hanya saat proses review) ── */}
      {showActions && (
        <PipelinePlanPreview
          isPlanningPreview={isPlanningPreview}
          previewPlan={previewPlan}
          planningPreviewError={planningPreviewError}
          onRetry={() => void buildPreviewPlan()}
        />
      )}

      {/* ── 5. Action Bar ── */}
      {showActions && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '10px', paddingTop: '4px' }}>
          {onEdit && (
            <button
              onClick={onEdit}
              style={{
                padding: '8px 14px',
                fontSize: '12px',
                fontWeight: 500,
                color: 'var(--color-text-primary)',
                backgroundColor: 'var(--color-surface)',
                border: '1px solid var(--color-border)',
                borderRadius: '8px',
                cursor: 'pointer',
              }}
            >
              Ubah / Tanya Lagi
            </button>
          )}
          {onConfirm && (
            <button
              onClick={onConfirm}
              disabled={isActionDisabled}
              style={{
                padding: '8px 18px',
                fontSize: '12px',
                fontWeight: 600,
                color: 'white',
                backgroundColor: 'var(--color-primary)',
                border: 'none',
                borderRadius: '8px',
                cursor: isActionDisabled ? 'not-allowed' : 'pointer',
                opacity: isActionDisabled ? 0.6 : 1,
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                transition: 'background-color 150ms ease-out',
              }}
            >
              {isConfirmLoading || isPlanningPreview ? (
                <>
                  <LuLoaderCircle style={{ width: '14px', height: '14px', animation: 'spin 1s linear infinite' }} />
                  Memproses...
                </>
              ) : (
                <>
                  {confirmText}
                  <LuArrowRight style={{ width: '14px', height: '14px' }} />
                </>
              )}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
