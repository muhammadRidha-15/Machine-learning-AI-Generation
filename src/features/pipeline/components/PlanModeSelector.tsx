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

  const handleAutoMode = () => {
    setPlanMode('auto')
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

        {/* Segmented Control */}
        {!isWaitingForObjective && (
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
          <LuBot size={20} color="var(--color-text-secondary)" style={{ flexShrink: 0 }} />
          <div style={{ flex: 1 }}>
            <p style={{ margin: 0, fontSize: '13px', color: 'var(--color-text-secondary)', lineHeight: 1.4 }}>
              Masukkan tujuan analisis / prediksi di atas terlebih dahulu agar AI dapat merekomendasikan algoritma paling sesuai.
            </p>
          </div>
        </div>
      )}

      {/* Auto Mode View */}
      {!isWaitingForObjective && planMode === 'auto' && (
        <div style={{ 
          backgroundColor: 'rgba(56, 189, 248, 0.05)', 
          border: '1px solid rgba(56, 189, 248, 0.2)',
          borderRadius: '8px', 
          padding: '16px',
          display: 'flex',
          gap: '12px'
        }}>
          <LuBot size={24} color="var(--color-primary)" style={{ marginTop: '2px', flexShrink: 0 }} />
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

      {/* Manual Mode View */}
      {!isWaitingForObjective && planMode === 'manual' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}>
          <p style={{ margin: 0, fontSize: '13px', color: 'var(--color-text-secondary)', lineHeight: 1.5, wordBreak: 'break-word' }}>
            Pilih algoritma secara spesifik. Jika algoritma kurang cocok dengan dataset, AI akan memberikan peringatan keamanan.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', minWidth: 0 }}>
            {manualOptions.map(opt => (
              <button
                key={opt}
                onClick={() => setSelectedAlgorithm(opt)}
                style={{
                  padding: '8px 16px',
                  borderRadius: '20px',
                  border: '1px solid',
                  borderColor: algorithm === opt ? 'var(--color-primary)' : 'var(--color-border)',
                  backgroundColor: algorithm === opt ? 'var(--color-primary)' : 'transparent',
                  color: algorithm === opt ? '#fff' : 'var(--color-text-primary)',
                  fontSize: '13px',
                  fontWeight: algorithm === opt ? 600 : 400,
                  cursor: 'pointer',
                  transition: 'all 0.2s',
                  maxWidth: '100%',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap'
                }}
              >
                {opt}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
