// filepath: src/shared/components/FilesView.tsx
import { LuFileText, LuUpload, LuCircleCheck, LuRotateCcw, LuLayers } from 'react-icons/lu'
import { usePipelineStore } from '../../stores/pipeline'
import { CSVUploader } from '../../features/upload/components/CSVUploader'
import { LABEL_STYLE } from '../constants'

interface FilesViewProps {
  onNewFile: () => void
  onResetWorkspace: () => void
}

export function FilesView({ onNewFile, onResetWorkspace }: FilesViewProps) {
  const csvPath = usePipelineStore((s) => s.csvPath)
  const datasetProfile = usePipelineStore((s) => s.datasetProfile)
  const targetColumn = usePipelineStore((s) => s.targetColumn)
  const plannedSteps = usePipelineStore((s) => s.plannedSteps)

  const filename = csvPath ? csvPath.split(/[/\\]/).pop() || 'dataset.csv' : 'dataset.csv'

  if (!datasetProfile) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <section>
          <h2 style={LABEL_STYLE}>Upload Dataset CSV</h2>
          <CSVUploader />
        </section>
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <section>
        <h2 style={LABEL_STYLE}>Dataset Aktif</h2>
        <div
          style={{
            backgroundColor: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
            borderRadius: '10px',
            padding: '14px',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '8px',
                backgroundColor: 'var(--color-primary-subtle)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <LuFileText style={{ fontSize: '18px', color: 'var(--color-primary)' }} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div
                style={{
                  fontSize: '13px',
                  fontWeight: 600,
                  color: 'var(--color-text-primary)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
                title={filename}
              >
                {filename}
              </div>
              <div style={{ fontSize: '11px', color: 'var(--color-text-tertiary)', marginTop: '2px' }}>
                {datasetProfile.shape[0].toLocaleString()} baris × {datasetProfile.shape[1]} kolom
              </div>
            </div>
          </div>

          {targetColumn && (
            <div
              style={{
                fontSize: '11px',
                color: 'var(--color-text-secondary)',
                backgroundColor: 'var(--color-surface-raised)',
                padding: '6px 10px',
                borderRadius: '6px',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <LuCircleCheck style={{ color: 'var(--color-success)', fontSize: '13px' }} />
              <span>
                Target: <strong>{targetColumn}</strong>
              </span>
            </div>
          )}

          <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
            <button
              onClick={onNewFile}
              style={{
                flex: 1,
                padding: '7px 10px',
                borderRadius: '6px',
                border: '1px solid var(--color-border)',
                backgroundColor: 'var(--color-surface-raised)',
                color: 'var(--color-text-primary)',
                fontSize: '11px',
                fontWeight: 500,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
              }}
            >
              <LuUpload style={{ fontSize: '12px' }} />
              Ganti File
            </button>
            <button
              onClick={onResetWorkspace}
              style={{
                padding: '7px 10px',
                borderRadius: '6px',
                border: '1px solid var(--color-border)',
                backgroundColor: 'transparent',
                color: 'var(--color-error)',
                fontSize: '11px',
                fontWeight: 500,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
              }}
            >
              <LuRotateCcw style={{ fontSize: '12px' }} />
              Reset
            </button>
          </div>
        </div>
      </section>

      {plannedSteps.length > 0 && (
        <section>
          <h2 style={LABEL_STYLE}>Ringkasan Pipeline</h2>
          <div
            style={{
              backgroundColor: 'var(--color-surface)',
              border: '1px solid var(--color-border)',
              borderRadius: '10px',
              padding: '12px 14px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <LuLayers style={{ fontSize: '16px', color: 'var(--color-primary)' }} />
              <span style={{ fontSize: '12px', fontWeight: 500, color: 'var(--color-text-secondary)' }}>
                Total Langkah
              </span>
            </div>
            <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--color-primary)' }}>
              {plannedSteps.length} Step
            </span>
          </div>
        </section>
      )}
    </div>
  )
}
