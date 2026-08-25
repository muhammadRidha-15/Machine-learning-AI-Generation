// filepath: src/shared/components/DataPreviewView.tsx
import { LuTable, LuFileUp } from 'react-icons/lu'
import { usePipelineStore } from '../../stores/pipeline'
import { DatasetProfile } from './DatasetProfile'

interface DataPreviewViewProps {
  onSelectFilesTab: () => void
}

export function DataPreviewView({ onSelectFilesTab }: DataPreviewViewProps) {
  const datasetProfile = usePipelineStore((s) => s.datasetProfile)

  if (!datasetProfile) {
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '40px 16px',
          textAlign: 'center',
          color: 'var(--color-text-tertiary)',
        }}
      >
        <div
          style={{
            width: '44px',
            height: '44px',
            borderRadius: '12px',
            backgroundColor: 'var(--color-surface-raised)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: '12px',
          }}
        >
          <LuTable style={{ fontSize: '22px', color: 'var(--color-text-secondary)' }} />
        </div>
        <p style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-secondary)', margin: '0 0 4px 0' }}>
          Belum Ada Data
        </p>
        <p style={{ fontSize: '12px', margin: '0 0 16px 0', lineHeight: 1.5 }}>
          Upload file CSV di tab Files untuk melihat pratinjau data, tipe kolom, dan nilai hilang.
        </p>
        <button
          onClick={onSelectFilesTab}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '7px 14px',
            borderRadius: '6px',
            border: 'none',
            backgroundColor: 'var(--color-primary)',
            color: '#ffffff',
            fontSize: '12px',
            fontWeight: 500,
            cursor: 'pointer',
          }}
        >
          <LuFileUp style={{ fontSize: '14px' }} />
          Buka Tab Files
        </button>
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <DatasetProfile />
    </div>
  )
}
