import type { StepParameter } from '../../../../../types'

interface BooleanParamInputProps {
  param: StepParameter
  value: unknown
  disabled?: boolean
  onChange: (key: string, val: boolean) => void
}

export function BooleanParamInput({ param, value, disabled = false, onChange }: BooleanParamInputProps) {
  return (
    <label
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        cursor: disabled ? 'not-allowed' : 'pointer',
        fontSize: '12px',
        color: 'var(--color-text-primary)',
      }}
    >
      <input
        type="checkbox"
        checked={Boolean(value)}
        disabled={disabled}
        onChange={(e) => onChange(param.key, e.target.checked)}
        style={{ cursor: disabled ? 'not-allowed' : 'pointer' }}
      />
      <span>{value ? 'Ya / Aktif' : 'Tidak / Nonaktif'}</span>
    </label>
  )
}
