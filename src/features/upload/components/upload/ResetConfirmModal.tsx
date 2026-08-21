import { LuTriangleAlert } from 'react-icons/lu'

interface ResetConfirmModalProps {
  open: boolean
  onCancel: () => void
  onConfirm: () => void
}

export function ResetConfirmModal({
  open,
  onCancel,
  onConfirm,
}: ResetConfirmModalProps) {
  if (!open) return null

  return (
    <div style={{
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: 'rgba(0, 0, 0, 0.65)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 1100,
      backdropFilter: 'blur(4px)',
    }}>
      <div style={{
        backgroundColor: 'var(--color-surface)',
        padding: '24px',
        borderRadius: '12px',
        maxWidth: '440px',
        width: '90%',
        border: '1px solid var(--color-border)',
        boxShadow: '0 12px 36px rgba(0, 0, 0, 0.4)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
          <div style={{
            width: '36px',
            height: '36px',
            borderRadius: '8px',
            backgroundColor: 'rgba(239, 68, 68, 0.15)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}>
            <LuTriangleAlert size={20} color="var(--color-error)" />
          </div>
          <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
            Mulai Ulang dari Awal?
          </h3>
        </div>

        <p style={{
          margin: '0 0 20px 0',
          fontSize: '13px',
          color: 'var(--color-text-secondary)',
          lineHeight: 1.6,
        }}>
          Memuat dataset baru akan <strong>mereset semua progres</strong>, menghapus langkah-langkah pipeline sebelumnya, kode yang dihasilkan, serta riwayat chat.
        </p>

        <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
          <button
            onClick={onCancel}
            style={{
              padding: '8px 16px',
              borderRadius: '6px',
              border: '1px solid var(--color-border)',
              backgroundColor: 'transparent',
              color: 'var(--color-text-secondary)',
              cursor: 'pointer',
              fontSize: '13px',
              fontFamily: 'inherit',
              transition: 'all 150ms ease-out',
            }}
            onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--color-surface-raised)'}
            onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
          >
            Batal
          </button>
          <button
            onClick={onConfirm}
            style={{
              padding: '8px 18px',
              borderRadius: '6px',
              border: 'none',
              backgroundColor: 'var(--color-error)',
              color: 'white',
              cursor: 'pointer',
              fontSize: '13px',
              fontWeight: 500,
              fontFamily: 'inherit',
              transition: 'opacity 150ms ease-out',
            }}
            onMouseEnter={(e) => e.currentTarget.style.opacity = '0.9'}
            onMouseLeave={(e) => e.currentTarget.style.opacity = '1'}
          >
            Reset & Muat File Baru
          </button>
        </div>
      </div>
    </div>
  )
}