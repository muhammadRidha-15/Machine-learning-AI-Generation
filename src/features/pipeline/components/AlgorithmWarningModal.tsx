import { useId } from 'react'
import { usePipelineStore } from '../../../stores/pipeline'
import { LuTriangleAlert, LuArrowRight, LuX } from 'react-icons/lu'
import { useFocusTrap } from '../../../shared/hooks/useFocusTrap'

interface AlgorithmWarningModalProps {
  isOpen: boolean
  onClose: () => void
  onSwitchToRecommended: () => void
  onKeepChoice: () => void
}

export function AlgorithmWarningModal({ isOpen, onClose, onSwitchToRecommended, onKeepChoice }: AlgorithmWarningModalProps) {
  const algorithm = usePipelineStore(s => s.algorithm)
  const recommendation = usePipelineStore(s => s.algorithmRecommendation)
  const validationResult = usePipelineStore(s => s.algorithmValidationResult)
  const titleId = useId()
  const descId = useId()

  const dialogRef = useFocusTrap<HTMLDivElement>({
    isOpen,
    onClose,
    closeOnEscape: true,
  })

  if (!isOpen) return null

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 100,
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
          backdropFilter: 'blur(4px)',
        }}
      />

      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        tabIndex={-1}
        onClick={e => e.stopPropagation()}
        style={{
          position: 'relative',
          zIndex: 1,
          width: '100%',
          maxWidth: '460px',
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: 'var(--radius-lg)',
          overflow: 'hidden',
          outline: 'none',
        }}
      >
        {/* Header */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
          padding: '20px 24px 16px',
          borderBottom: '1px solid var(--color-border)',
        }}>
          <div style={{
            width: '40px',
            height: '40px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'rgba(245, 158, 11, 0.1)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}>
            <LuTriangleAlert size={20} color="#f59e0b" />
          </div>
          <div style={{ flex: 1 }}>
            <h2 id={titleId} style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
              Peringatan Kesesuaian
            </h2>
            <p id={descId} style={{ margin: 0, fontSize: '12px', color: 'var(--color-text-secondary)' }}>
              Algoritma yang dipilih mungkin kurang optimal
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Tutup dialog peringatan"
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--color-text-secondary)',
              cursor: 'pointer',
              padding: '4px',
              borderRadius: 'var(--radius-sm)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <LuX size={18} />
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Validation Result */}
          {validationResult && (
            <div style={{
              fontSize: '14px',
              lineHeight: 1.6,
              color: 'var(--color-text-secondary)',
              padding: '12px 16px',
              backgroundColor: 'rgba(245, 158, 11, 0.05)',
              border: '1px solid rgba(245, 158, 11, 0.15)',
              borderRadius: 'var(--radius-md)',
            }}>
              {validationResult}
            </div>
          )}

          {/* Comparison */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            {/* User's Choice */}
            <div style={{
              flex: 1,
              padding: '12px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid rgba(239, 68, 68, 0.2)',
              backgroundColor: 'rgba(239, 68, 68, 0.05)',
              textAlign: 'center',
            }}>
              <p style={{ margin: '0 0 4px', fontSize: '12px', color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Pilihan Anda</p>
              <p style={{ margin: 0, fontSize: '14px', fontWeight: 600, color: '#ef4444' }}>{algorithm || '?'}</p>
            </div>

            <LuArrowRight size={16} color="var(--color-text-secondary)" style={{ flexShrink: 0 }} />

            {/* AI Recommendation */}
            <div style={{
              flex: 1,
              padding: '12px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid rgba(16, 185, 129, 0.2)',
              backgroundColor: 'rgba(16, 185, 129, 0.05)',
              textAlign: 'center',
            }}>
              <p style={{ margin: '0 0 4px', fontSize: '12px', color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Rekomendasi AI</p>
              <p style={{ margin: 0, fontSize: '14px', fontWeight: 600, color: '#10b981' }}>{recommendation?.algorithm || '?'}</p>
            </div>
          </div>
        </div>

        {/* Actions */}
        <div style={{
          display: 'flex',
          gap: '8px',
          padding: '16px 24px 20px',
          borderTop: '1px solid var(--color-border)',
        }}>
          <button
            onClick={onKeepChoice}
            style={{
              flex: 1,
              padding: '8px 16px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-border)',
              backgroundColor: 'transparent',
              color: 'var(--color-text-secondary)',
              fontSize: '14px',
              fontWeight: 500,
              cursor: 'pointer',
              transition: 'all 0.15s',
            }}
          >
            Tetap Lanjutkan
          </button>
          <button
            onClick={onSwitchToRecommended}
            style={{
              flex: 1,
              padding: '8px 16px',
              borderRadius: 'var(--radius-md)',
              border: 'none',
              backgroundColor: '#10b981',
              color: '#fff',
              fontSize: '14px',
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'all 0.15s',
            }}
          >
            Ganti ke Rekomendasi
          </button>
        </div>
      </div>
    </div>
  )
}
