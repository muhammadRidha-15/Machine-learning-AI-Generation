// filepath: src/features/workspace/components/DataPreviewView.tsx
import { LuTable, LuFileUp } from 'react-icons/lu'
import { usePipelineStore } from '../../../stores/pipeline'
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
            borderRadius: 'var(--radius-lg)',
            backgroundColor: 'var(--color-surface-raised)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: '12px',
          }}
        >
          <LuTable style={{ fontSize: '20px', color: 'var(--color-text-secondary)' }} />
        </div>
        <p style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-secondary)', margin: '0 0 4px 0' }}>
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
            gap: '8px',
            padding: '8px 16px',
            borderRadius: 'var(--radius-sm)',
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

  return <DatasetProfile />
}
