import { useState, useEffect, useId } from 'react'
import { LuBrain, LuTrash2, LuCode, LuX, LuSparkles, LuHistory } from 'react-icons/lu'
import { usePipelineStore } from '../../stores/pipeline'
import { tauriInvoke } from '../../shared/utils/tauri'
import { useFocusTrap } from '../../shared/hooks/useFocusTrap'
import type { EpisodicMemoryRecord } from '../../types'

interface AiMemoryModalProps {
  isOpen: boolean
  onClose: () => void
}

export function AiMemoryModal({ isOpen, onClose }: AiMemoryModalProps) {
  const [activeTab, setActiveTab] = useState<'library' | 'experiments'>('library')
  const [experiments, setExperiments] = useState<EpisodicMemoryRecord[]>([])
  const [isLoadingExp, setIsLoadingExp] = useState(false)
  const [expandedScriptId, setExpandedScriptId] = useState<number | null>(null)
  const titleId = useId()
  const descId = useId()

  const dialogRef = useFocusTrap<HTMLDivElement>({
    isOpen,
    onClose,
    closeOnEscape: true,
  })

  const {
    librarySteps,
    fetchLibrarySteps,
    deleteLibraryStep,
    memoryStats,
    loadMemoryStats,
  } = usePipelineStore()

  useEffect(() => {
    if (isOpen) {
      fetchLibrarySteps()
      loadMemoryStats()
    }
  }, [isOpen, fetchLibrarySteps, loadMemoryStats])

  useEffect(() => {
    if (isOpen && activeTab === 'experiments') {
      setIsLoadingExp(true)
      tauriInvoke<EpisodicMemoryRecord[]>('cmd_get_episodic_memories', { limit: 20 })
        .then((res) => setExperiments(res))
        .catch((err) => console.error('Failed to fetch episodic memories:', err))
        .finally(() => setIsLoadingExp(false))
    }
  }, [isOpen, activeTab])

  if (!isOpen) return null

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 200,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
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
        style={{
          position: 'relative',
          zIndex: 1,
          width: '100%',
          maxWidth: '850px',
          maxHeight: '85vh',
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: 'var(--radius-lg)',
          boxShadow: '0 20px 40px rgba(0, 0, 0, 0.3)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          outline: 'none',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid var(--color-border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            backgroundColor: 'var(--color-surface-raised)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <LuBrain size={20} style={{ color: 'var(--color-primary)' }} />
            <div>
              <h2 id={titleId} style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                AI Memory & Step Library
              </h2>
              <p id={descId} style={{ margin: 0, fontSize: '12px', color: 'var(--color-text-secondary)' }}>
                {memoryStats ? `${memoryStats.library_validated_count} step tervalidasi di library` : 'Memuat statistik memori...'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Tutup jendela memori AI"
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--color-text-secondary)',
              cursor: 'pointer',
              padding: '4px',
              borderRadius: 'var(--radius-sm)',
            }}
          >
            <LuX size={18} />
          </button>
        </div>

        {/* Tab Switcher */}
        <div
          style={{
            display: 'flex',
            borderBottom: '1px solid var(--color-border)',
            backgroundColor: 'var(--color-surface)',
            padding: '0 16px',
          }}
        >
          <button
            onClick={() => setActiveTab('library')}
            style={{
              padding: '8px 16px',
              border: 'none',
              borderBottom: activeTab === 'library' ? '2px solid var(--color-primary)' : '2px solid transparent',
              backgroundColor: 'transparent',
              color: activeTab === 'library' ? 'var(--color-primary)' : 'var(--color-text-secondary)',
              fontWeight: activeTab === 'library' ? 600 : 400,
              fontSize: '14px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <LuSparkles size={14} />
            <span>Step Library ({librarySteps.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('experiments')}
            style={{
              padding: '8px 16px',
              border: 'none',
              borderBottom: activeTab === 'experiments' ? '2px solid var(--color-primary)' : '2px solid transparent',
              backgroundColor: 'transparent',
              color: activeTab === 'experiments' ? 'var(--color-primary)' : 'var(--color-text-secondary)',
              fontWeight: activeTab === 'experiments' ? 600 : 400,
              fontSize: '14px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <LuHistory size={14} />
            <span>Riwayat Eksperimen ({experiments.length})</span>
          </button>
        </div>

        {/* Content Body */}
        <div style={{ padding: '16px', overflowY: 'auto', flex: 1 }}>
          {activeTab === 'library' && (
            <div>
              {librarySteps.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '40px 16px', color: 'var(--color-text-secondary)' }}>
                  <LuBrain size={36} style={{ color: 'var(--color-primary)', marginBottom: '8px', opacity: 0.5 }} />
                  <p style={{ margin: 0, fontSize: '14px', fontWeight: 500 }}>Belum Ada Step Library Tervalidasi</p>
                  <p style={{ margin: '4px 0 0', fontSize: '12px' }}>
                    Custom step yang Anda buat di pipeline akan divalidasi AI secara otomatis pasca tahap Evaluation.
                  </p>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {librarySteps.map((step) => {
                    const isExpanded = expandedScriptId === step.id
                    return (
                      <div
                        key={step.id}
                        style={{
                          border: '1px solid var(--color-border)',
                          borderRadius: 'var(--radius-md)',
                          padding: '12px 16px',
                          backgroundColor: 'var(--color-surface-raised)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '8px',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                              {step.step_name || step.step_type}
                            </span>
                            {step.is_user_created && (
                              <span
                                style={{
                                  fontSize: '10px',
                                  padding: '2px 8px',
                                  borderRadius: 'var(--radius-xs)',
                                  backgroundColor: 'rgba(160, 82, 45, 0.15)',
                                  color: '#a0522d',
                                  fontWeight: 600,
                                }}
                              >
                                [Kustom]
                              </span>
                            )}
                            <span
                              style={{
                                fontSize: '10px',
                                padding: '2px 8px',
                                borderRadius: 'var(--radius-xs)',
                                backgroundColor: 'rgba(61, 122, 95, 0.15)',
                                color: 'var(--color-primary)',
                                fontWeight: 500,
                              }}
                            >
                              Dipakai {step.success_count}×
                            </span>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <button
                              onClick={() => setExpandedScriptId(isExpanded ? null : step.id)}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '4px 8px',
                                border: '1px solid var(--color-border)',
                                borderRadius: 'var(--radius-xs)',
                                backgroundColor: 'var(--color-surface)',
                                color: 'var(--color-text-secondary)',
                                fontSize: '12px',
                                cursor: 'pointer',
                              }}
                            >
                              <LuCode size={12} />
                              <span>{isExpanded ? 'Sembunyikan Script' : 'Lihat Script'}</span>
                            </button>

                            <button
                              onClick={() => {
                                if (confirm(`Hapus step "${step.step_name || step.step_type}" dari AI Step Library?`)) {
                                  deleteLibraryStep(step.id)
                                }
                              }}
                              aria-label={`Hapus step ${step.step_name || step.step_type}`}
                              style={{
                                padding: '4px 8px',
                                border: 'none',
                                borderRadius: 'var(--radius-xs)',
                                backgroundColor: 'rgba(239, 68, 68, 0.1)',
                                color: '#ef4444',
                                fontSize: '12px',
                                cursor: 'pointer',
                              }}
                            >
                              <LuTrash2 size={12} />
                            </button>
                          </div>
                        </div>

                        {step.validation_reasoning && (
                          <p style={{ margin: 0, fontSize: '12px', color: 'var(--color-text-secondary)', fontStyle: 'italic' }}>
                            Alasan AI: &quot;{step.validation_reasoning}&quot;
                          </p>
                        )}

                        {isExpanded && (
                          <pre
                            style={{
                              margin: '4px 0 0',
                              padding: '12px',
                              borderRadius: 'var(--radius-sm)',
                              backgroundColor: '#1e1e1e',
                              color: '#d4d4d4',
                              fontSize: '12px',
                              fontFamily: 'monospace',
                              overflowX: 'auto',
                              maxHeight: '200px',
                            }}
                          >
                            <code>{step.python_script}</code>
                          </pre>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          {activeTab === 'experiments' && (
            <div>
              {isLoadingExp ? (
                <div style={{ textAlign: 'center', padding: '32px', color: 'var(--color-text-secondary)', fontSize: '14px' }}>
                  Memuat riwayat eksperimen...
                </div>
              ) : experiments.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '40px 16px', color: 'var(--color-text-secondary)' }}>
                  <p style={{ margin: 0, fontSize: '14px', fontWeight: 500 }}>Belum Ada Riwayat Eksperimen</p>
                  <p style={{ margin: '4px 0 0', fontSize: '12px' }}>
                    Selesaikan minimal satu sesi pipeline hingga model training untuk mencatat eksperimen episodik.
                  </p>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {experiments.map((exp) => (
                    <div
                      key={exp.id}
                      style={{
                        border: '1px solid var(--color-border)',
                        borderRadius: 'var(--radius-sm)',
                        padding: '8px 12px',
                        backgroundColor: 'var(--color-surface-raised)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <div>
                        <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                          {exp.dataset_name}
                        </div>
                        <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                          {exp.problem_type} • {exp.algorithm || 'Model Standar'}
                        </div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        {exp.final_accuracy != null ? (
                          <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-primary)' }}>
                            {(exp.final_accuracy * 100).toFixed(1)}% {exp.final_score_metric || 'accuracy'}
                          </div>
                        ) : (
                          <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)' }}>-</div>
                        )}
                        <div style={{ fontSize: '10px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                          {new Date(exp.created_at).toLocaleDateString()}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
