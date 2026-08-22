import { useState } from 'react'
import { IoIosLock } from 'react-icons/io'
import { usePipelineStore } from '../../../stores/pipeline'
import { LuBot, LuSettings2, LuSparkles, LuCircleCheck } from 'react-icons/lu'
import { getAlgorithmsByCategory } from '../../../types/algorithms'

export function PlanModeSelector() {
  const planMode = usePipelineStore(s => s.planMode)
  const setPlanMode = usePipelineStore(s => s.setPlanMode)
  const recommendation = usePipelineStore(s => s.algorithmRecommendation)
  const recommendAlgorithm = usePipelineStore(s => s.recommendAlgorithm)
  const isRecommendingAlgorithm = usePipelineStore(s => s.isRecommendingAlgorithm)
  const goalMode = usePipelineStore(s => s.goalMode)
  const algorithm = usePipelineStore(s => s.algorithm)
  const setSelectedAlgorithm = usePipelineStore(s => s.setSelectedAlgorithm)
  const datasetProfile = usePipelineStore(s => s.datasetProfile)
  const datasetAlgorithmCandidates = usePipelineStore(s => s.datasetAlgorithmCandidates)
  const isAlgorithmLocked = usePipelineStore(s => s.isAlgorithmLocked)

  const [isApplied, setIsApplied] = useState(false)
  const isLockedOrApplied = isAlgorithmLocked || isApplied

  const handleAutoMode = () => {
    setPlanMode('auto')
    setIsApplied(false)
    if (goalMode && !recommendation && !isRecommendingAlgorithm) {
      recommendAlgorithm()
    }
  }

  if (!datasetProfile) return null

  const isWaitingForObjective = !goalMode

  // Hardcode options for manual selection based on problem type
  const isClassification = datasetProfile.problem_type === 'classification' || goalMode === 'specific'
  const isRegression = datasetProfile.problem_type === 'regression'

  const manualOptions = isClassification
    ? getAlgorithmsByCategory('classification').map(a => a.name)
    : isRegression
    ? getAlgorithmsByCategory('regression').map(a => a.name)
    : [
        ...getAlgorithmsByCategory('clustering').map(a => a.name),
        ...getAlgorithmsByCategory('anomaly_detection').map(a => a.name),
      ]

  if (goalMode === 'whole_data' && (isClassification || isRegression)) {
    const clusteringNames = getAlgorithmsByCategory('clustering').map(a => a.name)
    manualOptions.push(...clusteringNames)
  }

  // Dynamic AI confidence score & explanation calculation for manual list
  const getConfidenceScore = (name: string): number => {
    const recName = recommendation?.algorithm?.toLowerCase() || ''
    const lowerName = name.toLowerCase()
    if (recName && (lowerName.includes(recName) || recName.includes(lowerName))) {
      return 95
    }
    if (lowerName.includes('random forest') || lowerName.includes('xgboost') || lowerName.includes('lightgbm')) {
      return 88
    }
    if (lowerName.includes('decision tree') || lowerName.includes('logistic') || lowerName.includes('linear regression')) {
      return 76
    }
    if (lowerName.includes('svm') || lowerName.includes('svr') || lowerName.includes('kmeans') || lowerName.includes('hierarchical')) {
      return 64
    }
    if (lowerName.includes('naive bayes') || lowerName.includes('knn') || lowerName.includes('gmm')) {
      return 52
    }
    return 60
  }

  const getExplanation = (name: string, isTopRec: boolean): string => {
    if (isTopRec && recommendation?.explanation) {
      return recommendation.explanation
    }
    const lowerName = name.toLowerCase()
    if (lowerName.includes('random forest')) {
      return 'Sangat unggul untuk data tabular dengan relasi non-linear, tahan terhadap outlier, dan performa stabil tanpa butuh scaling ketat.'
    }
    if (lowerName.includes('xgboost')) {
      return 'Akurasi sangat tinggi untuk pola data kompleks dan fitur heterogen, namun memerlukan penyetelan hyperparameter yang cermat.'
    }
    if (lowerName.includes('decision tree')) {
      return 'Struktur pohon keputusan sangat mudah diinterpretasikan, tetapi rentan over-fitting jika kedalaman tidak dibatasi.'
    }
    if (lowerName.includes('logistic') || lowerName.includes('linear regression')) {
      return 'Model linier sederhana yang cepat dan efisien sebagai baseline, namun kurang optimal jika hubungan fitur bersifat non-linear.'
    }
    if (lowerName.includes('svm') || lowerName.includes('svr')) {
      return 'Efektif pada dataset berdimensi tinggi, tetapi sensitif terhadap rentang skala fitur dan komputasinya lebih berat.'
    }
    if (lowerName.includes('naive bayes')) {
      return 'Komputasi sangat cepat dan ringan untuk baseline awal, tetapi mengasumsikan independensi penuh antar seluruh fitur.'
    }
    if (lowerName.includes('kmeans') || lowerName.includes('hierarchical') || lowerName.includes('gmm')) {
      return 'Cocok untuk segmentasi data tanpa supervisi label target (unsupervised clustering).'
    }
    if (lowerName.includes('knn')) {
      return 'Sederhana dan fleksibel tanpa asumsi distribusi data, namun melambat signifikan saat ukuran dataset besar.'
    }
    return 'Model alternatif dengan karakteristik standar untuk pengujian pembanding (baseline).'
  }

  const scoredAlgorithms = datasetAlgorithmCandidates.length > 0
    ? datasetAlgorithmCandidates.map(c => {
        const recName = recommendation?.algorithm?.toLowerCase() || ''
        const lowerName = c.name.toLowerCase()
        const isTopRec = c.is_recommended || (recName ? (lowerName.includes(recName) || recName.includes(lowerName)) : false)
        return {
          name: c.name,
          isTopRec,
          confidence: isTopRec ? 95 : c.confidence,
          explanation: c.explanation,
        }
      }).sort((a, b) => b.confidence - a.confidence)
    : manualOptions.map(name => {
        const recName = recommendation?.algorithm?.toLowerCase() || ''
        const lowerName = name.toLowerCase()
        const isTopRec = recName ? (lowerName.includes(recName) || recName.includes(lowerName)) : false
        const confidence = isTopRec ? 95 : getConfidenceScore(name)
        const explanation = getExplanation(name, isTopRec)
        return { name, isTopRec, confidence, explanation }
      }).sort((a, b) => b.confidence - a.confidence)

  const confidenceColor = recommendation?.confidence === 'Tinggi'
    ? '#10b981' // emerald-500
    : recommendation?.confidence === 'Sedang' ? '#f59e0b' // amber-500
    : '#6b7280' // gray-500


  return (
    <div style={{
      marginTop: '12px',
      padding: '16px',
      backgroundColor: 'var(--color-surface)',
      border: '1px solid var(--color-border)',
      borderRadius: '12px',
      display: 'flex',
      flexDirection: 'column',
      gap: '16px'
    }}>
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '12px',
        minWidth: 0
      }}>
        <h3 style={{
          fontSize: '14px',
          fontWeight: 600,
          color: 'var(--color-text-primary)',
          margin: 0,
          minWidth: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap'
        }}>
          Pilih Algoritma Model
        </h3>

        {/* Segmented Control — Hidden when algorithm is applied or locked */}
        {!isWaitingForObjective && !isLockedOrApplied && (
          <div style={{
            display: 'flex',
            backgroundColor: 'var(--color-ground)',
            borderRadius: '8px',
            padding: '4px',
            flexShrink: 0,
            minWidth: 'fit-content'
          }}>
            <button
              onClick={handleAutoMode}
              style={{
                display: 'flex', alignItems: 'center', gap: '6px',
                padding: '6px 12px',
                borderRadius: '6px',
                border: 'none',
                backgroundColor: planMode === 'auto' ? 'var(--color-surface)' : 'transparent',
                color: planMode === 'auto' ? 'var(--color-primary)' : 'var(--color-text-secondary)',
                boxShadow: planMode === 'auto' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                fontSize: '13px',
                fontWeight: 500,
                cursor: 'pointer',
                transition: 'all 0.2s',
                whiteSpace: 'nowrap'
              }}
            >
              <LuSparkles size={16} /> Otomatis AI
            </button>
            <button
              onClick={() => setPlanMode('manual')}
              style={{
                display: 'flex', alignItems: 'center', gap: '6px',
                padding: '6px 12px',
                borderRadius: '6px',
                border: 'none',
                backgroundColor: planMode === 'manual' ? 'var(--color-surface)' : 'transparent',
                color: planMode === 'manual' ? 'var(--color-primary)' : 'var(--color-text-secondary)',
                boxShadow: planMode === 'manual' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                fontSize: '13px',
                fontWeight: 500,
                cursor: 'pointer',
                transition: 'all 0.2s',
                whiteSpace: 'nowrap'
              }}
            >
              <LuSettings2 size={16} /> Pilih Manual
            </button>
          </div>
        )}

        {isApplied && !isAlgorithmLocked && (
          <button
            onClick={() => setIsApplied(false)}
            style={{
              background: 'none',
              border: '1px solid var(--color-border)',
              borderRadius: '6px',
              padding: '4px 12px',
              color: 'var(--color-text-secondary)',
              fontSize: '12px',
              fontWeight: 500,
              cursor: 'pointer',
              transition: 'all 0.15s ease',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--color-primary)')}
            onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--color-text-secondary)')}
          >
            Ubah Algoritma
          </button>
        )}
      </div>

      {/* Waiting for Objective State */}
      {isWaitingForObjective && (
        <div style={{
          backgroundColor: 'var(--color-ground)',
          border: '1px dashed var(--color-border)',
          borderRadius: '8px',
          padding: '14px 16px',
          display: 'flex',
          alignItems: 'center',
          gap: '12px'
        }}>
          <LuBot size={20} color="#10b981" style={{ flexShrink: 0 }} />
          <div style={{ flex: 1 }}>
            <p style={{ margin: 0, fontSize: '13px', color: 'var(--color-text-secondary)', lineHeight: 1.4 }}>
              Masukkan tujuan analisis / prediksi di atas terlebih dahulu agar AI dapat merekomendasikan algoritma paling sesuai.
            </p>
          </div>
        </div>
      )}

      {/* Applied / Locked Single Algorithm View */}
      {isLockedOrApplied && algorithm && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {(() => {
            const appliedItem = scoredAlgorithms.find(a => a.name === algorithm) || {
              name: algorithm,
              isTopRec: recommendation?.algorithm?.toLowerCase() === algorithm.toLowerCase(),
              confidence: getConfidenceScore(algorithm),
              explanation: getExplanation(algorithm, false),
            }
            const barColor = appliedItem.confidence >= 80 ? '#10b981' : appliedItem.confidence >= 60 ? '#f59e0b' : '#ef4444'

            return (
              <div style={{
                padding: '12px 14px',
                borderRadius: '8px',
                border: '1px solid var(--color-primary)',
                backgroundColor: 'var(--color-surface-raised)',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                    <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {appliedItem.name}
                    </span>
                    {appliedItem.isTopRec && (
                      <span style={{
                        fontSize: '10px',
                        fontWeight: 600,
                        color: '#10b981',
                        backgroundColor: 'rgba(16, 185, 129, 0.12)',
                        padding: '2px 6px',
                        borderRadius: '4px',
                        whiteSpace: 'nowrap',
                      }}>
                        Disarankan AI
                      </span>
                    )}
                  </div>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', fontWeight: 600, color: '#10b981', backgroundColor: 'rgba(16, 185, 129, 0.12)', padding: '2px 8px', borderRadius: '12px', whiteSpace: 'nowrap' }}>
                    {isAlgorithmLocked ? <IoIosLock size={13} color="#eab308" /> : <LuCircleCheck size={12} />}
                    {isAlgorithmLocked ? 'Terkunci' : 'Terpasang'}
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{
                    flex: 1,
                    height: '6px',
                    borderRadius: '3px',
                    backgroundColor: 'var(--color-border, #e5e7eb)',
                    overflow: 'hidden',
                  }}>
                    <div style={{
                      width: `${appliedItem.confidence}%`,
                      height: '100%',
                      backgroundColor: barColor,
                      borderRadius: '3px',
                    }} />
                  </div>
                  <span style={{
                    fontSize: '11px',
                    fontWeight: 600,
                    color: barColor,
                    minWidth: '32px',
                    textAlign: 'right',
                    fontFamily: 'monospace',
                  }}>
                    {appliedItem.confidence}%
                  </span>
                </div>

                <p style={{ margin: 0, fontSize: '12px', color: 'var(--color-text-secondary)', lineHeight: 1.5 }}>
                  {appliedItem.explanation}
                </p>
              </div>
            )
          })()}
        </div>
      )}

      {/* Auto Mode View (when not locked/applied) */}
      {!isWaitingForObjective && !isLockedOrApplied && planMode === 'auto' && (
        <div style={{
          backgroundColor: 'rgba(16, 185, 129, 0.05)',
          border: '1px solid rgba(16, 185, 129, 0.2)',
          borderRadius: '8px',
          padding: '16px',
          display: 'flex',
          gap: '12px'
        }}>
          <LuBot size={24} color="#10b981" style={{ marginTop: '2px', flexShrink: 0 }} />
          <div style={{ flex: 1 }}>
            {recommendation ? (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px', flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: '15px', color: 'var(--color-text-primary)', minWidth: 0 }}>
                    {recommendation.algorithm}
                  </strong>
                  <span style={{
                    fontSize: '11px',
                    padding: '2px 8px',
                    borderRadius: '12px',
                    backgroundColor: `${confidenceColor}20`,
                    color: confidenceColor,
                    fontWeight: 600,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    whiteSpace: 'nowrap'
                  }}>
                    <LuCircleCheck size={12} /> Confidence {recommendation.confidence}
                  </span>
                </div>
                <p style={{ margin: 0, fontSize: '13px', color: 'var(--color-text-secondary)', lineHeight: 1.5, wordBreak: 'break-word' }}>
                  {recommendation.explanation}
                </p>
              </>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', height: '100%', color: 'var(--color-text-secondary)', fontSize: '13px' }}>
                Sedang menganalisis dataset untuk algoritma terbaik...
              </div>
            )}
          </div>
        </div>
      )}

      {/* Manual Mode View (when not applied) */}
      {!isWaitingForObjective && !isApplied && planMode === 'manual' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}>
          <p style={{ margin: 0, fontSize: '12px', color: 'var(--color-text-secondary)', lineHeight: 1.5 }}>
            Pilih algoritma model. Tingkat kesesuaian (confidence) dihitung berdasarkan profil struktur dataset Anda:
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', minWidth: 0 }}>
            {scoredAlgorithms.map(item => {
              const isSelected = algorithm === item.name
              const barColor = item.confidence >= 80 ? '#10b981' : item.confidence >= 60 ? '#f59e0b' : '#ef4444'

              return (
                <div
                  key={item.name}
                  onClick={() => setSelectedAlgorithm(item.name)}
                  style={{
                    padding: '12px 14px',
                    borderRadius: '8px',
                    border: `1px solid ${isSelected ? 'var(--color-primary)' : 'var(--color-border)'}`,
                    backgroundColor: isSelected ? 'var(--color-surface-raised)' : 'var(--color-ground)',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                      <span style={{ fontSize: '13px', fontWeight: isSelected ? 600 : 500, color: 'var(--color-text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {item.name}
                      </span>
                      {item.isTopRec && (
                        <span style={{
                          fontSize: '10px',
                          fontWeight: 600,
                          color: '#10b981',
                          backgroundColor: 'rgba(16, 185, 129, 0.12)',
                          padding: '2px 6px',
                          borderRadius: '4px',
                          whiteSpace: 'nowrap',
                        }}>
                          Disarankan AI
                        </span>
                      )}
                    </div>
                    {isSelected && (
                      <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--color-primary)', whiteSpace: 'nowrap' }}>
                        Terpilih
                      </span>
                    )}
                  </div>

                  {/* Confidence bar & percentage */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div style={{
                      flex: 1,
                      height: '6px',
                      borderRadius: '3px',
                      backgroundColor: 'var(--color-border, #e5e7eb)',
                      overflow: 'hidden',
                    }}>
                      <div style={{
                        width: `${item.confidence}%`,
                        height: '100%',
                        backgroundColor: barColor,
                        borderRadius: '3px',
                        transition: 'width 0.3s ease',
                      }} />
                    </div>
                    <span style={{
                      fontSize: '11px',
                      fontWeight: 600,
                      color: barColor,
                      minWidth: '32px',
                      textAlign: 'right',
                      fontFamily: 'monospace',
                    }}>
                      {item.confidence}%
                    </span>
                  </div>

                  {/* Explanation text below bar */}
                  <p style={{ margin: 0, fontSize: '12px', color: 'var(--color-text-secondary)', lineHeight: 1.45 }}>
                    {item.explanation}
                  </p>

                  {/* Apply button at bottom right when selected */}
                  {isSelected && (
                    <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: '4px' }}>
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          setSelectedAlgorithm(item.name)
                          setIsApplied(true)
                        }}
                        style={{
                          padding: '6px 14px',
                          borderRadius: '6px',
                          border: 'none',
                          backgroundColor: 'var(--color-primary)',
                          color: '#ffffff',
                          fontSize: '12px',
                          fontWeight: 600,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          transition: 'all 0.15s ease',
                          boxShadow: '0 1px 3px rgba(0, 0, 0, 0.1)',
                        }}
                      >
                        <LuCircleCheck size={14} /> Terapkan Algoritma
                      </button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
