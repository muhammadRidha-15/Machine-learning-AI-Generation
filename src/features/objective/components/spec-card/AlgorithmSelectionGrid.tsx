import { LuSparkles } from 'react-icons/lu'

export interface ScoredAlgorithm {
  name: string
  isTopRec: boolean
  confidence: number
  explanation: string
}

interface AlgorithmSelectionGridProps {
  scoredAlgorithms: ScoredAlgorithm[]
  selectedAlgorithm: string | null
  currentDisplayAlgo: string
  onSelectAlgorithm: (name: string) => void
  isMultiModel?: boolean
}

export function AlgorithmSelectionGrid({
  scoredAlgorithms,
  selectedAlgorithm,
  currentDisplayAlgo,
  onSelectAlgorithm,
  isMultiModel = false,
}: AlgorithmSelectionGridProps) {
  return (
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
        <span
          style={{
            fontSize: '12px',
            fontWeight: 600,
            color: 'var(--color-text-primary)',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          <LuSparkles style={{ color: 'var(--color-primary)' }} />
          Rekomendasi Algoritma Berbasis Data
        </span>
        <span style={{ fontSize: '11px', color: 'var(--color-text-tertiary)' }}>
          {isMultiModel
            ? 'Mode Multi-Model Aktif — Kartu sebagai referensi statistik (kandidat diatur di atas)'
            : 'Klik untuk override algoritma terpilih'}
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
          const isSelected = !isMultiModel && (selectedAlgorithm || currentDisplayAlgo) === item.name
          const barColor = item.confidence >= 80 ? '#10b981' : item.confidence >= 60 ? '#f59e0b' : '#ef4444'

          return (
            <div
              key={item.name}
              onClick={isMultiModel ? undefined : () => onSelectAlgorithm(item.name)}
              style={{
                padding: '10px 12px',
                borderRadius: '8px',
                border: `1.5px solid ${isSelected ? 'var(--color-primary)' : 'var(--color-border-subtle)'}`,
                backgroundColor: isSelected ? 'var(--color-primary-subtle)' : 'var(--color-ground)',
                cursor: isMultiModel ? 'default' : 'pointer',
                opacity: isMultiModel ? 0.85 : 1,
                pointerEvents: isMultiModel ? 'none' : 'auto',
                transition: 'all 150ms ease-out',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                <span
                  style={{
                    fontSize: '12px',
                    fontWeight: 600,
                    color: 'var(--color-text-primary)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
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
  )
}
