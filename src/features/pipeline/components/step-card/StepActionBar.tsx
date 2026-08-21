import { LuDownload, LuPlay, LuChevronRight, LuLoaderCircle, LuX, LuCheck } from 'react-icons/lu'
import type { StepResult } from '../../../../types'

interface StepActionBarProps {
  script: string | null
  result: StepResult | null
  decided: boolean
  running: boolean
  isLoading: boolean
  fullEditMode?: boolean
  onDownloadDataset: () => void
  onRequestCascade: () => void
  onRunStep: () => void
  onSkipStep: () => void
  onApproveStep: () => void
}

export function StepActionBar({
  script,
  result,
  decided,
  running,
  isLoading,
  fullEditMode = false,
  onDownloadDataset,
  onRequestCascade,
  onRunStep,
  onSkipStep,
  onApproveStep,
}: StepActionBarProps) {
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
      {!fullEditMode && <div style={{ display: 'flex', gap: '8px', marginLeft: 'auto', alignItems: 'center', flexShrink: 0 }}>
        {!result && !decided && (
          <button
            onClick={onRunStep}
            disabled={running || isLoading}
            onMouseEnter={(e) => { if (!running && !isLoading) e.currentTarget.style.backgroundColor = 'var(--color-primary-hover)' }}
            onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'var(--color-primary)'}
            style={{
              padding: '7px 18px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: 'var(--color-primary)',
              color: 'white',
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
                <span>Berjalan...</span>
              </>
            ) : (
              <>
                <LuPlay size={14} />
                <span>Jalankan Step</span>
              </>
            )}
          </button>
        )}
        {result && !decided && (
          <>
            <button
              onClick={onSkipStep}
              disabled={isLoading}
              style={{
                padding: '7px 16px',
                borderRadius: '8px',
                border: '1px solid var(--color-border)',
                backgroundColor: 'transparent',
                color: 'var(--color-text-secondary)',
                fontSize: '13px',
                fontWeight: 500,
                cursor: isLoading ? 'not-allowed' : 'pointer',
                fontFamily: 'inherit',
                opacity: isLoading ? 0.5 : 1,
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
            >
              <LuX size={14} />
              <span>Skip</span>
            </button>
            <button
              onClick={onApproveStep}
              disabled={isLoading || !result?.success}
              style={{
                padding: '7px 18px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: result?.success ? 'var(--color-primary)' : 'var(--color-border)',
                color: result?.success ? 'white' : 'var(--color-text-tertiary)',
                fontSize: '13px',
                fontWeight: 500,
                cursor: (isLoading || !result?.success) ? 'not-allowed' : 'pointer',
                fontFamily: 'inherit',
                transition: 'background-color 150ms ease-out',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
            >
              <LuCheck size={14} />
              <span>Lanjutkan</span>
            </button>
          </>
        )}
        {decided && (
          <span style={{ fontSize: '12px', color: 'var(--color-text-tertiary)', alignSelf: 'center', whiteSpace: 'nowrap' }}>
            Keputusan dicatat
          </span>
        )}
      </div>}
    </div>
  )
}
