// filepath: src/features/workspace/components/FilesView.tsx
import { open } from '@tauri-apps/plugin-dialog'
import { LuFileText, LuFileSpreadsheet, LuPlus, LuTrash2, LuEye } from 'react-icons/lu'
import { usePipelineStore } from '../../../stores/pipeline'
import { CSVUploader } from '../../upload/components/CSVUploader'
import { LABEL_STYLE } from '../../../shared/constants'

interface FilesViewProps {
  onSelectPreviewTab?: () => void
  onUploadComplete?: () => void | Promise<void>
  onOpenProject?: (path: string) => void | Promise<void>
}

export function FilesView({ onSelectPreviewTab, onUploadComplete, onOpenProject }: FilesViewProps) {
  const csvPath = usePipelineStore((s) => s.csvPath)
  const datasetProfile = usePipelineStore((s) => s.datasetProfile)
  const secondaryFiles = usePipelineStore((s) => s.secondaryFiles)
  const addSecondaryFile = usePipelineStore((s) => s.addSecondaryFile)
  const removeSecondaryFile = usePipelineStore((s) => s.removeSecondaryFile)
  const setSelectedPreviewVar = usePipelineStore((s) => s.setSelectedPreviewVar)

  const filename = csvPath ? csvPath.split(/[/\\]/).pop() || 'dataset.csv' : 'dataset.csv'

  const handlePickSecondaryFile = async () => {
    try {
      const selected = await open({
        multiple: true,
        filters: [{ name: 'CSV', extensions: ['csv'] }],
      })
      if (selected) {
        const paths = Array.isArray(selected) ? selected : [selected]
        paths.forEach((path) => addSecondaryFile(path))
      }
    } catch (err) {
      console.error('Pick secondary file error:', err)
    }
  }

  const handleOpenPreview = (varName: string) => {
    setSelectedPreviewVar(varName)
    onSelectPreviewTab?.()
  }

  if (!datasetProfile) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <section>
          <h2 style={LABEL_STYLE}>Upload Dataset CSV</h2>
          <CSVUploader onUploadComplete={onUploadComplete} onOpenProject={onOpenProject} />
        </section>
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Dataset Utama */}
      <section>
        <h2 style={LABEL_STYLE}>Dataset Utama</h2>
        <div
          style={{
            backgroundColor: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-md)',
            padding: '12px 16px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <div
            style={{
              width: '32px',
              height: '32px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--color-primary-subtle)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <LuFileText style={{ fontSize: '16px', color: 'var(--color-primary)' }} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div
              style={{
                fontSize: '14px',
                fontWeight: 600,
                color: 'var(--color-text-primary)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={csvPath || ''}
            >
              {filename}
            </div>
            <div style={{ fontSize: '12px', color: 'var(--color-text-tertiary)', marginTop: '2px' }}>
              {datasetProfile.shape[0].toLocaleString()} baris × {datasetProfile.shape[1]} kolom (df)
            </div>
          </div>
          {onSelectPreviewTab && (
            <button
              onClick={() => handleOpenPreview('df')}
              title="Lihat Pratinjau Data"
              style={{
                background: 'none',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--color-text-secondary)',
                fontSize: '12px',
                padding: '4px 8px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              <LuEye size={13} />
              Pratinjau
            </button>
          )}
        </div>
      </section>

      {/* Storage Sementara (File Sekunder) */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={LABEL_STYLE}>Storage Sementara</h2>
          <button
            onClick={handlePickSecondaryFile}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--color-primary)',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              padding: '2px 8px',
              borderRadius: 'var(--radius-xs)',
            }}
          >
            <LuPlus size={13} />
            Tambah File
          </button>
        </div>

        {secondaryFiles.length === 0 ? (
          <div
            style={{
              padding: '16px',
              borderRadius: 'var(--radius-md)',
              border: '1px dashed var(--color-border)',
              backgroundColor: 'var(--color-surface)',
              textAlign: 'center',
            }}
          >
            <p style={{ fontSize: '12px', color: 'var(--color-text-tertiary)', margin: 0 }}>
              Belum ada file sekunder. Klik "+ Tambah File" untuk menampung file CSV tambahan.
            </p>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {secondaryFiles.map((file) => {
              const secProf = datasetProfile?.secondary_profiles?.[file.varName]
              const infoStr = secProf
                ? `${file.varName || 'df2'} • ${secProf.shape[0].toLocaleString()} baris × ${secProf.shape[1]} kolom`
                : (file.varName || 'df2')
              return (
                <div
                  key={file.filePath}
                  style={{
                    backgroundColor: 'var(--color-surface)',
                    border: '1px solid var(--color-border)',
                    borderRadius: 'var(--radius-md)',
                    padding: '8px 12px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    transition: 'all 120ms ease-out',
                  }}
                >
                  <LuFileSpreadsheet style={{ color: 'var(--color-primary)', fontSize: '16px', flexShrink: 0 }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: '12px',
                        fontWeight: 500,
                        color: 'var(--color-text-primary)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                      title={file.fileName}
                    >
                      {file.fileName}
                    </div>
                    <div style={{ fontSize: '10px', color: 'var(--color-text-tertiary)', marginTop: '1px', fontFamily: 'monospace' }}>
                      {infoStr}
                    </div>
                  </div>
                  {onSelectPreviewTab && (
                    <button
                      onClick={() => handleOpenPreview(file.varName)}
                      title={`Lihat Pratinjau ${file.varName}`}
                      style={{
                        background: 'none',
                        border: '1px solid var(--color-border)',
                        borderRadius: 'var(--radius-sm)',
                        color: 'var(--color-text-secondary)',
                        fontSize: '12px',
                        padding: '4px 8px',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px',
                      }}
                    >
                      <LuEye size={12} />
                      Pratinjau
                    </button>
                  )}
                  <button
                    onClick={() => removeSecondaryFile(file.filePath)}
                    title="Hapus dari storage sementara"
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'var(--color-text-tertiary)',
                      cursor: 'pointer',
                      padding: '4px',
                      borderRadius: 'var(--radius-xs)',
                      display: 'flex',
                    }}
                  >
                    <LuTrash2 size={13} />
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
