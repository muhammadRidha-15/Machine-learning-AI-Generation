import { LuDownload, LuPlay, LuChevronRight, LuLoaderCircle, LuCheck } from 'react-icons/lu'
import type { StepResult } from '../../../../types'

interface StepActionBarProps {
  stepType?: string
  script: string | null
  result: StepResult | null
  decided: boolean
  running: boolean
  isLoading: boolean
  fullEditMode?: boolean
  onDownloadDataset: () => void
  onRequestCascade: () => void
  onRunStep: () => void
  onSkipStep?: () => void
  onApproveStep: () => void
}

export function StepActionBar({
  stepType,
  script,
  result,
  decided,
  running,
  isLoading,
  fullEditMode = false,
  onDownloadDataset,
  onRequestCascade,
  onRunStep,
  onApproveStep,
}: StepActionBarProps) {
  const isLoadData = stepType === 'load_data'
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
      {/* Download & Cascade buttons */}
      {!fullEditMode && <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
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

      {/* Action buttons — Run / Decision */}
      {!fullEditMode && (
        <div style={{ display: 'flex', gap: '8px', marginLeft: 'auto', alignItems: 'center', flexShrink: 0 }}>
          {/* Tombol Run Kode (Jupyter Cell Run) */}
          {!decided && (
            <button
              onClick={onRunStep}
              disabled={running || isLoading}
              title="Jalankan kode Python di kernel (Jupyter Notebook cell run)"
              onMouseEnter={(e) => { if (!running && !isLoading) e.currentTarget.style.backgroundColor = 'var(--color-surface-raised)' }}
              onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
              style={{
                padding: '7px 14px',
                borderRadius: '8px',
                border: '1px solid var(--color-primary)',
                backgroundColor: 'transparent',
                color: 'var(--color-primary)',
                fontSize: '13px',
                fontWeight: 500,
                cursor: (running || isLoading) ? 'not-allowed' : 'pointer',
                fontFamily: 'inherit',
                opacity: (running || isLoading) ? 0.7 : 1,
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
                  <span>Jalankan Kode</span>
                </>
              )}
            </button>
          )}

          {/* Tombol Setujui & Lanjutkan */}
          {!decided && (result || isLoadData) && (
            <button
              onClick={onApproveStep}
              disabled={isLoading || (Boolean(result) && !result?.success)}
              title="Setujui hasil step ini dan buka step berikutnya"
              onMouseEnter={(e) => { if (!isLoading && (!result || result.success)) e.currentTarget.style.opacity = '0.9' }}
              onMouseLeave={(e) => e.currentTarget.style.opacity = '1'}
              style={{
                padding: '7px 18px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: (result && !result.success) ? 'var(--color-border)' : 'var(--color-primary)',
                color: (result && !result.success) ? 'var(--color-text-tertiary)' : 'white',
                fontSize: '13px',
                fontWeight: 500,
                cursor: (isLoading || (result && !result.success)) ? 'not-allowed' : 'pointer',
                fontFamily: 'inherit',
                transition: 'all 150ms ease-out',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
            >
              <LuCheck size={14} />
              <span>Lanjutkan</span>
            </button>
          )}
          {decided && (
            <span style={{ fontSize: '12px', color: 'var(--color-text-tertiary)', alignSelf: 'center', whiteSpace: 'nowrap' }}>
              Keputusan dicatat
            </span>
          )}
        </div>
      )}
    </div>
  )
}
