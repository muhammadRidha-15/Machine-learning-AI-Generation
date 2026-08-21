import { useState } from 'react'
import { LuTrash2 } from 'react-icons/lu'
import { usePipelineStore } from '../../../../stores/pipeline'

interface DeleteStepButtonProps {
  stepId: string
  status: string
}

export function DeleteStepButton({ stepId, status }: DeleteStepButtonProps) {
  const [showConfirm, setShowConfirm] = useState(false)
  const deleteStep = usePipelineStore((s) => s.deleteStep)
  const isLoading = usePipelineStore((s) => s.isLoading)

  if (status !== 'pending') return null

  const handleDelete = async (e: React.MouseEvent) => {
    e.stopPropagation()
    await deleteStep(stepId)
    setShowConfirm(false)
  }

  return (
    <>
      <button
        onClick={(e) => {
          e.stopPropagation()
          setShowConfirm(true)
        }}
        title="Hapus Step"
        style={{
          background: 'none',
          border: 'none',
          cursor: 'pointer',
          color: 'var(--color-error)',
          padding: '4px',
          borderRadius: '6px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          opacity: 0.7,
          transition: 'opacity 150ms ease-out',
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.opacity = '1'
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.opacity = '0.7'
        }}
      >
        <LuTrash2 size={16} />
      </button>

      {showConfirm && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
          }}
        >
          <div style={{
            backgroundColor: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
            borderRadius: '12px',
            padding: '20px',
            maxWidth: '360px',
            width: '100%',
          }}>
            <h4 style={{
              fontSize: '15px',
              fontWeight: 600,
              color: 'var(--color-text-primary)',
              margin: '0 0 8px',
            }}>
              Hapus Step?
            </h4>
            <p style={{
              fontSize: '13px',
              color: 'var(--color-text-secondary)',
              margin: '0 0 16px',
              lineHeight: 1.4,
            }}>
              Step ini akan dihapus dari pipeline dan urutan langkah akan disesuaikan.
            </p>
            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  setShowConfirm(false)
                }}
                style={{
                  flex: 1,
                  padding: '8px 12px',
                  borderRadius: '8px',
                  border: '1px solid var(--color-border)',
                  backgroundColor: 'transparent',
                  color: 'var(--color-text-secondary)',
                  fontSize: '13px',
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
                  flex: 1,
                  padding: '8px 12px',
                  borderRadius: '8px',
                  border: 'none',
                  backgroundColor: 'var(--color-error)',
                  color: '#ffffff',
                  fontSize: '13px',
                  fontWeight: 500,
                  cursor: isLoading ? 'not-allowed' : 'pointer',
                }}
              >
                Hapus
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
