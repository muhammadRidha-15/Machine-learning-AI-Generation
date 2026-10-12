import { LuCheck, LuX, LuSparkles } from 'react-icons/lu'
import { cleanTechniqueName } from './formatters'

interface StepTechniqueSelectorProps {
  techniques: readonly string[]
  selectedTechnique: string
  appliedTechnique?: string
  pendingTechnique: string | null
  recommendedTechnique?: string | null
  techniqueReason?: string | null
  isRegenerating?: boolean
  onSelectTechnique: (tech: string) => void
  onRequestChange: () => void
  onConfirmChange: () => void
  onCancelChange: () => void
}

export function StepTechniqueSelector({
  techniques,
  selectedTechnique,
  appliedTechnique,
  pendingTechnique,
  recommendedTechnique,
  techniqueReason,
  isRegenerating = false,
  onSelectTechnique,
  onRequestChange,
  onConfirmChange,
  onCancelChange,
}: StepTechniqueSelectorProps) {
  if (techniques.length === 0) return null

  const cleanSelected = cleanTechniqueName(selectedTechnique)
  const cleanRec = cleanTechniqueName(recommendedTechnique)
  const cleanApplied = cleanTechniqueName(appliedTechnique || recommendedTechnique || techniques[0] || '')

  const isSameAsApplied = cleanSelected.toLowerCase() === cleanApplied.toLowerCase()
  const isDisableButton = !!pendingTechnique || isSameAsApplied || isRegenerating

  const isRecommended = !!cleanRec && (
    cleanSelected.toLowerCase() === cleanRec.toLowerCase() ||
    cleanRec.toLowerCase().includes(cleanSelected.toLowerCase()) ||
    cleanSelected.toLowerCase().includes(cleanRec.toLowerCase())
  )

  return (
    <div style={{
      padding: '10px 20px',
      borderBottom: '1px solid var(--color-border)',
      display: 'flex',
      flexDirection: 'column',
      gap: '8px',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <label style={{ fontSize: '14px', color: 'var(--color-text-secondary)', flexShrink: 0 }}>
          Teknik:
        </label>
        <select
          value={selectedTechnique}
          onChange={(e) => onSelectTechnique(e.target.value)}
          disabled={!!pendingTechnique}
          style={{
            fontSize: '14px',
            padding: '4px 8px',
            borderRadius: 'var(--radius-md)',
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
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>

        {isRecommended && (
          <span style={{
            fontSize: '12px',
            fontWeight: 500,
            color: 'var(--color-primary)',
            backgroundColor: 'var(--color-primary-subtle)',
            padding: '2px 8px',
            borderRadius: 'var(--radius-full)',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
          }}>
            <LuSparkles size={12} /> Rekomendasi AI
          </span>
        )}

        <button
          onClick={onRequestChange}
          disabled={isDisableButton}
          style={{
            fontSize: '12px',
            padding: '4px 12px',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--color-border)',
            backgroundColor: 'transparent',
            color: 'var(--color-accent, var(--color-primary))',
            cursor: isDisableButton ? 'not-allowed' : 'pointer',
            fontFamily: 'inherit',
            opacity: isDisableButton ? 0.5 : 1,
            marginLeft: 'auto',
          }}
        >
          Ganti Teknik
        </button>
      </div>

      {techniqueReason && isRecommended && (
        <div style={{
          fontSize: '12px',
          color: 'var(--color-text-secondary)',
          fontStyle: 'italic',
          lineHeight: 1.4,
          paddingLeft: '4px',
        }}>
          {techniqueReason}
        </div>
      )}

      {/* Inline confirm box */}
      {pendingTechnique && (
        <div style={{
          padding: '12px 16px',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--color-primary)',
          backgroundColor: 'var(--color-primary-subtle)',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}>
          <span style={{ fontSize: '14px', color: 'var(--color-text-primary)' }}>
            Ganti teknik ke <strong>{pendingTechnique}</strong>?
            Script akan di-generate ulang dan status step kembali ke pending.
          </span>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              onClick={onConfirmChange}
              disabled={isRegenerating}
              style={{
                padding: '6px 14px',
                borderRadius: 'var(--radius-sm)',
                border: 'none',
                backgroundColor: 'var(--color-primary)',
                color: 'white',
                fontSize: '14px',
                fontWeight: 500,
                cursor: isRegenerating ? 'not-allowed' : 'pointer',
                opacity: isRegenerating ? 0.6 : 1,
                fontFamily: 'inherit',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              <LuCheck size={14} />
              {isRegenerating ? 'Meregenerasi...' : 'Ya, Ganti Teknik'}
            </button>
            <button
              onClick={onCancelChange}
              disabled={isRegenerating}
              style={{
                padding: '6px 14px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--color-border)',
                backgroundColor: 'transparent',
                color: 'var(--color-text-secondary)',
                fontSize: '14px',
                cursor: isRegenerating ? 'not-allowed' : 'pointer',
                opacity: isRegenerating ? 0.6 : 1,
                fontFamily: 'inherit',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              <LuX size={14} />
              Batal
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
