import { Check, X } from 'lucide-react'

interface StepTechniqueSelectorProps {
  techniques: readonly string[]
  selectedTechnique: string
  pendingTechnique: string | null
  onSelectTechnique: (tech: string) => void
  onRequestChange: () => void
  onConfirmChange: () => void
  onCancelChange: () => void
}

export function StepTechniqueSelector({
  techniques,
  selectedTechnique,
  pendingTechnique,
  onSelectTechnique,
  onRequestChange,
  onConfirmChange,
  onCancelChange,
}: StepTechniqueSelectorProps) {
  if (techniques.length === 0) return null

  const isDefaultOrPending = !!pendingTechnique || selectedTechnique === techniques[0]

  return (
    <div style={{
      padding: '10px 20px',
      borderBottom: '1px solid var(--color-border)',
      display: 'flex',
      flexDirection: 'column',
      gap: '8px',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <label style={{ fontSize: '13px', color: 'var(--color-text-secondary)', flexShrink: 0 }}>
          Teknik:
        </label>
        <select
          value={selectedTechnique}
          onChange={(e) => onSelectTechnique(e.target.value)}
          disabled={!!pendingTechnique}
          style={{
            fontSize: '13px',
            padding: '4px 8px',
            borderRadius: '8px',
            border: '1px solid var(--color-border)',
            backgroundColor: 'var(--color-ground)',
            color: 'var(--color-text-primary)',
            fontFamily: 'inherit',
            cursor: 'pointer',
            outline: 'none',
            flex: '1 1 auto',
            maxWidth: '200px',
          }}
        >
          {techniques.map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>
        <button
          onClick={onRequestChange}
          disabled={isDefaultOrPending}
          style={{
            fontSize: '12px',
            padding: '4px 10px',
            borderRadius: '6px',
            border: '1px solid var(--color-border)',
            backgroundColor: 'transparent',
            color: 'var(--color-accent, var(--color-primary))',
            cursor: isDefaultOrPending ? 'not-allowed' : 'pointer',
            fontFamily: 'inherit',
            opacity: isDefaultOrPending ? 0.5 : 1,
          }}
        >
          Ganti Teknik
        </button>
      </div>

      {/* Inline confirm box */}
      {pendingTechnique && (
        <div style={{
          padding: '10px 14px',
          borderRadius: '8px',
          border: '1px solid var(--color-primary)',
          backgroundColor: 'var(--color-primary-subtle)',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}>
          <span style={{ fontSize: '13px', color: 'var(--color-text-primary)' }}>
            Ganti teknik ke <strong>{pendingTechnique}</strong>?
            Script akan di-generate ulang dan status step kembali ke pending.
          </span>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              onClick={onConfirmChange}
              style={{
                padding: '5px 14px',
                borderRadius: '6px',
                border: 'none',
                backgroundColor: 'var(--color-primary)',
                color: 'white',
                fontSize: '13px',
                fontWeight: 500,
                cursor: 'pointer',
                fontFamily: 'inherit',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              <Check size={14} />
              Lanjutkan
            </button>
            <button
              onClick={onCancelChange}
              style={{
                padding: '5px 14px',
                borderRadius: '6px',
                border: '1px solid var(--color-border)',
                backgroundColor: 'transparent',
                color: 'var(--color-text-secondary)',
                fontSize: '13px',
                cursor: 'pointer',
                fontFamily: 'inherit',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              <X size={14} />
              Batal
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
