import { useState, useId } from 'react'
import { LuSparkles, LuCircleCheck, LuCircleAlert, LuX, LuCode, LuPlay } from 'react-icons/lu'
import { usePipelineStore } from '../../../stores/pipeline'
import { useFocusTrap } from '../../../shared/hooks/useFocusTrap'

export function CustomStepReviewModal() {
  const customStepReview = usePipelineStore((s) => s.customStepReview)
  const clearCustomStepReview = usePipelineStore((s) => s.clearCustomStepReview)
  const saveCustomStepScript = usePipelineStore((s) => s.saveCustomStepScript)
  const runStep = usePipelineStore((s) => s.runStep)
  const isLoading = usePipelineStore((s) => s.isLoading)

  const [activeTab, setActiveTab] = useState<'recommended' | 'original'>('recommended')
  const titleId = useId()
  const descId = useId()

  const dialogRef = useFocusTrap<HTMLDivElement>({
    isOpen: !!customStepReview,
    onClose: clearCustomStepReview,
    closeOnEscape: !isLoading,
  })

  if (!customStepReview) return null

  const { stepId, stepName, result } = customStepReview
  const { has_recommendation, detected_technique, explanation, original_code, recommended_code, improvements } = result

  const handleApprove = async () => {
    await saveCustomStepScript(stepId, recommended_code)
    clearCustomStepReview()
    await runStep(stepId, 'custom')
  }

  const handleKeepOriginal = async () => {
    await saveCustomStepScript(stepId, original_code)
    clearCustomStepReview()
    await runStep(stepId, 'custom')
  }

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
        onClick={isLoading ? undefined : clearCustomStepReview}
        style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.6)',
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
        onClick={(e) => e.stopPropagation()}
        style={{
          position: 'relative',
          zIndex: 1,
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: 'var(--radius-lg)',
          width: '100%',
          maxWidth: '680px',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
          overflow: 'hidden',
          outline: 'none',
        }}
      >
        {/* Header */}
        <div style={{
          padding: '20px 24px',
          borderBottom: '1px solid var(--color-border)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          backgroundColor: 'var(--color-ground)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{
              padding: '8px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'rgba(59, 130, 246, 0.1)',
              color: 'var(--color-primary, #3b82f6)',
              display: 'flex',
            }}>
              <LuSparkles size={20} />
            </div>
            <div>
              <h3 id={titleId} style={{
                fontSize: '16px',
                fontWeight: 600,
                color: 'var(--color-text-primary)',
                margin: 0,
              }}>
                Review Best-Practice: {stepName}
              </h3>
              <p id={descId} style={{
                fontSize: '12px',
                color: 'var(--color-text-muted)',
                margin: '2px 0 0 0',
              }}>
                Teknik Terdeteksi: <span style={{ fontWeight: 600, color: 'var(--color-text-primary)' }}>{detected_technique}</span>
              </p>
            </div>
          </div>

          <button
            onClick={clearCustomStepReview}
            disabled={isLoading}
            aria-label="Tutup review custom step"
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--color-text-muted)',
              cursor: 'pointer',
              padding: '6px',
              borderRadius: 'var(--radius-sm)',
              display: 'flex',
            }}
          >
            <LuX size={18} />
          </button>
        </div>

        {/* Content Body */}
        <div style={{
          padding: '20px 24px',
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
        }}>
          {/* Explanation Box */}
          <div style={{
            padding: '14px 16px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: has_recommendation ? 'rgba(59, 130, 246, 0.08)' : 'rgba(34, 197, 94, 0.08)',
            border: `1px solid ${has_recommendation ? 'rgba(59, 130, 246, 0.2)' : 'rgba(34, 197, 94, 0.2)'}`,
            display: 'flex',
            gap: '12px',
            alignItems: 'flex-start',
          }}>
            {has_recommendation ? (
              <LuCircleAlert size={18} style={{ color: '#3b82f6', flexShrink: 0, marginTop: '2px' }} />
            ) : (
              <LuCircleCheck size={18} style={{ color: '#22c55e', flexShrink: 0, marginTop: '2px' }} />
            )}
            <div style={{ fontSize: '14px', lineHeight: '1.5', color: 'var(--color-text-primary)' }}>
              <strong>{has_recommendation ? 'Rekomendasi Optimasi AI:' : 'Kode Sesuai Standar:'}</strong>
              <p style={{ margin: '4px 0 0 0', color: 'var(--color-text-muted)' }}>{explanation}</p>
            </div>
          </div>

          {/* Improvements List if any */}
          {improvements.length > 0 && (
            <div style={{
              backgroundColor: 'var(--color-ground)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-md)',
              padding: '14px 16px',
            }}>
              <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                Penyempurnaan Berbasis Best-Practice
              </span>
              <ul style={{
                margin: '8px 0 0 0',
                paddingLeft: '0',
                listStyle: 'none',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
              }}>
                {improvements.map((item, idx) => (
                  <li key={idx} style={{
                    fontSize: '14px',
                    color: 'var(--color-text-primary)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}>
                    <LuCircleCheck size={14} style={{ color: '#22c55e', flexShrink: 0 }} />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Code Viewer / Tabs */}
          <div>
            <div style={{
              display: 'flex',
              gap: '8px',
              marginBottom: '10px',
              borderBottom: '1px solid var(--color-border)',
              paddingBottom: '8px',
            }}>
              <button
                onClick={() => setActiveTab('recommended')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '14px',
                  fontWeight: activeTab === 'recommended' ? 600 : 400,
                  padding: '6px 12px',
                  borderRadius: 'var(--radius-sm)',
                  border: 'none',
                  backgroundColor: activeTab === 'recommended' ? 'var(--color-primary, #3b82f6)' : 'transparent',
                  color: activeTab === 'recommended' ? '#ffffff' : 'var(--color-text-muted)',
                  cursor: 'pointer',
                }}
              >
                <LuSparkles size={14} />
                Kode Rekomendasi AI
              </button>
              <button
                onClick={() => setActiveTab('original')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '14px',
                  fontWeight: activeTab === 'original' ? 600 : 400,
                  padding: '6px 12px',
                  borderRadius: 'var(--radius-sm)',
                  border: 'none',
                  backgroundColor: activeTab === 'original' ? 'var(--color-primary, #3b82f6)' : 'transparent',
                  color: activeTab === 'original' ? '#ffffff' : 'var(--color-text-muted)',
                  cursor: 'pointer',
                }}
              >
                <LuCode size={14} />
                Kode Original
              </button>
            </div>

            <pre style={{
              margin: 0,
              padding: '14px 16px',
              backgroundColor: 'var(--color-ground)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-md)',
              fontSize: '12px',
              fontFamily: 'monospace',
              color: 'var(--color-text-primary)',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-all',
              maxHeight: '220px',
              overflowY: 'auto',
            }}>
              <code>{activeTab === 'recommended' ? recommended_code : original_code}</code>
            </pre>
          </div>
        </div>

        {/* Footer Action Buttons */}
        <div style={{
          padding: '16px 24px',
          borderTop: '1px solid var(--color-border)',
          display: 'flex',
          justifyContent: 'flex-end',
          alignItems: 'center',
          gap: '8px',
          backgroundColor: 'var(--color-ground)',
        }}>
          <button
            onClick={clearCustomStepReview}
            disabled={isLoading}
            style={{
              padding: '8px 16px',
              fontSize: '14px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-border)',
              backgroundColor: 'var(--color-surface)',
              color: 'var(--color-text-primary)',
              cursor: 'pointer',
            }}
          >
            Batal
          </button>
          <button
            onClick={handleKeepOriginal}
            disabled={isLoading}
            style={{
              padding: '8px 16px',
              fontSize: '14px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-border)',
              backgroundColor: 'var(--color-surface)',
              color: 'var(--color-text-primary)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <LuCode size={14} />
            Tolak (Kode Original)
          </button>
          <button
            onClick={handleApprove}
            disabled={isLoading}
            style={{
              padding: '8px 20px',
              fontSize: '14px',
              fontWeight: 500,
              borderRadius: 'var(--radius-md)',
              border: 'none',
              backgroundColor: 'var(--color-primary, #3b82f6)',
              color: '#ffffff',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <LuPlay size={14} />
            {has_recommendation ? 'Setuju & Jalankan' : 'Jalankan Step'}
          </button>
        </div>
      </div>
    </div>
  )
}
