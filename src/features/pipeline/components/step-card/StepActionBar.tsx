import { Download, Play, ChevronRight, Loader2, X, Check } from 'lucide-react'
import type { StepResult } from '../../../../types'

interface StepActionBarProps {
  script: string | null
  result: StepResult | null
  decided: boolean
  running: boolean
  isLoading: boolean
  onDownloadScript: () => void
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
  onDownloadScript,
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
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
        {script && (
          <button
            onClick={onDownloadScript}
            title="Download kode Python (.py)"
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
            <Download size={14} />
            <span>Download Kode (.py)</span>
          </button>
        )}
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
            <Download size={14} />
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
            <Play size={14} />
            <ChevronRight size={14} />
            <span>Re-run & Cascade</span>
          </button>
        )}
      </div>

      {/* Action buttons — Run / Decision */}
      <div style={{ display: 'flex', gap: '8px', marginLeft: 'auto', alignItems: 'center', flexShrink: 0 }}>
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
                <Loader2 size={14} className="animate-spin" style={{ display: 'inline-block', animation: 'spin 1s linear infinite' }} />
                <span>Berjalan...</span>
              </>
            ) : (
              <>
                <Play size={14} />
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
              <X size={14} />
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
              <Check size={14} />
              <span>Lanjutkan</span>
            </button>
          </>
        )}
        {decided && (
          <span style={{ fontSize: '12px', color: 'var(--color-text-tertiary)', alignSelf: 'center', whiteSpace: 'nowrap' }}>
            Keputusan dicatat
          </span>
        )}
      </div>
    </div>
  )
}
