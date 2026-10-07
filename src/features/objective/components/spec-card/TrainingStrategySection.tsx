import { LuZap, LuLayers, LuX, LuSlidersHorizontal } from 'react-icons/lu'
import { IoBulbSharp } from 'react-icons/io5'

interface TrainingStrategySectionProps {
  trainingMode: 'single' | 'multi'
  setTrainingMode: (mode: 'single' | 'multi') => void
  multiModelCandidates: string[]
  currentDisplayAlgo: string
  availableToAdd: string[]
  selectedToAdd: string
  onSelectToAdd: (val: string) => void
  onRemoveCandidate: (name: string) => void
  onAddCandidate: (e: React.ChangeEvent<HTMLSelectElement>) => void
  tuningMode: 'quick' | 'balanced' | 'thorough'
  setTuningMode: (mode: 'quick' | 'balanced' | 'thorough') => void
}

export function TrainingStrategySection({
  trainingMode,
  setTrainingMode,
  multiModelCandidates,
  currentDisplayAlgo,
  availableToAdd,
  selectedToAdd,
  onRemoveCandidate,
  onAddCandidate,
  tuningMode,
  setTuningMode,
}: TrainingStrategySectionProps) {
  return (
    <>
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
                fontSize: '9px',
                fontWeight: 700,
                color: '#ffffff',
                backgroundColor: 'var(--color-primary)',
                padding: '1px 6px',
                borderRadius: '8px',
                textTransform: 'uppercase',
              }}
            >
              Recommended
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <LuLayers size={14} color={trainingMode === 'multi' ? 'var(--color-primary)' : 'var(--color-text-secondary)'} />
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
                      onClick={() => onRemoveCandidate(cand)}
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
                  onChange={onAddCandidate}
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
              padding: '8px 10px',
              borderRadius: '8px',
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
                fontSize: '8px',
                fontWeight: 700,
                color: '#ffffff',
                backgroundColor: 'var(--color-primary)',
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
