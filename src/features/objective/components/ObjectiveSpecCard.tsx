import { useState, useEffect } from 'react'
import {
  LuCircleCheck,
  LuArrowRight,
  LuLoaderCircle,
  LuChevronDown,
  LuChevronUp,
  LuSparkles,
  LuZap,
  LuLayers,
  LuX,
  LuSlidersHorizontal,
} from 'react-icons/lu'
import { IoBulbSharp } from 'react-icons/io5'
import { usePipelineStore } from '../../../stores/pipeline'
import { getAlgorithmsByCategory } from '../../../types/algorithms'
import type { ObjectiveSpec } from '../interview.types'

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
  confirmText = 'Setuju & Mulai Pipeline',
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
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderBottom: '1px solid var(--color-border)',
          paddingBottom: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <LuCircleCheck style={{ width: '18px', height: '18px', color: 'var(--color-primary)' }} />
          <h3 style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)', margin: 0 }}>
            Ringkasan Spesifikasi Tujuan (ObjectiveSpec)
          </h3>
        </div>
        <span
          style={{
            fontSize: '11px',
            fontWeight: 600,
            padding: '2px 8px',
            borderRadius: '9999px',
            backgroundColor: 'var(--color-primary-subtle)',
            color: 'var(--color-primary-text)',
          }}
        >
          Siap Dieksekusi
        </span>
      </div>

      {/* Grid Summary Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '10px' }}>
        <div
          style={{
            backgroundColor: 'var(--color-surface)',
            border: '1px solid var(--color-border-subtle)',
            borderRadius: '8px',
            padding: '10px 12px',
          }}
        >
          <span style={{ fontSize: '11px', color: 'var(--color-text-tertiary)', display: 'block', marginBottom: '2px' }}>
            Tujuan Analisis
          </span>
          <p style={{ fontSize: '13px', fontWeight: 500, color: 'var(--color-text-primary)', margin: 0 }}>
            {spec.objective_text}
          </p>
        </div>

        <div
          style={{
            backgroundColor: 'var(--color-surface)',
            border: '1px solid var(--color-border-subtle)',
            borderRadius: '8px',
            padding: '10px 12px',
          }}
        >
          <span style={{ fontSize: '11px', color: 'var(--color-text-tertiary)', display: 'block', marginBottom: '2px' }}>
            Tipe Masalah ML
          </span>
          <p style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-primary-text)', margin: 0, textTransform: 'uppercase' }}>
            {spec.problem_type}
          </p>
        </div>

        <div
          style={{
            backgroundColor: 'var(--color-surface)',
            border: '1px solid var(--color-border-subtle)',
            borderRadius: '8px',
            padding: '10px 12px',
          }}
        >
          <span style={{ fontSize: '11px', color: 'var(--color-text-tertiary)', display: 'block', marginBottom: '2px' }}>
            Kolom Target
          </span>
          <p style={{ fontSize: '13px', fontWeight: 500, color: 'var(--color-text-primary)', margin: 0, fontFamily: 'monospace' }}>
            {spec.target_column || '(Tanpa Target)'}
          </p>
        </div>

        {/* Recommended Algorithm Box — Interactive when showAlgoExpand === true */}
        <div
          onClick={() => {
            if (showAlgoExpand) {
              setIsAlgoExpanded((prev) => !prev)
            }
          }}
          style={{
            backgroundColor: 'var(--color-surface)',
            border: showAlgoExpand && isAlgoExpanded ? '1px solid var(--color-primary)' : '1px solid var(--color-border-subtle)',
            borderRadius: '8px',
            padding: '10px 12px',
            cursor: showAlgoExpand ? 'pointer' : 'default',
            transition: 'border-color 150ms ease-out, background-color 150ms ease-out',
            userSelect: showAlgoExpand ? 'none' : 'auto',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '11px', color: 'var(--color-text-tertiary)', display: 'block', marginBottom: '2px' }}>
              Algoritma Direkomendasikan
            </span>
            {showAlgoExpand && (
              <div
                style={{
                  color: 'var(--color-primary)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  fontSize: '11px',
                  fontWeight: 600,
                }}
              >
                {isAlgoExpanded ? <LuChevronUp size={16} /> : <LuChevronDown size={16} />}
              </div>
            )}
          </div>
          <p style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)', margin: 0 }}>
            {currentDisplayAlgo}
          </p>
        </div>

        {spec.target_label_transform && (
          <div
            style={{
              gridColumn: '1 / -1',
              backgroundColor: 'var(--color-primary-subtle)',
              border: '1px solid var(--color-primary)',
              borderRadius: '8px',
              padding: '10px 12px',
            }}
          >
            <span
              style={{
                fontSize: '12px',
                fontWeight: 600,
                color: 'var(--color-primary-text)',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                marginBottom: '2px',
              }}
            >
              <IoBulbSharp style={{ fontSize: '14px', color: '#eab308' }} />
              Transformasi Label Target (Binarisasi Wajib Feature Engineering)
            </span>
            <p style={{ fontSize: '12px', color: 'var(--color-text-primary)', margin: 0, fontFamily: 'monospace' }}>
              {spec.target_label_transform.column} {spec.target_label_transform.operator}{' '}
              {spec.target_label_transform.threshold} &rarr; &#39;{spec.target_label_transform.label_true}&#39; vs &#39;{spec.target_label_transform.label_false}&#39;
            </p>
          </div>
        )}
      </div>

      {/* Expanded Grid 3 Kolom Kandidat Algoritma */}
      {showAlgoExpand && isAlgoExpanded && (
        <div
          style={{
            marginTop: '6px',
            padding: '14px',
            backgroundColor: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
            borderRadius: '10px',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <LuSparkles style={{ color: 'var(--color-primary)' }} />
              Pilih Algoritma Model (Tingkat Kesesuaian / Confidence %):
            </span>
            <span style={{ fontSize: '11px', color: 'var(--color-text-tertiary)' }}>
              Klik kandidat untuk memilih
            </span>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
              gap: '10px',
            }}
          >
            {scoredAlgorithms.map((item) => {
              const isSelected = (selectedAlgorithm || currentDisplayAlgo) === item.name
              const barColor = item.confidence >= 80 ? '#10b981' : item.confidence >= 60 ? '#f59e0b' : '#ef4444'

              return (
                <div
                  key={item.name}
                  onClick={() => setSelectedAlgorithm(item.name)}
                  style={{
                    padding: '10px 12px',
                    borderRadius: '8px',
                    border: `1.5px solid ${isSelected ? 'var(--color-primary)' : 'var(--color-border-subtle)'}`,
                    backgroundColor: isSelected ? 'var(--color-primary-subtle)' : 'var(--color-ground)',
                    cursor: 'pointer',
                    transition: 'all 150ms ease-out',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                    <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {item.name}
                    </span>
                    {item.isTopRec && (
                      <span
                        style={{
                          fontSize: '10px',
                          fontWeight: 600,
                          color: '#10b981',
                          backgroundColor: 'rgba(16, 185, 129, 0.12)',
                          padding: '1px 6px',
                          borderRadius: '4px',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        AI Best
                      </span>
                    )}
                  </div>

                  {/* Confidence bar & percentage */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <div
                      style={{
                        flex: 1,
                        height: '5px',
                        borderRadius: '3px',
                        backgroundColor: 'var(--color-border)',
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          width: `${item.confidence}%`,
                          height: '100%',
                          backgroundColor: barColor,
                          borderRadius: '3px',
                        }}
                      />
                    </div>
                    <span
                      style={{
                        fontSize: '11px',
                        fontWeight: 600,
                        color: barColor,
                        fontFamily: 'monospace',
                        minWidth: '28px',
                        textAlign: 'right',
                      }}
                    >
                      {item.confidence}%
                    </span>
                  </div>

                  <p style={{ margin: 0, fontSize: '11px', color: 'var(--color-text-secondary)', lineHeight: '1.4' }}>
                    {item.explanation}
                  </p>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Training Strategy Selection */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
          padding: '12px 14px',
          borderRadius: '10px',
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
            Pilih Strategi Pelatihan:
          </span>
          {trainingMode === 'multi' && (
            <span style={{ fontSize: '11px', color: 'var(--color-text-tertiary)' }}>
              5-Fold Cross Validation
            </span>
          )}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '10px' }}>
          {/* Single Model Option */}
          <div
            onClick={() => setTrainingMode('single')}
            style={{
              padding: '10px 12px',
              borderRadius: '8px',
              border: trainingMode === 'single' ? '2px solid var(--color-primary, #3D7A5F)' : '1px solid var(--color-border-subtle)',
              backgroundColor: trainingMode === 'single' ? 'var(--color-primary-subtle, rgba(61, 122, 95, 0.08))' : 'var(--color-ground)',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              gap: '4px',
              transition: 'all 0.15s ease',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <LuZap size={14} color={trainingMode === 'single' ? 'var(--color-primary, #3D7A5F)' : 'var(--color-text-secondary)'} />
              <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)' }}>Satu Model</span>
            </div>
            <span style={{ fontSize: '11px', color: 'var(--color-text-secondary)', lineHeight: 1.3 }}>
              Latih langsung model terpilih ({currentDisplayAlgo}).
            </span>
          </div>

          {/* Multi Model Option */}
          <div
            onClick={() => setTrainingMode('multi')}
            style={{
              padding: '10px 12px',
              borderRadius: '8px',
              border: trainingMode === 'multi' ? '2px solid var(--color-primary, #3D7A5F)' : '1px solid var(--color-border-subtle)',
              backgroundColor: trainingMode === 'multi' ? 'var(--color-primary-subtle, rgba(61, 122, 95, 0.08))' : 'var(--color-ground)',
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
                fontSize: '9px',
                fontWeight: 700,
                color: '#ffffff',
                backgroundColor: 'var(--color-primary, #3D7A5F)',
                padding: '1px 6px',
                borderRadius: '8px',
                textTransform: 'uppercase',
              }}
            >
              Recommended
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <LuLayers size={14} color={trainingMode === 'multi' ? 'var(--color-primary, #3D7A5F)' : 'var(--color-text-secondary)'} />
              <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)' }}>Multi-Model</span>
            </div>
            <span style={{ fontSize: '11px', color: 'var(--color-text-secondary)', lineHeight: 1.3 }}>
              Evaluasi empiris kandidat via 5-Fold CV.
            </span>
          </div>
        </div>

        {/* Multi-Model Candidates List if active */}
        {trainingMode === 'multi' && (
          <div
            style={{
              padding: '10px 12px',
              borderRadius: '8px',
              backgroundColor: 'var(--color-ground)',
              border: '1px solid var(--color-border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              marginTop: '4px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--color-text-secondary)' }}>
                Kandidat yang Dievaluasi ({multiModelCandidates.length})
              </span>
              <span style={{ fontSize: '11px', color: 'var(--color-text-tertiary)' }}>Min. 2 model</span>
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
                    padding: '3px 8px',
                    borderRadius: '6px',
                    backgroundColor: 'var(--color-surface)',
                    border: '1px solid var(--color-border)',
                    fontSize: '11px',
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
                    padding: '5px 8px',
                    borderRadius: '6px',
                    border: '1px solid var(--color-border)',
                    backgroundColor: 'var(--color-surface)',
                    color: 'var(--color-text-primary)',
                    fontSize: '11px',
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
          <IoBulbSharp style={{ fontSize: '13px', color: '#eab308', flexShrink: 0, marginTop: '2px' }} />
          <p style={{ margin: 0, fontSize: '11px', color: 'var(--color-text-secondary)', fontStyle: 'italic', lineHeight: 1.3 }}>
            {trainingMode === 'multi'
              ? 'Pada mode multi-model, setiap kandidat akan diuji dengan 5-fold cross-validation pada data latih. Model terbaik otomatis dipilih dan disimpan.'
              : 'Pilihan algoritma tunggal akan langsung dilatih pada pipeline.'}
          </p>
        </div>
      </div>

      {/* Hyperparameter Tuning Strategy Selection */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
          padding: '12px 14px',
          borderRadius: '10px',
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <LuSlidersHorizontal size={14} color="var(--color-primary)" />
            Penyesuaian Hyperparameter (Tuning):
          </span>
          <span style={{ fontSize: '11px', color: 'var(--color-text-tertiary)' }}>
            RandomizedSearchCV
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '8px' }}>
          {/* Quick Mode */}
          <div
            onClick={() => setTuningMode('quick')}
            style={{
              padding: '8px 10px',
              borderRadius: '8px',
              border: tuningMode === 'quick' ? '2px solid var(--color-primary, #3D7A5F)' : '1px solid var(--color-border-subtle)',
              backgroundColor: tuningMode === 'quick' ? 'var(--color-primary-subtle, rgba(61, 122, 95, 0.08))' : 'var(--color-ground)',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              gap: '2px',
              transition: 'all 0.15s ease',
            }}
          >
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
              Cepat (Quick)
            </span>
            <span style={{ fontSize: '10px', color: 'var(--color-text-secondary)', lineHeight: 1.3 }}>
              Default scikit-learn.
            </span>
          </div>

          {/* Balanced Mode */}
          <div
            onClick={() => setTuningMode('balanced')}
            style={{
              padding: '8px 10px',
              borderRadius: '8px',
              border: tuningMode === 'balanced' ? '2px solid var(--color-primary, #3D7A5F)' : '1px solid var(--color-border-subtle)',
              backgroundColor: tuningMode === 'balanced' ? 'var(--color-primary-subtle, rgba(61, 122, 95, 0.08))' : 'var(--color-ground)',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              gap: '2px',
              position: 'relative',
              transition: 'all 0.15s ease',
            }}
          >
            <span
              style={{
                position: 'absolute',
                top: '-7px',
                right: '6px',
                fontSize: '8px',
                fontWeight: 700,
                color: '#ffffff',
                backgroundColor: 'var(--color-primary, #3D7A5F)',
                padding: '1px 5px',
                borderRadius: '6px',
                textTransform: 'uppercase',
              }}
            >
              Recommended
            </span>
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
              Seimbang (Balanced)
            </span>
            <span style={{ fontSize: '10px', color: 'var(--color-text-secondary)', lineHeight: 1.3 }}>
              10 iterasi pencarian.
            </span>
          </div>

          {/* Thorough Mode */}
          <div
            onClick={() => setTuningMode('thorough')}
            style={{
              padding: '8px 10px',
              borderRadius: '8px',
              border: tuningMode === 'thorough' ? '2px solid var(--color-primary, #3D7A5F)' : '1px solid var(--color-border-subtle)',
              backgroundColor: tuningMode === 'thorough' ? 'var(--color-primary-subtle, rgba(61, 122, 95, 0.08))' : 'var(--color-ground)',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              gap: '2px',
              transition: 'all 0.15s ease',
            }}
          >
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
              Mendalam (Thorough)
            </span>
            <span style={{ fontSize: '10px', color: 'var(--color-text-secondary)', lineHeight: 1.3 }}>
              30 iterasi pencarian.
            </span>
          </div>
        </div>
      </div>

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
              disabled={isConfirmLoading}
              style={{
                padding: '8px 18px',
                fontSize: '12px',
                fontWeight: 600,
                color: 'white',
                backgroundColor: 'var(--color-primary)',
                border: 'none',
                borderRadius: '8px',
                cursor: isConfirmLoading ? 'not-allowed' : 'pointer',
                opacity: isConfirmLoading ? 0.6 : 1,
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                transition: 'background-color 150ms ease-out',
              }}
            >
              {isConfirmLoading ? (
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
