import type { StepParameter } from '../../../../../types'

interface SelectParamInputProps {
  param: StepParameter
  value: unknown
  disabled?: boolean
  onChange: (key: string, val: string) => void
}

export function SelectParamInput({ param, value, disabled = false, onChange }: SelectParamInputProps) {
  return (
    <select
      value={String(value)}
      disabled={disabled}
      onChange={(e) => onChange(param.key, e.target.value)}
      style={{
        fontSize: '12px',
        padding: '4px 8px',
        borderRadius: 'var(--radius-sm)',
        border: '1px solid var(--color-border)',
        backgroundColor: 'var(--color-surface)',
        color: 'var(--color-text-primary)',
        outline: 'none',
        cursor: disabled ? 'not-allowed' : 'pointer',
      }}
    >
      {(param.options ?? []).map((opt) => (
        <option key={opt} value={opt}>
          {opt}
        </option>
      ))}
    </select>
  )
}
