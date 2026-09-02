import { LuDownload, LuPlay, LuChevronRight, LuLoaderCircle } from 'react-icons/lu'
import type { StepResult } from '../../../../types'

interface StepActionBarProps {
  stepType?: string
  script: string | null
  result: StepResult | null
  canRunStep?: boolean
  running: boolean
  isLoading: boolean
  fullEditMode?: boolean
  onDownloadDataset: () => void
  onRequestCascade: () => void
  onRunStep: () => void
}

export function StepActionBar({
  stepType,
  script,
  result,
  canRunStep = true,
  running,
  isLoading,
  fullEditMode = false,
  onDownloadDataset,
  onRequestCascade,
  onRunStep,
}: StepActionBarProps) {
  const isLoadData = stepType === 'load_data'
  const isDownloadModel = stepType === 'download_model'

  return (
    <div style={{
      padding: '12px 20px',
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'center',
      borderTop: '1px solid var(--color-border)',
      backgroundColor: 'var(--color-surface)',
      flexWrap: 'wrap',
      gap: '10px',
    }}>
      {/* Download Model Special Button */}
      {isDownloadModel && !fullEditMode && (
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <button
            onClick={onDownloadDataset}
            title="Download file model terlatih (.joblib)"
            onMouseEnter={(e) => e.currentTarget.style.opacity = '0.9'}
            onMouseLeave={(e) => e.currentTarget.style.opacity = '1'}
            style={{
              fontSize: '13px',
              padding: '8px 16px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: 'var(--color-primary)',
              color: 'white',
              cursor: 'pointer',
              fontFamily: 'inherit',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              fontWeight: 500,
              whiteSpace: 'nowrap',
              transition: 'all 150ms ease-out',
            }}
          >
            <LuDownload size={15} />
            <span>Unduh Model Terlatih (.joblib)</span>
          </button>
        </div>
      )}

      {/* Download & Cascade buttons */}
      {!fullEditMode && !isDownloadModel && <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
        {result?.success && (
          <button
            onClick={onDownloadDataset}
            title="Download dataset hasil step ini (.csv)"
            onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--color-surface)'}
            onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'var(--color-ground)'}
            style={{
              fontSize: '12px',
              padding: '6px 12px',
              borderRadius: '6px',
              border: '1px solid var(--color-border)',
              backgroundColor: 'var(--color-ground)',
              color: 'var(--color-text-secondary)',
              cursor: 'pointer',
              fontFamily: 'inherit',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              whiteSpace: 'nowrap',
              flexShrink: 0,
              transition: 'all 150ms ease-out',
            }}
          >
            <LuDownload size={14} />
            <span>Download Dataset (.csv)</span>
          </button>
        )}

        {/* Cascade Re-run Button */}
        {script && result?.success && (
          <button
            onClick={onRequestCascade}
            title="Re-run step ini dan semua step berikutnya yang pernah dijalankan"
            onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--color-surface)'}
            onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'var(--color-ground)'}
            style={{
              fontSize: '12px',
              padding: '6px 12px',
              borderRadius: '6px',
              border: '1px solid var(--color-border)',
              backgroundColor: 'var(--color-ground)',
              color: 'var(--color-primary)',
              cursor: 'pointer',
              fontFamily: 'inherit',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              whiteSpace: 'nowrap',
              flexShrink: 0,
              transition: 'all 150ms ease-out',
            }}
          >
            <LuPlay size={14} />
            <LuChevronRight size={14} />
            <span>Re-run & Cascade</span>
          </button>
        )}
      </div>}

      {/* Action buttons — Run */}
      {!fullEditMode && !isLoadData && !isDownloadModel && (
        <div style={{ display: 'flex', gap: '8px', marginLeft: 'auto', alignItems: 'center', flexShrink: 0 }}>
          {/* Tombol Run Kode (Hanya aktif jika step sebelumnya sudah sukses) */}
          <button
            onClick={onRunStep}
            disabled={!canRunStep || running || isLoading}
            title={
              !canRunStep
                ? 'Jalankan step sebelumnya terlebih dahulu'
                : 'Jalankan kode Python di kernel'
            }
            onMouseEnter={(e) => {
              if (canRunStep && !running && !isLoading) {
                e.currentTarget.style.backgroundColor = 'var(--color-surface-raised)'
              }
            }}
            onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
            style={{
              padding: '7px 14px',
              borderRadius: '8px',
              border: '1px solid var(--color-primary)',
              backgroundColor: 'transparent',
              color: 'var(--color-primary)',
              fontSize: '13px',
              fontWeight: 500,
              cursor: (!canRunStep || running || isLoading) ? 'not-allowed' : 'pointer',
              fontFamily: 'inherit',
              opacity: (!canRunStep || running || isLoading) ? 0.45 : 1,
              transition: 'all 150ms ease-out',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
          >
            {running ? (
              <>
                <LuLoaderCircle size={14} className="animate-spin" style={{ display: 'inline-block', animation: 'spin 1s linear infinite' }} />
                <span>Mengeksekusi...</span>
              </>
            ) : (
              <>
                <LuPlay size={14} />
                <span>{result?.success ? 'Jalankan Ulang' : 'Jalankan Kode'}</span>
              </>
            )}
          </button>
        </div>
      )}
    </div>
  )
}
