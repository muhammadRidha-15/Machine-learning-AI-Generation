import { usePipelineStore } from '../../../stores/pipeline'
import { StepCard } from './step-card/StepCard'
import { Play, Loader2 } from 'lucide-react'

export function PipelinePanel() {
  const datasetProfile = usePipelineStore((s) => s.datasetProfile)
  const targetColumn = usePipelineStore((s) => s.targetColumn)
  const targetColumns = usePipelineStore((s) => s.targetColumns)
  const objective = usePipelineStore((s) => s.objective)
  const plannedSteps = usePipelineStore((s) => s.plannedSteps)
  const planPipeline = usePipelineStore((s) => s.planPipeline)
  const isLoading = usePipelineStore((s) => s.isLoading)

  if (plannedSteps.length === 0) {
    if (!datasetProfile) return null

    const effectiveTargets = targetColumns.length > 0 ? targetColumns : (targetColumn ? [targetColumn] : [])
    const canStart = effectiveTargets.length > 0 || Boolean(objective)

    return (
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '40px 24px',
        backgroundColor: 'var(--color-surface)',
        border: '1px solid var(--color-border)',
        borderRadius: '12px',
        textAlign: 'center',
      }}>
        <div style={{
          width: '48px',
          height: '48px',
          borderRadius: '12px',
          backgroundColor: 'var(--color-primary-subtle)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          marginBottom: '16px',
        }}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
            <path d="M4 6h16M4 12h16M4 18h16" stroke="var(--color-primary)" strokeWidth="2" strokeLinecap="round"/>
            <circle cx="8" cy="6" r="2" fill="var(--color-primary)"/>
            <circle cx="16" cy="12" r="2" fill="var(--color-primary)"/>
            <circle cx="10" cy="18" r="2" fill="var(--color-primary)"/>
          </svg>
        </div>
        <h3 style={{ fontSize: '16px', fontWeight: 600, color: 'var(--color-text-primary)', margin: '0 0 6px' }}>
          Pipeline siap dimulai
        </h3>
        <p style={{ fontSize: '13px', color: 'var(--color-text-secondary)', margin: '0 0 20px', maxWidth: '400px', lineHeight: 1.5 }}>
          AI akan menganalisis dataset dan menyusun langkah preprocessing yang relevan
        </p>
        <button
          onClick={() => { if (canStart) void planPipeline(effectiveTargets, objective) }}
          disabled={!canStart || isLoading}
          style={{
            padding: '12px 28px',
            borderRadius: '10px',
            border: 'none',
            backgroundColor: canStart ? 'var(--color-primary)' : 'var(--color-border)',
            color: canStart ? 'white' : 'var(--color-text-tertiary)',
            fontSize: '14px',
            fontWeight: 500,
            cursor: canStart && !isLoading ? 'pointer' : 'not-allowed',
            fontFamily: 'inherit',
            transition: 'all 150ms ease-out',
            opacity: isLoading ? 0.7 : 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            minWidth: '140px',
          }}
        >
          {isLoading ? (
            <>
              <Loader2 size={20} className="animate-spin" />
              <span>Menyiapkan Pipeline...</span>
            </>
          ) : (
            <>
              <Play size={20} />
              <span>Mulai Pipeline</span>
            </>
          )}
        </button>
        {!canStart && (
          <span style={{ fontSize: '12px', color: 'var(--color-warning)', marginTop: '8px' }}>
            Pilih kolom target dulu
          </span>
        )}
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {plannedSteps.map((step, index) => {
        const isLocked = index > 0 && !plannedSteps[index - 1].user_decision
        return <StepCard key={step.id} step={step} locked={isLocked} />
      })}
    </div>
  )
}
