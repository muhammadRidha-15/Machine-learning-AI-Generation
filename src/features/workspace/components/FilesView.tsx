// filepath: src/features/workspace/components/FilesView.tsx
import { LuFileText, LuEye } from 'react-icons/lu'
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

  const filename = csvPath ? csvPath.split(/[/\\]/).pop() || 'dataset.csv' : 'dataset.csv'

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
              onClick={onSelectPreviewTab}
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

    </div>
  )
}
