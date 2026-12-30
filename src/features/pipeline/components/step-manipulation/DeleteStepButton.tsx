// filepath: src/features/pipeline/components/step-manipulation/DeleteStepButton.tsx
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { LuTrash2 } from 'react-icons/lu'
import { usePipelineStore } from '../../../../stores/pipeline'

interface DeleteStepButtonProps {
  stepId: string
  status: string
  stepType: string
}

export const MANDATORY_STEP_ANCHORS = new Set([
  'load_data',
  'split_data',
  'train_test_data',
  'training',
  'model_comparison',
  'evaluation',
])

export function canDeleteStep(status: string, stepType: string): boolean {
  return (status === 'pending' || status === 'failed') && !MANDATORY_STEP_ANCHORS.has(stepType)
}

export function DeleteStepButton({ stepId, status, stepType }: DeleteStepButtonProps) {
  const [showConfirm, setShowConfirm] = useState(false)
  const deleteStep = usePipelineStore((s) => s.deleteStep)
  const isLoading = usePipelineStore((s) => s.isLoading)

  if (!canDeleteStep(status, stepType)) return null

  const handleDelete = async (e: React.MouseEvent) => {
    e.stopPropagation()
    await deleteStep(stepId)
    setShowConfirm(false)
  }

  const modalContent = showConfirm ? (
    <div
      onClick={(e) => {
        e.stopPropagation()
        setShowConfirm(false)
      }}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.65)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9999,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: 'var(--radius-lg)',
          padding: '24px',
          maxWidth: '400px',
          width: '90%',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)',
        }}
      >
        <h4
          style={{
            fontSize: '16px',
            fontWeight: 600,
            color: 'var(--color-text-primary)',
            margin: '0 0 8px',
          }}
        >
          Hapus Step?
        </h4>
        <p
          style={{
            fontSize: '14px',
            color: 'var(--color-text-secondary)',
            margin: '0 0 20px',
            lineHeight: 1.5,
          }}
        >
          Step ini akan dihapus dari pipeline dan urutan langkah akan disesuaikan.
        </p>
        <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
          <button
            onClick={(e) => {
              e.stopPropagation()
              setShowConfirm(false)
            }}
            style={{
              padding: '8px 16px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-border)',
              backgroundColor: 'var(--color-surface-raised)',
              color: 'var(--color-text-secondary)',
              fontSize: '14px',
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            Batal
          </button>
          <button
            onClick={handleDelete}
            disabled={isLoading}
            style={{
              padding: '8px 16px',
              borderRadius: 'var(--radius-md)',
              border: 'none',
              backgroundColor: 'var(--color-error)',
              color: '#ffffff',
              fontSize: '14px',
              fontWeight: 500,
              cursor: isLoading ? 'not-allowed' : 'pointer',
            }}
          >
            Hapus
          </button>
        </div>
      </div>
    </div>
  ) : null

  return (
    <>
      <button
        onClick={(e) => {
          e.stopPropagation()
          setShowConfirm(true)
        }}
        title="Hapus Step"
        className="opacity-70 hover:opacity-100 transition-opacity duration-150 cursor-pointer"
        style={{
          background: 'none',
          border: 'none',
          color: 'var(--color-error)',
          padding: '4px',
          borderRadius: 'var(--radius-sm)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <LuTrash2 size={16} />
      </button>

      {modalContent && createPortal(modalContent, document.body)}
    </>
  )
}
