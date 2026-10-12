import { LuSlidersHorizontal } from 'react-icons/lu'

interface TrainingStrategySectionProps {
  tuningMode: 'quick' | 'balanced' | 'thorough'
  setTuningMode: (mode: 'quick' | 'balanced' | 'thorough') => void
}

export function TrainingStrategySection({
  tuningMode,
  setTuningMode,
}: TrainingStrategySectionProps) {
  return (
    <>
      {/* Hyperparameter Tuning Strategy Selection */}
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
          <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <LuSlidersHorizontal size={14} color="var(--color-primary)" />
            Penyesuaian Hyperparameter (Tuning):
          </span>
          <span style={{ fontSize: '12px', color: 'var(--color-text-tertiary)' }}>
            RandomizedSearchCV
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '8px' }}>
          {/* Quick Mode */}
          <div
            onClick={() => setTuningMode('quick')}
            style={{
              padding: '8px 12px',
              borderRadius: 'var(--radius-md)',
              border: tuningMode === 'quick' ? '2px solid var(--color-primary)' : '1px solid var(--color-border-subtle)',
              backgroundColor: tuningMode === 'quick' ? 'var(--color-primary-subtle)' : 'var(--color-ground)',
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
              padding: '8px 12px',
              borderRadius: 'var(--radius-md)',
              border: tuningMode === 'balanced' ? '2px solid var(--color-primary)' : '1px solid var(--color-border-subtle)',
              backgroundColor: tuningMode === 'balanced' ? 'var(--color-primary-subtle)' : 'var(--color-ground)',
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
                fontSize: '10px',
                fontWeight: 700,
                color: '#ffffff',
                backgroundColor: 'var(--color-primary)',
                padding: '2px 6px',
                borderRadius: 'var(--radius-xs)',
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
              padding: '8px 12px',
              borderRadius: 'var(--radius-md)',
              border: tuningMode === 'thorough' ? '2px solid var(--color-primary)' : '1px solid var(--color-border-subtle)',
              backgroundColor: tuningMode === 'thorough' ? 'var(--color-primary-subtle)' : 'var(--color-ground)',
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
    </>
  )
}
