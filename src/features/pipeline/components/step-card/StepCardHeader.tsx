import { LuLock, LuPin, LuFilePlus } from 'react-icons/lu'
import { open } from '@tauri-apps/plugin-dialog'
import type { PlannedStep } from '../../../../types'
import { DeleteStepButton } from '../step-manipulation/DeleteStepButton'
import { StepMemoryBadge } from '../StepMemoryBadge'
import { usePipelineStore } from '../../../../stores/pipeline'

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
  const addSecondaryFile = usePipelineStore((s) => s.addSecondaryFile)

  const handleAddSecondaryFile = async () => {
    try {
      const selected = await open({
        multiple: true,
        filters: [{ name: 'CSV', extensions: ['csv'] }],
      })
      if (selected) {
        const paths = Array.isArray(selected) ? selected : [selected]
        paths.forEach((path) => addSecondaryFile(path))
      }
    } catch (err) {
      console.error('Pick file error:', err)
    }
  }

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
          <StepMemoryBadge
            memoryUsed={step.reason?.toLowerCase().includes('memori') ? step.step_type : null}
            isUserCreated={step.step_type === 'custom' || step.step_type === 'custom_transformation'}
          />
        </div>
        {step.reason && (
          <div style={{ fontSize: '12px', color: 'var(--color-text-tertiary)', fontStyle: 'italic', marginTop: '2px' }}>
            {step.reason}
          </div>
        )}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
        {step.step_type === 'load_data' ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              onClick={handleAddSecondaryFile}
              title="Tambah Dataset Sekunder (Multi-File)"
              style={{
                fontSize: '12px',
                fontWeight: 600,
                padding: '4px 12px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--color-primary)',
                backgroundColor: 'var(--color-primary-subtle)',
                color: 'var(--color-primary)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              <LuFilePlus size={13} />
              + File Sekunder
            </button>
            <span title="Step pinned (tidak dapat dihapus)" style={{ display: 'flex', alignItems: 'center', color: 'var(--color-primary)' }}>
              <LuPin size={16} />
            </span>
          </div>
        ) : (
          <DeleteStepButton stepId={step.id} status={step.status} />
        )}
        <span style={{ fontSize: '12px', fontWeight: 500, color: statusColor, display: 'flex', alignItems: 'center', gap: '4px' }}>
          {locked ? (
            <span title="Menunggu step sebelumnya diselesaikan" style={{ display: 'flex', alignItems: 'center', cursor: 'help' }}>
              <LuLock size={16} color="var(--color-error)" />
            </span>
          ) : statusLabel}
        </span>
      </div>
    </div>
  )
}
