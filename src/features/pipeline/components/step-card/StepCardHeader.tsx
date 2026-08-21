import { LuLock } from 'react-icons/lu'
import type { PlannedStep } from '../../../../types'
import { DeleteStepButton } from '../step-manipulation/DeleteStepButton'

interface StepCardHeaderProps {
  step: PlannedStep
  locked: boolean
  statusColor: string
  statusLabel: string | null
  isSuccess: boolean
}

export function StepCardHeader({
  step,
  locked,
  statusColor,
  statusLabel,
  isSuccess,
}: StepCardHeaderProps) {
  return (
    <div style={{
      padding: '14px 20px',
      borderBottom: '1px solid var(--color-border)',
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'center',
      backgroundColor: isSuccess ? 'var(--color-primary-subtle)' : 'var(--color-surface)',
    }}>
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
            {step.step_name}
          </span>
          <span style={{ fontSize: '12px', color: 'var(--color-text-tertiary)' }}>
            {step.step_type}
          </span>
        </div>
        {step.reason && (
          <div style={{ fontSize: '12px', color: 'var(--color-text-tertiary)', fontStyle: 'italic', marginTop: '2px' }}>
            {step.reason}
          </div>
        )}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
        <DeleteStepButton stepId={step.id} status={step.status} />
        <span style={{ fontSize: '12px', fontWeight: 500, color: statusColor, display: 'flex', alignItems: 'center', gap: '4px' }}>
          {locked ? (
            <span title="Menunggu step sebelumnya diselesaikan" style={{ display: 'flex', alignItems: 'center', cursor: 'help' }}>
              <LuLock size={20} color="var(--color-error)" />
            </span>
          ) : statusLabel}
        </span>
      </div>
    </div>
  )
}
