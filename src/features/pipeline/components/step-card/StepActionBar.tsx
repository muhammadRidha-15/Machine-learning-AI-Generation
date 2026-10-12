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
      gap: '8px',
    }}>
      {/* Download Model Special Button */}
      {isDownloadModel && !fullEditMode && (
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <button
            onClick={onDownloadDataset}
            title="Download file model terlatih (.joblib)"
            className="hover:opacity-90 transition-opacity duration-150"
            style={{
              fontSize: '14px',
              padding: '8px 16px',
              borderRadius: 'var(--radius-md)',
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
            className="hover:bg-surface transition-colors duration-150"
            style={{
              fontSize: '12px',
              padding: '6px 12px',
              borderRadius: 'var(--radius-sm)',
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
            className="hover:bg-surface transition-colors duration-150"
            style={{
              fontSize: '12px',
              padding: '6px 12px',
              borderRadius: 'var(--radius-sm)',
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
            className={`transition-colors duration-150 ${
              canRunStep && !running && !isLoading ? 'hover:bg-surface-raised cursor-pointer' : 'cursor-not-allowed'
            }`}
            style={{
              padding: '8px 16px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-primary)',
              backgroundColor: 'transparent',
              color: 'var(--color-primary)',
              fontSize: '14px',
              fontWeight: 500,
              fontFamily: 'inherit',
              opacity: (!canRunStep || running || isLoading) ? 0.45 : 1,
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
