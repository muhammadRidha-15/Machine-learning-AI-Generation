import { useState, useId } from 'react'
import { LuX, LuSparkles } from 'react-icons/lu'
import { usePipelineStore } from '../../../../stores/pipeline'
import { useFocusTrap } from '../../../../shared/hooks/useFocusTrap'

interface CustomStepModalProps {
  onClose: () => void
  targetPosition?: number
}

export function CustomStepModal({ onClose, targetPosition }: CustomStepModalProps) {
  const [name, setName] = useState('')
  const [mode, setMode] = useState<'custom' | 'ai_generate'>('custom')
  const [prompt, setPrompt] = useState('')
  const addCustomStep = usePipelineStore((s) => s.addCustomStep)
  const isLoading = usePipelineStore((s) => s.isLoading)
  const titleId = useId()

  const dialogRef = useFocusTrap<HTMLDivElement>({
    isOpen: true,
    onClose,
    closeOnEscape: !isLoading,
  })

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim() || isLoading) return
    if (mode === 'ai_generate' && !prompt.trim()) return

    await addCustomStep(name.trim(), mode, prompt.trim(), targetPosition)
    onClose()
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
        onClick={isLoading ? undefined : onClose}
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
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        style={{
          position: 'relative',
          zIndex: 1,
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: 'var(--radius-lg)',
          padding: '24px',
          width: '100%',
          maxWidth: '440px',
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1)',
          outline: 'none',
        }}
      >
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '20px',
        }}>
          <h3 id={titleId} style={{
            fontSize: '16px',
            fontWeight: 600,
            color: 'var(--color-text-primary)',
            margin: 0,
          }}>
            Tambah Step Kustom
          </h3>
          <button
            onClick={onClose}
            aria-label="Tutup dialog tambah step"
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--color-text-tertiary)',
              padding: '4px',
              borderRadius: 'var(--radius-sm)',
              display: 'flex',
            }}
          >
            <LuX size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div>
            <label style={{
              display: 'block',
              fontSize: '14px',
              fontWeight: 500,
              color: 'var(--color-text-secondary)',
              marginBottom: '6px',
            }}>
              Nama Step
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Custom Feature Extraction"
              autoFocus
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-border)',
                backgroundColor: 'var(--color-background)',
                color: 'var(--color-text-primary)',
                fontSize: '14px',
                outline: 'none',
                boxSizing: 'border-box',
              }}
            />
          </div>

          <div>
            <label style={{
              display: 'block',
              fontSize: '14px',
              fontWeight: 500,
              color: 'var(--color-text-secondary)',
              marginBottom: '6px',
            }}>
              Tipe Pembuatan Step
            </label>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as 'custom' | 'ai_generate')}
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-border)',
                backgroundColor: 'var(--color-background)',
                color: 'var(--color-text-primary)',
                fontSize: '14px',
                outline: 'none',
                boxSizing: 'border-box',
              }}
            >
              <option value="custom">Custom (Kode Manual)</option>
              <option value="ai_generate">AI Generate Kode</option>
            </select>
          </div>

          {mode === 'ai_generate' && (
            <div>
              <label style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                fontSize: '14px',
                fontWeight: 500,
                color: 'var(--color-primary)',
                marginBottom: '6px',
              }}>
                <LuSparkles size={14} /> Instruksi untuk AI
              </label>
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Deskripsikan apa yang ingin dilakukan oleh kode ini (misal: 'Hapus baris yang mengandung nilai ekstrem pada kolom age')..."
                rows={3}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--color-border)',
                  backgroundColor: 'var(--color-background)',
                  color: 'var(--color-text-primary)',
                  fontSize: '14px',
                  outline: 'none',
                  boxSizing: 'border-box',
                  resize: 'vertical',
                  fontFamily: 'inherit',
                }}
              />
            </div>
          )}

          <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
            <button
              type="button"
              onClick={onClose}
              style={{
                flex: 1,
                padding: '10px',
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
              type="submit"
              disabled={!name.trim() || (mode === 'ai_generate' && !prompt.trim()) || isLoading}
              style={{
                flex: 1,
                padding: '10px',
                borderRadius: 'var(--radius-md)',
                border: 'none',
                backgroundColor: name.trim() && (mode !== 'ai_generate' || prompt.trim()) && !isLoading ? 'var(--color-primary)' : 'var(--color-border)',
                color: '#ffffff',
                fontSize: '14px',
                fontWeight: 500,
                cursor: name.trim() && (mode !== 'ai_generate' || prompt.trim()) && !isLoading ? 'pointer' : 'not-allowed',
              }}
            >
              {isLoading ? 'Memproses...' : mode === 'ai_generate' ? 'Generate & Tambahkan' : 'Tambahkan'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
