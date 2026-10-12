import { LuSparkles, LuChevronDown, LuChevronUp } from 'react-icons/lu'

interface StepExplanationProps {
  explanationText: string | null
  visible: boolean
  onToggle: () => void
}

export function StepExplanation({
  explanationText,
  visible,
  onToggle,
}: StepExplanationProps) {
  if (!explanationText) return null

  return (
    <div style={{
      padding: '12px 20px',
      borderBottom: '1px solid var(--color-border)',
      backgroundColor: 'var(--color-surface-raised)',
    }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          cursor: 'pointer',
          marginBottom: visible ? '6px' : 0,
        }}
        onClick={onToggle}
      >
        <span style={{
          fontSize: '14px',
          fontWeight: 600,
          color: 'var(--color-primary-text)',
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
        }}>
          <LuSparkles size={16} />
          Penjelasan AI & Detail Olah Data
        </span>
        <span style={{ fontSize: '12px', color: 'var(--color-text-tertiary)' }}>
          {visible ? <LuChevronUp size={16} /> : <LuChevronDown size={16} />}
        </span>
      </div>
      {visible && (
        <p style={{
          fontSize: '12px',
          color: 'var(--color-text-secondary)',
          margin: 0,
          lineHeight: 1.55,
          whiteSpace: 'pre-wrap',
        }}>
          {explanationText}
        </p>
      )}
    </div>
  )
}
