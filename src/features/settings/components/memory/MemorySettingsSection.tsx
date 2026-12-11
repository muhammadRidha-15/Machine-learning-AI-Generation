import { useEffect, useState, forwardRef, useImperativeHandle, useRef } from 'react'
import { usePipelineStore } from '../../../../stores/pipeline'
import { SettingsPanelHandle } from '../../settings.types'
import { StepCatalogSection } from './StepCatalogSection'
import { LuBrain } from 'react-icons/lu'
import {
  IoCodeSlashOutline,
  IoAlertCircleOutline,
  IoChatbubblesOutline,
  IoTrashOutline,
  IoSparklesOutline,
  IoCheckmarkCircleOutline,
} from 'react-icons/io5'

export interface MemorySettingsSectionProps {
  onDirtyChange?: (isDirty: boolean) => void
}

export const MemorySettingsSection = forwardRef<SettingsPanelHandle, MemorySettingsSectionProps>(
  function MemorySettingsSection({ onDirtyChange }: MemorySettingsSectionProps, ref) {
    const {
      memoryStats,
      pendingPatches,
      loadMemoryStats,
      fetchPendingPatches,
      clearMemory,
      setPatchModalOpen,
    } = usePipelineStore()

    const [confirmClearType, setConfirmClearType] = useState<string | null>(null)
    const [isDeleting, setIsDeleting] = useState(false)
    const [baselineOptIn, setBaselineOptIn] = useState(true)
    const [optIn, setOptIn] = useState(true)

    const isDirty = optIn !== baselineOptIn
    const prevDirtyRef = useRef(false)
    const onDirtyChangeRef = useRef(onDirtyChange)
    useEffect(() => {
      onDirtyChangeRef.current = onDirtyChange
    }, [onDirtyChange])

    useEffect(() => {
      if (prevDirtyRef.current !== isDirty) {
        prevDirtyRef.current = isDirty
        onDirtyChangeRef.current?.(isDirty)
      }
    }, [isDirty])

    useImperativeHandle(
      ref,
      () => ({
        validate: async () => ({ valid: true }),
        save: async () => {
          setBaselineOptIn(optIn)
          prevDirtyRef.current = false
          onDirtyChangeRef.current?.(false)
          return { success: true }
        },
      }),
      [optIn]
    )

    useEffect(() => {
      loadMemoryStats()
      fetchPendingPatches()
    }, [loadMemoryStats, fetchPendingPatches])

  async function handleClear(memoryType: string) {
    setIsDeleting(true)
    try {
      await clearMemory(memoryType)
      setConfirmClearType(null)
    } finally {
      setIsDeleting(false)
    }
  }

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
        borderRadius: 'var(--radius-lg)',
        border: '1px solid var(--color-border)',
        backgroundColor: 'var(--color-surface-raised)',
        padding: '16px',
      }}
    >
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderBottom: '1px solid var(--color-border)',
          paddingBottom: '14px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <div
            style={{
              width: '36px',
              height: '36px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--color-primary-subtle)',
              color: 'var(--color-primary)',
              flexShrink: 0,
            }}
          >
            <LuBrain size={20} />
          </div>
          <div>
            <h3
              style={{
                fontSize: '14px',
                fontWeight: 600,
                color: 'var(--color-text-primary)',
                margin: 0,
                letterSpacing: '-0.01em',
              }}
            >
              AI Long-Term Memory & Self-Learning
            </h3>
            <p
              style={{
                fontSize: '12px',
                color: 'var(--color-text-secondary)',
                margin: '2px 0 0 0',
              }}
            >
              Ingatan lokal jangka panjang, pola kustom user, dan pencegahan error berulang.
            </p>
          </div>
        </div>

        {/* Toggle Opt-In */}
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            cursor: 'pointer',
            userSelect: 'none',
            fontSize: '12px',
            color: 'var(--color-text-secondary)',
            fontWeight: 500,
          }}
        >
          <span>Memori Aktif</span>
          <input
            type="checkbox"
            checked={optIn}
            onChange={(e) => setOptIn(e.target.checked)}
            style={{
              width: '16px',
              height: '16px',
              accentColor: 'var(--color-primary)',
              cursor: 'pointer',
            }}
          />
        </label>
      </div>

      {/* Banner Pending Prompt Patches */}
      {pendingPatches.length > 0 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--color-warning)',
            backgroundColor: 'var(--color-warning-subtle)',
            padding: '12px 16px',
            fontSize: '12px',
            color: 'var(--color-warning)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <IoSparklesOutline size={16} color="var(--color-warning)" />
            <span>
              <strong>{pendingPatches.length} Usulan Optimasi Prompt</strong> menunggu review Human-in-the-Loop Anda.
            </span>
          </div>
          <button
            onClick={() => setPatchModalOpen(true)}
            style={{
              padding: '6px 12px',
              borderRadius: 'var(--radius-sm)',
              backgroundColor: 'var(--color-accent)',
              color: 'white',
              border: 'none',
              fontSize: '12px',
              fontWeight: 500,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            Review Patch AI
          </button>
        </div>
      )}

      {/* Statistik Memory Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(105px, 1fr))',
          gap: '8px',
        }}
      >
        {/* Prosedural */}
        <div
          style={{
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--color-border)',
            backgroundColor: 'var(--color-surface)',
            padding: '12px 8px',
            textAlign: 'center',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'center', color: 'var(--color-primary)', marginBottom: '4px' }}>
            <IoCodeSlashOutline size={18} />
          </div>
          <div style={{ fontSize: '18px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
            {memoryStats?.procedural_count ?? 0}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>Prosedural</div>
        </div>

        {/* Step User */}
        <div
          style={{
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--color-primary)',
            backgroundColor: 'var(--color-primary-subtle)',
            padding: '12px 8px',
            textAlign: 'center',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'center', color: 'var(--color-primary)', marginBottom: '4px' }}>
            <IoCheckmarkCircleOutline size={18} />
          </div>
          <div style={{ fontSize: '18px', fontWeight: 700, color: 'var(--color-primary-text)' }}>
            {memoryStats?.user_created_steps_count ?? 0}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--color-primary-text)', fontWeight: 500, marginTop: '2px' }}>
            Step User
          </div>
        </div>

        {/* Eksperimen */}
        <div
          style={{
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--color-border)',
            backgroundColor: 'var(--color-surface)',
            padding: '12px 8px',
            textAlign: 'center',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'center', color: 'var(--color-info)', marginBottom: '4px' }}>
            <LuBrain size={18} />
          </div>
          <div style={{ fontSize: '18px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
            {memoryStats?.episodic_count ?? 0}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>Eksperimen</div>
        </div>

        {/* Failure Warning */}
        <div
          style={{
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--color-border)',
            backgroundColor: 'var(--color-surface)',
            padding: '12px 8px',
            textAlign: 'center',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'center', color: 'var(--color-error)', marginBottom: '4px' }}>
            <IoAlertCircleOutline size={18} />
          </div>
          <div style={{ fontSize: '18px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
            {memoryStats?.failure_count ?? 0}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>Failure Warning</div>
        </div>

        {/* Chat Context */}
        <div
          style={{
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--color-border)',
            backgroundColor: 'var(--color-surface)',
            padding: '12px 8px',
            textAlign: 'center',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'center', color: 'var(--color-accent)', marginBottom: '4px' }}>
            <IoChatbubblesOutline size={18} />
          </div>
          <div style={{ fontSize: '18px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
            {memoryStats?.chat_context_count ?? 0}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>Chat Context</div>
        </div>
      </div>

      {/* Katalog Jenis Step (builtin + kustom + kandidat sesi) */}
      <StepCatalogSection />

      {/* Kontrol Hapus Memori */}
      <div
        style={{
          borderTop: '1px solid var(--color-border)',
          paddingTop: '14px',
        }}
      >
        <h4
          style={{
            fontSize: '12px',
            fontWeight: 600,
            color: 'var(--color-text-secondary)',
            margin: '0 0 8px 0',
          }}
        >
          Manajemen & Pembersihan Cache Memori Lokal
        </h4>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          <button
            onClick={() => setConfirmClearType('procedural')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--color-border)',
              backgroundColor: 'var(--color-surface)',
              padding: '6px 12px',
              fontSize: '12px',
              color: 'var(--color-text-primary)',
              cursor: 'pointer',
              fontFamily: 'inherit',
            }}
          >
            <IoTrashOutline size={14} color="var(--color-text-tertiary)" />
            <span>Hapus Prosedural</span>
          </button>

          <button
            onClick={() => setConfirmClearType('episodic')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--color-border)',
              backgroundColor: 'var(--color-surface)',
              padding: '6px 12px',
              fontSize: '12px',
              color: 'var(--color-text-primary)',
              cursor: 'pointer',
              fontFamily: 'inherit',
            }}
          >
            <IoTrashOutline size={14} color="var(--color-text-tertiary)" />
            <span>Hapus Eksperimen</span>
          </button>

          <button
            onClick={() => setConfirmClearType('failure')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--color-border)',
              backgroundColor: 'var(--color-surface)',
              padding: '6px 12px',
              fontSize: '12px',
              color: 'var(--color-text-primary)',
              cursor: 'pointer',
              fontFamily: 'inherit',
            }}
          >
            <IoTrashOutline size={14} color="var(--color-text-tertiary)" />
            <span>Hapus Failure Log</span>
          </button>

          <button
            onClick={() => setConfirmClearType('chat_context')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--color-border)',
              backgroundColor: 'var(--color-surface)',
              padding: '6px 12px',
              fontSize: '12px',
              color: 'var(--color-text-primary)',
              cursor: 'pointer',
              fontFamily: 'inherit',
            }}
          >
            <IoTrashOutline size={14} color="var(--color-text-tertiary)" />
            <span>Hapus Chat Memory</span>
          </button>

          <button
            onClick={() => setConfirmClearType('patches')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--color-border)',
              backgroundColor: 'var(--color-surface)',
              padding: '6px 12px',
              fontSize: '12px',
              color: 'var(--color-text-primary)',
              cursor: 'pointer',
              fontFamily: 'inherit',
            }}
          >
            <IoTrashOutline size={14} color="var(--color-text-tertiary)" />
            <span>Hapus Draf Patch</span>
          </button>

          <button
            onClick={() => setConfirmClearType('all')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--color-error)',
              backgroundColor: 'var(--color-error-subtle)',
              padding: '6px 12px',
              fontSize: '12px',
              color: 'var(--color-error)',
              cursor: 'pointer',
              fontFamily: 'inherit',
              fontWeight: 500,
            }}
          >
            <IoTrashOutline size={14} color="var(--color-error)" />
            <span>Hapus Semua Memori</span>
          </button>
        </div>
      </div>

      {/* Modal Konfirmasi Hapus */}
      {confirmClearType && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 110,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: 'rgba(0, 0, 0, 0.5)',
            backdropFilter: 'blur(2px)',
            padding: '16px',
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '420px',
              borderRadius: 'var(--radius-lg)',
              backgroundColor: 'var(--color-surface)',
              border: '1px solid var(--color-border)',
              padding: '20px',
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.25)',
            }}
          >
            <h4
              style={{
                fontSize: '16px',
                fontWeight: 600,
                color: 'var(--color-text-primary)',
                margin: 0,
              }}
            >
              Konfirmasi Pembersihan Memori
            </h4>
            <p
              style={{
                fontSize: '14px',
                color: 'var(--color-text-secondary)',
                margin: '8px 0 16px 0',
                lineHeight: 1.5,
              }}
            >
              Apakah Anda yakin ingin menghapus data memori tipe <strong>{confirmClearType}</strong>? Tindakan ini tidak dapat dibatalkan.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                onClick={() => setConfirmClearType(null)}
                style={{
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--color-border)',
                  backgroundColor: 'transparent',
                  padding: '8px 16px',
                  fontSize: '12px',
                  fontWeight: 500,
                  color: 'var(--color-text-secondary)',
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                }}
              >
                Batal
              </button>
              <button
                onClick={() => handleClear(confirmClearType)}
                disabled={isDeleting}
                style={{
                  borderRadius: 'var(--radius-sm)',
                  border: 'none',
                  backgroundColor: 'var(--color-error)',
                  color: 'white',
                  padding: '8px 16px',
                  fontSize: '12px',
                  fontWeight: 500,
                  cursor: isDeleting ? 'not-allowed' : 'pointer',
                  opacity: isDeleting ? 0.7 : 1,
                  fontFamily: 'inherit',
                }}
              >
                {isDeleting ? 'Menghapus...' : 'Ya, Hapus Sekarang'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
})
