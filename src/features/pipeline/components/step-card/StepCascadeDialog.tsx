import { useId } from 'react'
import { useFocusTrap } from '../../../../shared/hooks/useFocusTrap'

interface StepCascadeDialogProps {
  stepName: string
  open: boolean
  onClose: () => void
  onConfirm: () => void
}

export function StepCascadeDialog({
  stepName,
  open,
  onClose,
  onConfirm,
}: StepCascadeDialogProps) {
  const titleId = useId()
  const descId = useId()

  const dialogRef = useFocusTrap<HTMLDivElement>({
    isOpen: open,
    onClose,
    closeOnEscape: true,
  })

  if (!open) return null

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000,
        padding: '16px',
      }}
    >
      {/* Backdrop overlay */}
      <div
        aria-hidden="true"
        onClick={onClose}
        style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.5)',
        }}
      />

      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        tabIndex={-1}
        style={{
          position: 'relative',
          zIndex: 1,
          backgroundColor: 'var(--color-surface)',
          padding: '24px',
          borderRadius: 'var(--radius-lg)',
          maxWidth: '450px',
          width: '100%',
          border: '1px solid var(--color-border)',
          boxShadow: '0 8px 32px rgba(0, 0, 0, 0.3)',
          outline: 'none',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id={titleId} style={{ margin: '0 0 12px 0', fontSize: '16px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
          Re-run & Cascade Confirmation
        </h3>
        <p id={descId} style={{ margin: '0 0 20px 0', fontSize: '14px', color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>
          This will re-run <strong>{stepName}</strong> and all subsequent steps that have been executed.
          <br /><br />
          Steps that were skipped will not be re-run.
          <br /><br />
          Are you sure you want to continue?
        </p>
        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
          <button
            onClick={onClose}
            className="hover:bg-surface-raised transition-colors duration-150 cursor-pointer"
            style={{
              padding: '8px 16px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--color-border)',
              backgroundColor: 'transparent',
              color: 'var(--color-text-secondary)',
              fontSize: '14px',
              fontFamily: 'inherit',
            }}
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            className="hover:opacity-90 transition-opacity duration-150 cursor-pointer"
            style={{
              padding: '8px 16px',
              borderRadius: 'var(--radius-sm)',
              border: 'none',
              backgroundColor: 'var(--color-primary)',
              color: 'white',
              fontSize: '14px',
              fontWeight: 500,
              fontFamily: 'inherit',
            }}
          >
            Confirm & Re-run
          </button>
        </div>
      </div>
    </div>
  )
}
