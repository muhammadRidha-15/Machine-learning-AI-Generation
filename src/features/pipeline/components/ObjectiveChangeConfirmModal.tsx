// filepath: src/features/pipeline/components/ObjectiveChangeConfirmModal.tsx
import React, { useId } from 'react'
import { LuTriangleAlert, LuRefreshCw, LuX } from 'react-icons/lu'
import { IoBulbSharp } from 'react-icons/io5'
import { useFocusTrap } from '../../../shared/hooks/useFocusTrap'

interface ObjectiveChangeConfirmModalProps {
  isOpen: boolean
  onClose: () => void
  onConfirmReset: () => void
  newObjective: string
}

export const ObjectiveChangeConfirmModal: React.FC<ObjectiveChangeConfirmModalProps> = ({
  isOpen,
  onClose,
  onConfirmReset,
  newObjective,
}) => {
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
        onClick={(e) => e.stopPropagation()}
        style={{
          position: 'relative',
          zIndex: 1,
          width: '100%',
          maxWidth: '460px',
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: 'var(--radius-lg)',
          overflow: 'hidden',
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.2), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
          outline: 'none',
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '20px 24px 16px',
            borderBottom: '1px solid var(--color-border)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: '40px',
                height: '40px',
                borderRadius: 'var(--radius-md)',
                backgroundColor: 'rgba(234, 179, 8, 0.14)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <LuTriangleAlert size={20} color="#eab308" />
            </div>
            <div>
              <h3 id={titleId} style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                Ubah Tujuan Analisis
              </h3>
              <span id={descId} style={{ fontSize: '12px', color: 'var(--color-text-secondary)' }}>
                Pipeline langkah-langkah sudah dibuat
              </span>
            </div>
          </div>

          <button
            onClick={onClose}
            aria-label="Tutup dialog konfirmasi"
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

        {/* Content */}
        <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <p style={{ margin: 0, fontSize: '14px', color: 'var(--color-text-secondary)', lineHeight: 1.5 }}>
            Pipeline saat ini sudah memiliki daftar tahapan pemrosesan. Mengubah tujuan analisis akan mereset tahapan pipeline dan rekomendasi model agar selaras dengan target baru.
          </p>

          <div
            style={{
              padding: '12px 16px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--color-surface-raised, rgba(0, 0, 0, 0.03))',
              border: '1px solid var(--color-border)',
            }}
          >
            <span style={{ fontSize: '12px', color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Tujuan Baru
            </span>
            <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-primary)', marginTop: '4px', wordBreak: 'break-word' }}>
              "{newObjective}"
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '6px' }}>
            <IoBulbSharp style={{ fontSize: '14px', color: '#eab308', flexShrink: 0, marginTop: '2px' }} />
            <p style={{ margin: 0, fontSize: '12px', color: 'var(--color-text-secondary)', fontStyle: 'italic', lineHeight: 1.4 }}>
              Jika hanya ingin mengubah langkah tertentu tanpa mereset alur, Anda dapat memanipulasi step langsung lewat tombol di setiap Step Card.
            </p>
          </div>
        </div>

        {/* Actions */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: '8px',
            padding: '16px 24px',
            borderTop: '1px solid var(--color-border)',
            backgroundColor: 'var(--color-ground)',
          }}
        >
          <button
            onClick={onClose}
            style={{
              padding: '8px 16px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-border)',
              backgroundColor: 'transparent',
              color: 'var(--color-text-secondary)',
              fontSize: '14px',
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            Batal
          </button>
          <button
            onClick={onConfirmReset}
            style={{
              padding: '8px 20px',
              borderRadius: 'var(--radius-md)',
              border: 'none',
              backgroundColor: 'var(--color-primary)',
              color: '#ffffff',
              fontSize: '14px',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              boxShadow: '0 2px 4px rgba(0, 0, 0, 0.1)',
            }}
          >
            <LuRefreshCw size={15} /> Reset & Terapkan Tujuan Baru
          </button>
        </div>
      </div>
    </div>
  )
}
