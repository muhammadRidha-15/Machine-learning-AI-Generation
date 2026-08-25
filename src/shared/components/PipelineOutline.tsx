// filepath: src/shared/components/PipelineOutline.tsx
import { usePipelineStore } from '../../stores/pipeline'
import {
  LuCircleCheck,
  LuLoaderCircle,
  LuCircleAlert,
  LuCircle,
  LuGitBranch,
  LuChevronRight,
  LuLayers,
} from 'react-icons/lu'

export function PipelineOutline() {
  const plannedSteps = usePipelineStore((s) => s.plannedSteps)
  const isLoading = usePipelineStore((s) => s.isLoading)

  const handleStepClick = (stepId: string) => {
    const el = document.getElementById(`step-${stepId}`)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }

  if (plannedSteps.length === 0) {
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '40px 16px',
          textAlign: 'center',
          color: 'var(--color-text-tertiary)',
        }}
      >
        <div
          style={{
            width: '44px',
            height: '44px',
            borderRadius: '12px',
            backgroundColor: 'var(--color-surface-raised)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: '12px',
          }}
        >
          <LuGitBranch style={{ fontSize: '22px', color: 'var(--color-text-secondary)' }} />
        </div>
        <p style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-secondary)', margin: '0 0 4px 0' }}>
          Belum Ada Step
        </p>
        <p style={{ fontSize: '12px', margin: 0, lineHeight: 1.5 }}>
          Jelaskan tujuan analisis pada workspace utama untuk menghasilkan pipeline otomatis.
        </p>
      </div>
    )
  }

  const completedCount = plannedSteps.filter(
    (s) => s.status === 'success' || s.execution_result?.success === true
  ).length

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {/* Header Info */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '10px 12px',
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: '8px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <LuLayers style={{ fontSize: '16px', color: 'var(--color-primary)' }} />
          <div>
            <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
              {plannedSteps.length} Steps Planned
            </div>
            <div style={{ fontSize: '11px', color: 'var(--color-text-secondary)' }}>
              {completedCount} of {plannedSteps.length} Selesai
            </div>
          </div>
        </div>

        {isLoading && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: 'var(--color-primary)' }}>
            <LuLoaderCircle className="animate-spin" style={{ fontSize: '14px' }} />
            <span>Memproses...</span>
          </div>
        )}
      </div>

      {/* Steps Navigation Tree */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
        {plannedSteps.map((step, idx) => {
          const isRunning = step.status === 'running'
          const isSuccess = step.status === 'success' || step.execution_result?.success === true
          const isError = step.status === 'failed' || step.execution_result?.success === false

          return (
            <div
              key={step.id}
              onClick={() => handleStepClick(step.id)}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '8px 10px',
                borderRadius: '6px',
                backgroundColor: isRunning ? 'var(--color-primary-subtle)' : 'var(--color-surface)',
                border: '1px solid',
                borderColor: isRunning ? 'var(--color-primary)' : 'var(--color-border)',
                cursor: 'pointer',
                transition: 'all 120ms ease',
              }}
              onMouseEnter={(e) => {
                if (!isRunning) {
                  e.currentTarget.style.backgroundColor = 'var(--color-surface-raised)'
                }
              }}
              onMouseLeave={(e) => {
                if (!isRunning) {
                  e.currentTarget.style.backgroundColor = 'var(--color-surface)'
                }
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                {/* Step status icon */}
                {isRunning ? (
                  <LuLoaderCircle className="animate-spin" style={{ fontSize: '14px', color: 'var(--color-primary)', flexShrink: 0 }} />
                ) : isSuccess ? (
                  <LuCircleCheck style={{ fontSize: '14px', color: 'var(--color-success)', flexShrink: 0 }} />
                ) : isError ? (
                  <LuCircleAlert style={{ fontSize: '14px', color: 'var(--color-error)', flexShrink: 0 }} />
                ) : (
                  <LuCircle style={{ fontSize: '14px', color: 'var(--color-text-tertiary)', flexShrink: 0 }} />
                )}

                <div style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--color-text-tertiary)', marginRight: '6px' }}>
                    #{idx + 1}
                  </span>
                  <span style={{ fontSize: '12px', fontWeight: 500, color: 'var(--color-text-primary)' }}>
                    {step.step_name}
                  </span>
                </div>
              </div>

              <LuChevronRight style={{ fontSize: '14px', color: 'var(--color-text-tertiary)', flexShrink: 0 }} />
            </div>
          )
        })}
      </div>
    </div>
  )
}
