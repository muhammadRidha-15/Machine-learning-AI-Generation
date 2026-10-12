import { useState, useEffect } from 'react'
import { LuInfo, LuSettings, LuRefreshCw, LuCheck } from 'react-icons/lu'
import type { StepParameter } from '../../../../types'
import { NumberParamInput } from './params/NumberParamInput'
import { SelectParamInput } from './params/SelectParamInput'
import { BooleanParamInput } from './params/BooleanParamInput'
import { StringParamInput } from './params/StringParamInput'

interface StepParameterPanelProps {
  parameters: StepParameter[]
  onApplyParameters: (updatedParams: Record<string, unknown>) => Promise<void>
  disabled?: boolean
}

export function StepParameterPanel({
  parameters,
  onApplyParameters,
  disabled = false,
}: StepParameterPanelProps) {
  const [paramValues, setParamValues] = useState<Record<string, unknown>>({})
  const [activeInfoKey, setActiveInfoKey] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [appliedSuccess, setAppliedSuccess] = useState(false)

  useEffect(() => {
    const initial: Record<string, unknown> = {}
    parameters.forEach((p) => {
      initial[p.key] = p.value
    })
    setParamValues(initial)
  }, [parameters])

  if (!parameters || parameters.length === 0) return null

  const isChanged = parameters.some((p) => paramValues[p.key] !== p.value)

  const handleChange = (key: string, val: unknown) => {
    setParamValues((prev) => ({ ...prev, [key]: val }))
    setAppliedSuccess(false)
  }

  const handleApply = async () => {
    if (disabled || isSubmitting) return
    setIsSubmitting(true)
    try {
      await onApplyParameters(paramValues)
      setAppliedSuccess(true)
      setTimeout(() => setAppliedSuccess(false), 3000)
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div
      style={{
        padding: '12px 20px',
        borderBottom: '1px solid var(--color-border)',
        backgroundColor: 'rgba(255, 255, 255, 0.02)',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <LuSettings size={14} style={{ color: 'var(--color-primary)' }} />
          <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
            Parameter Konfigurasi Step
          </span>
          <span style={{ fontSize: '12px', color: 'var(--color-text-secondary)' }}>
            ({parameters.length} parameter)
          </span>
        </div>

        {isChanged && (
          <button
            onClick={handleApply}
            disabled={disabled || isSubmitting}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '12px',
              fontWeight: 500,
              padding: '4px 12px',
              borderRadius: 'var(--radius-sm)',
              border: 'none',
              backgroundColor: 'var(--color-primary)',
              color: '#ffffff',
              cursor: disabled || isSubmitting ? 'not-allowed' : 'pointer',
              opacity: disabled || isSubmitting ? 0.6 : 1,
              transition: 'all 0.2s ease',
            }}
          >
            {isSubmitting ? (
              <>
                <LuRefreshCw size={12} className="animate-spin" /> Menerapkan...
              </>
            ) : (
              <>
                <LuCheck size={12} /> Terapkan Perubahan
              </>
            )}
          </button>
        )}

        {appliedSuccess && !isChanged && (
          <span style={{ fontSize: '12px', color: '#10b981', fontWeight: 500 }}>
            ✓ Parameter diterapkan & script diperbarui
          </span>
        )}
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
          gap: '8px',
        }}
      >
        {parameters.map((param) => {
          const val = paramValues[param.key] ?? param.value
          const isSelected = activeInfoKey === param.key

          return (
            <div
              key={param.key}
              style={{
                padding: '8px 12px',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-border)',
                backgroundColor: 'var(--color-ground)',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <label style={{ fontSize: '12px', fontWeight: 500, color: 'var(--color-text-primary)' }}>
                  {param.label}
                </label>
                <button
                  type="button"
                  onClick={() => setActiveInfoKey(isSelected ? null : param.key)}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: '2px',
                    cursor: 'pointer',
                    color: isSelected ? 'var(--color-primary)' : 'var(--color-text-secondary)',
                    display: 'flex',
                    alignItems: 'center',
                  }}
                  title="Penjelasan Parameter"
                >
                  <LuInfo size={13} />
                </button>
              </div>

              {isSelected && (
                <div
                  style={{
                    fontSize: '12px',
                    color: 'var(--color-text-secondary)',
                    backgroundColor: 'var(--color-surface)',
                    padding: '6px 8px',
                    borderRadius: 'var(--radius-sm)',
                    lineHeight: 1.4,
                    border: '1px solid var(--color-border)',
                  }}
                >
                  {param.description}
                  {param.default !== undefined && (
                    <div style={{ marginTop: '2px', opacity: 0.8 }}>
                      Default: {String(param.default)}
                    </div>
                  )}
                </div>
              )}

              {param.param_type === 'number' && (
                <NumberParamInput
                  param={param}
                  value={val}
                  disabled={disabled || isSubmitting}
                  onChange={handleChange}
                />
              )}

              {param.param_type === 'select' && (
                <SelectParamInput
                  param={param}
                  value={val}
                  disabled={disabled || isSubmitting}
                  onChange={handleChange}
                />
              )}

              {param.param_type === 'boolean' && (
                <BooleanParamInput
                  param={param}
                  value={val}
                  disabled={disabled || isSubmitting}
                  onChange={handleChange}
                />
              )}

              {param.param_type === 'string' && (
                <StringParamInput
                  param={param}
                  value={val}
                  disabled={disabled || isSubmitting}
                  onChange={handleChange}
                />
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
