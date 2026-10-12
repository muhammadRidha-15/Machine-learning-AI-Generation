import type { StepParameter } from '../../../../../types'

interface NumberParamInputProps {
  param: StepParameter
  value: unknown
  disabled?: boolean
  onChange: (key: string, val: number) => void
}

export function NumberParamInput({ param, value, disabled = false, onChange }: NumberParamInputProps) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
      <input
        type="number"
        value={value as number}
        min={param.min}
        max={param.max}
        step={param.step ?? 'any'}
        disabled={disabled}
        onChange={(e) => onChange(param.key, parseFloat(e.target.value) || 0)}
        style={{
          flex: 1,
          fontSize: '12px',
          padding: '4px 8px',
          borderRadius: 'var(--radius-sm)',
          border: '1px solid var(--color-border)',
          backgroundColor: 'var(--color-surface)',
          color: 'var(--color-text-primary)',
          outline: 'none',
        }}
      />
      {param.unit && (
        <span style={{ fontSize: '12px', color: 'var(--color-text-secondary)', flexShrink: 0 }}>
          {param.unit}
        </span>
      )}
    </div>
  )
}
