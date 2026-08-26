import { useState, useEffect } from 'react'
import { LuFileSpreadsheet, LuGitMerge, LuFilePlus, LuX, LuCheck } from 'react-icons/lu'
import { usePipelineStore } from '../../../stores/pipeline'

export function MultiFileModal() {
  const multiFileModalState = usePipelineStore((s) => s.multiFileModalState)
  const setMultiFileModalState = usePipelineStore((s) => s.setMultiFileModalState)
  const confirmMultiFileIngestion = usePipelineStore((s) => s.confirmMultiFileIngestion)
  const isLoading = usePipelineStore((s) => s.isLoading)

  const [varName, setVarName] = useState('df2')
  const [mode, setMode] = useState<'merge' | 'separate'>('merge')

  useEffect(() => {
    if (multiFileModalState?.suggestedVarName) {
      setVarName(multiFileModalState.suggestedVarName)
    }
  }, [multiFileModalState])

  if (!multiFileModalState) return null

  const { filePath, fileName } = multiFileModalState

  const handleConfirm = async () => {
    const cleanVarName = varName.trim().replace(/[^a-zA-Z0-9_]/g, '') || 'df2'
    await confirmMultiFileIngestion({
      filePath,
      varName: cleanVarName,
      mode,
    })
    setMultiFileModalState(null)
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.6)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000,
        padding: '16px',
      }}
    >
      <div
        style={{
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: '16px',
          width: '100%',
          maxWidth: '540px',
          overflow: 'hidden',
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.3)',
        }}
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
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '8px',
                backgroundColor: 'var(--color-primary-subtle)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--color-primary)',
              }}
            >
              <LuFileSpreadsheet size={18} />
            </div>
            <div>
              <h3 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--color-text-primary)', margin: 0 }}>
                Tambah Dataset Sekunder
              </h3>
              <p style={{ fontSize: '12px', color: 'var(--color-text-tertiary)', margin: '2px 0 0 0' }}>
                Konfirmasi pemuatan file CSV tambahan ke pipeline
              </p>
            </div>
          </div>
          <button
            onClick={() => setMultiFileModalState(null)}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--color-text-tertiary)',
              cursor: 'pointer',
              padding: '4px',
              borderRadius: '6px',
              display: 'flex',
            }}
          >
            <LuX size={18} />
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* File info card */}
          <div
            style={{
              padding: '12px 14px',
              borderRadius: '8px',
              backgroundColor: 'var(--color-surface-raised)',
              border: '1px solid var(--color-border)',
            }}
          >
            <div style={{ fontSize: '11px', color: 'var(--color-text-tertiary)', fontWeight: 500 }}>FILE TERPILIH</div>
            <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)', marginTop: '2px' }}>
              {fileName}
            </div>
            <div
              style={{
                fontSize: '11px',
                color: 'var(--color-text-secondary)',
                marginTop: '4px',
                fontFamily: 'monospace',
                wordBreak: 'break-all',
              }}
            >
              {filePath}
            </div>
          </div>

          {/* Variable Name Input */}
          <div>
            <label
              style={{
                display: 'block',
                fontSize: '12px',
                fontWeight: 600,
                color: 'var(--color-text-secondary)',
                marginBottom: '6px',
              }}
            >
              Nama Variabel Python
            </label>
            <input
              type="text"
              value={varName}
              onChange={(e) => setVarName(e.target.value)}
              placeholder="e.g. df2"
              style={{
                width: '100%',
                padding: '8px 12px',
                borderRadius: '8px',
                border: '1px solid var(--color-border)',
                backgroundColor: 'var(--color-surface)',
                color: 'var(--color-text-primary)',
                fontSize: '13px',
                fontFamily: 'monospace',
                outline: 'none',
              }}
            />
            <span style={{ fontSize: '11px', color: 'var(--color-text-tertiary)', marginTop: '4px', display: 'block' }}>
              Dataframe sekunder akan dimuat sebagai <code style={{ color: 'var(--color-primary)' }}>{varName || 'df2'}</code> dalam Python memory.
            </span>
          </div>

          {/* Mode Selection */}
          <div>
            <label
              style={{
                display: 'block',
                fontSize: '12px',
                fontWeight: 600,
                color: 'var(--color-text-secondary)',
                marginBottom: '8px',
              }}
            >
              Mode Integrasi Pipeline
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              {/* Option 1: Merge */}
              <div
                onClick={() => setMode('merge')}
                style={{
                  padding: '12px',
                  borderRadius: '10px',
                  border: `2px solid ${mode === 'merge' ? 'var(--color-primary)' : 'var(--color-border)'}`,
                  backgroundColor: mode === 'merge' ? 'var(--color-primary-subtle)' : 'var(--color-surface)',
                  cursor: 'pointer',
                  transition: 'all 150ms ease-out',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                  <LuGitMerge size={16} color={mode === 'merge' ? 'var(--color-primary)' : 'var(--color-text-secondary)'} />
                  <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                    Merge Dataset
                  </span>
                </div>
                <p style={{ fontSize: '11px', color: 'var(--color-text-tertiary)', margin: 0, lineHeight: 1.4 }}>
                  Auto-inject step <code style={{ color: 'var(--color-primary)' }}>merge_data</code> untuk menggabungkan <code style={{ color: 'var(--color-primary)' }}>df</code> dan <code style={{ color: 'var(--color-primary)' }}>{varName || 'df2'}</code>.
                </p>
              </div>

              {/* Option 2: Separate */}
              <div
                onClick={() => setMode('separate')}
                style={{
                  padding: '12px',
                  borderRadius: '10px',
                  border: `2px solid ${mode === 'separate' ? 'var(--color-primary)' : 'var(--color-border)'}`,
                  backgroundColor: mode === 'separate' ? 'var(--color-primary-subtle)' : 'var(--color-surface)',
                  cursor: 'pointer',
                  transition: 'all 150ms ease-out',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                  <LuFilePlus size={16} color={mode === 'separate' ? 'var(--color-primary)' : 'var(--color-text-secondary)'} />
                  <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                    Muat Terpisah
                  </span>
                </div>
                <p style={{ fontSize: '11px', color: 'var(--color-text-tertiary)', margin: 0, lineHeight: 1.4 }}>
                  Hanya muat <code style={{ color: 'var(--color-primary)' }}>{varName || 'df2'}</code> ke Python kernel tanpa merge otomatis.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '14px 20px',
            borderTop: '1px solid var(--color-border)',
            display: 'flex',
            justifyContent: 'flex-end',
            gap: '10px',
            backgroundColor: 'var(--color-surface-raised)',
          }}
        >
          <button
            onClick={() => setMultiFileModalState(null)}
            disabled={isLoading}
            style={{
              padding: '8px 14px',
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
            onClick={handleConfirm}
            disabled={isLoading}
            style={{
              padding: '8px 16px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: 'var(--color-primary)',
              color: '#ffffff',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <LuCheck size={16} />
            <span>Konfirmasi Ingest</span>
          </button>
        </div>
      </div>
    </div>
  )
}
