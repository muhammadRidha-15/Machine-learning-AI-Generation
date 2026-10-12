import { useState, useEffect } from 'react'
import { LuArrowRight, LuLoaderCircle, LuZap, LuLayers, LuX } from 'react-icons/lu'
import { IoBulbSharp } from 'react-icons/io5'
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
  isPlanningPreview?: boolean
  showActions?: boolean
  confirmText?: string
}

export function ObjectiveSpecCard({
  spec,
  onEdit,
  onConfirm,
  isConfirmLoading = false,
  showActions = true,
  confirmText = 'Setuju & Jalankan Pipeline',
}: ObjectiveSpecCardProps) {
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
      if (spec.multi_model_candidates && spec.multi_model_candidates.length > 0) {
        setMultiModelCandidates(spec.multi_model_candidates)
      } else {
        const primary = currentDisplayAlgo !== 'Auto Select' ? currentDisplayAlgo : defaultList[0]
        const initial = Array.from(new Set([primary, ...defaultList]))
        setMultiModelCandidates(initial)
      }
    }
  }, [currentDisplayAlgo, defaultList, multiModelCandidates.length, setMultiModelCandidates, spec.multi_model_candidates])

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
        borderRadius: 'var(--radius-lg)',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
      }}
    >
      {/* ── 1. Header & Summary Grid ── */}
      <ObjectiveSpecHeader spec={spec} currentDisplayAlgo={currentDisplayAlgo} />

      {/* ── 2. Single/Multi Model Strategy Card ── */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
          padding: '12px 16px',
          borderRadius: 'var(--radius-md)',
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
            Pilih Strategi Pelatihan:
          </span>
          {trainingMode === 'multi' && (
            <span style={{ fontSize: '12px', color: 'var(--color-text-tertiary)' }}>5-Fold Cross Validation</span>
          )}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '8px' }}>
          {/* Single Model Option */}
          <div
            onClick={() => setTrainingMode('single')}
            style={{
              padding: '10px 12px',
              borderRadius: 'var(--radius-md)',
              border: trainingMode === 'single' ? '2px solid var(--color-primary)' : '1px solid var(--color-border-subtle)',
              backgroundColor: trainingMode === 'single' ? 'var(--color-primary-subtle)' : 'var(--color-ground)',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              gap: '4px',
              transition: 'all 0.15s ease',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <LuZap size={14} color={trainingMode === 'single' ? 'var(--color-primary)' : 'var(--color-text-secondary)'} />
              <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-primary)' }}>Satu Model</span>
            </div>
            <span style={{ fontSize: '12px', color: 'var(--color-text-secondary)', lineHeight: 1.3 }}>
              Latih langsung model terpilih ({currentDisplayAlgo}).
            </span>
          </div>

          {/* Multi Model Option */}
          <div
            onClick={() => setTrainingMode('multi')}
            style={{
              padding: '10px 12px',
              borderRadius: 'var(--radius-md)',
              border: trainingMode === 'multi' ? '2px solid var(--color-primary)' : '1px solid var(--color-border-subtle)',
              backgroundColor: trainingMode === 'multi' ? 'var(--color-primary-subtle)' : 'var(--color-ground)',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              gap: '4px',
              position: 'relative',
              transition: 'all 0.15s ease',
            }}
          >
            <span
              style={{
                position: 'absolute',
                top: '-7px',
                right: '8px',
                fontSize: '10px',
                fontWeight: 700,
                color: '#ffffff',
                backgroundColor: 'var(--color-primary)',
                padding: '2px 8px',
                borderRadius: 'var(--radius-full)',
                textTransform: 'uppercase',
              }}
            >
              Recommended
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <LuLayers size={14} color={trainingMode === 'multi' ? 'var(--color-primary)' : 'var(--color-text-secondary)'} />
              <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-primary)' }}>Multi-Model</span>
            </div>
            <span style={{ fontSize: '12px', color: 'var(--color-text-secondary)', lineHeight: 1.3 }}>
              Evaluasi empiris kandidat via 5-Fold CV.
            </span>
          </div>
        </div>

        {/* Multi-Model Candidates List if active */}
        {trainingMode === 'multi' && (
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--color-ground)',
              border: '1px solid var(--color-border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              marginTop: '4px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-secondary)' }}>
                Kandidat yang Dievaluasi ({multiModelCandidates.length})
              </span>
              <span style={{ fontSize: '12px', color: 'var(--color-text-tertiary)' }}>Min. 2 model</span>
            </div>

            {/* Chips */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {multiModelCandidates.map((cand) => (
                <div
                  key={cand}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '4px 8px',
                    borderRadius: 'var(--radius-xs)',
                    backgroundColor: 'var(--color-surface)',
                    border: '1px solid var(--color-border)',
                    fontSize: '12px',
                    fontWeight: 500,
                    color: 'var(--color-text-primary)',
                  }}
                >
                  <span>{cand}</span>
                  {multiModelCandidates.length > 2 && (
                    <button
                      onClick={() => handleRemoveCandidate(cand)}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'var(--color-text-tertiary)',
                        cursor: 'pointer',
                        padding: 0,
                        display: 'flex',
                        alignItems: 'center',
                      }}
                      title="Hapus kandidat"
                    >
                      <LuX size={12} />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {/* Add Candidate Dropdown */}
            {availableToAdd.length > 0 && (
              <div style={{ marginTop: '2px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <select
                  value={selectedToAdd}
                  onChange={handleAddCandidate}
                  style={{
                    flex: 1,
                    padding: '6px 8px',
                    borderRadius: 'var(--radius-xs)',
                    border: '1px solid var(--color-border)',
                    backgroundColor: 'var(--color-surface)',
                    color: 'var(--color-text-primary)',
                    fontSize: '12px',
                    cursor: 'pointer',
                  }}
                >
                  <option value="">+ Tambah Kandidat Lain...</option>
                  {availableToAdd.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '6px', marginTop: '2px' }}>
          <IoBulbSharp style={{ fontSize: '14px', color: '#eab308', flexShrink: 0, marginTop: '2px' }} />
          <p style={{ margin: 0, fontSize: '12px', color: 'var(--color-text-secondary)', fontStyle: 'italic', lineHeight: 1.3 }}>
            {trainingMode === 'multi'
              ? 'Pada mode multi-model, setiap kandidat akan diuji dengan 5-fold cross-validation pada data latih. Model terbaik otomatis dipilih dan disimpan.'
              : 'Pilihan algoritma tunggal akan langsung dilatih pada pipeline.'}
          </p>
        </div>
      </div>

      {/* ── 3. Algorithm Selection Grid (Always Visible) ── */}
      <AlgorithmSelectionGrid
        scoredAlgorithms={scoredAlgorithms}
        selectedAlgorithm={selectedAlgorithm}
        currentDisplayAlgo={currentDisplayAlgo}
        onSelectAlgorithm={setSelectedAlgorithm}
        isMultiModel={trainingMode === 'multi'}
      />

      {/* ── 4. Hyperparameter Tuning ── */}
      <TrainingStrategySection
        tuningMode={tuningMode}
        setTuningMode={setTuningMode}
      />

      {/* ── 5. Vertical Pipeline Plan Preview ── */}
      {showActions && (
        <PipelinePlanPreview
          isPlanningPreview={isPlanningPreview}
          previewPlan={previewPlan}
          planningPreviewError={planningPreviewError}
          onRetry={() => void buildPreviewPlan()}
          onBuildPlan={() => void buildPreviewPlan()}
        />
      )}

      {/* ── 6. Action Bar ── */}
      {showActions && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '8px', paddingTop: '4px' }}>
          {onEdit && (
            <button
              onClick={onEdit}
              style={{
                padding: '8px 16px',
                fontSize: '12px',
                fontWeight: 500,
                color: 'var(--color-text-primary)',
                backgroundColor: 'var(--color-surface)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                cursor: 'pointer',
              }}
            >
              Ubah / Tanya Lagi
            </button>
          )}
          {onConfirm && !isPlanningPreview && previewPlan.length > 0 && (
            <button
              onClick={onConfirm}
              disabled={isActionDisabled}
              style={{
                padding: '8px 20px',
                fontSize: '12px',
                fontWeight: 600,
                color: 'white',
                backgroundColor: 'var(--color-primary)',
                border: 'none',
                borderRadius: 'var(--radius-md)',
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
