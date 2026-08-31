// filepath: src/features/pipeline/components/PipelineToolbar.tsx
import { useState } from 'react'
import { LuPlay, LuLoaderCircle, LuPencil, LuDownload, LuWorkflow } from 'react-icons/lu'
import { save } from '@tauri-apps/plugin-dialog'
import { tauriInvoke } from '../../../shared/utils/tauri'
import { usePipelineStore } from '../../../stores/pipeline'
import type { PlannedStep } from '../../../types'

interface PipelineToolbarProps {
  displaySteps: PlannedStep[]
  onOpenFullEdit: () => void
}

export function PipelineToolbar({ displaySteps, onOpenFullEdit }: PipelineToolbarProps) {
  const rerunStepAndCascade = usePipelineStore((s) => s.rerunStepAndCascade)
  const isLoading = usePipelineStore((s) => s.isLoading)
  const [isRerunningAll, setIsRerunningAll] = useState(false)
  const [activeTooltip, setActiveTooltip] = useState<'run' | 'edit' | 'download' | null>(null)

  const hasCode = displaySteps.some((s) => Boolean(s.generated_script?.trim()))
  const isExecuting = isLoading || isRerunningAll

  const handleRerunAll = async () => {
    if (displaySteps.length === 0 || isExecuting) return
    const firstStep = displaySteps[0]
    setIsRerunningAll(true)
    try {
      await rerunStepAndCascade(firstStep.id)
    } catch (e) {
      console.error('Failed to rerun all pipeline steps:', e)
    } finally {
      setIsRerunningAll(false)
    }
  }

  const handleDownloadFullScript = async () => {
    const fullCode = displaySteps
      .map((step) => {
        const header = `# ==========================================\n# STEP: ${step.step_name}\n# ==========================================`
        const script = (step.generated_script ?? '').trim()
        return `${header}\n${script}`
      })
      .filter((s) => s.trim().length > 0)
      .join('\n\n')

    if (!fullCode) return

    try {
      const dest = await save({
        defaultPath: 'full_pipeline.py',
        filters: [{ name: 'Python Script', extensions: ['py'] }],
      })
      if (dest) {
        await tauriInvoke('cmd_export_file', { destPath: dest, sourcePath: null, content: fullCode })
        try {
          await tauriInvoke('cmd_finalize_session', { userFeedback: 'positive', notes: 'Export full pipeline script' })
          const loadMemoryStats = usePipelineStore.getState().loadMemoryStats
          void loadMemoryStats()
        } catch (err) {
          console.warn('Finalize session on export failed:', err)
        }
      }
    } catch (e) {
      console.error('Failed to export full pipeline script:', e)
    }
  }

  const tooltipStyle: React.CSSProperties = {
    position: 'absolute',
    top: 'calc(100% + 6px)',
    left: '50%',
    transform: 'translateX(-50%)',
    backgroundColor: '#ffffff',
    color: 'var(--color-text-primary, #0f172a)',
    border: '1px solid var(--color-border)',
    borderRadius: '6px',
    padding: '4px 9px',
    fontSize: '11px',
    fontWeight: 500,
    whiteSpace: 'nowrap',
    boxShadow: '0 2px 8px rgba(0, 0, 0, 0.08)',
    pointerEvents: 'none',
    zIndex: 50,
  }

  return (
    <div
      style={{
        height: '30px',
        flexShrink: 0,
        backgroundColor: 'var(--color-surface)',
        borderBottom: '1px solid var(--color-border)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 16px',
        userSelect: 'none',
      }}
    >
      {/* Left: Breadcrumb / Pipeline Label */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <LuWorkflow style={{ fontSize: '14px', color: 'var(--color-primary) ' }} />
        <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
          Pipeline Steps
        </span>
        <span
          style={{
            fontSize: '11px',
            fontWeight: 500,
            color: 'var(--color-text-secondary)',
            backgroundColor: 'var(--color-ground)',
            border: '1px solid var(--color-border)',
            padding: '1px 6px',
            borderRadius: '9999px',
          }}
        >
          {displaySteps.length}
        </span>
      </div>

      {/* Right: Icon-Only Action Buttons */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
        {/* Run All Steps Button */}
        <div style={{ position: 'relative' }}>
          <button
            onClick={handleRerunAll}
            disabled={isExecuting || displaySteps.length === 0}
            onMouseEnter={() => setActiveTooltip('run')}
            onMouseLeave={() => setActiveTooltip(null)}
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '6px',
              border: 'none',
              backgroundColor: 'transparent',
              color: isExecuting
                ? 'var(--color-text-tertiary)'
                : 'var(--color-text-secondary)',
              cursor: isExecuting || displaySteps.length === 0 ? 'not-allowed' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'all 150ms ease-out',
              opacity: isExecuting || displaySteps.length === 0 ? 0.4 : 1,
            }}
            onMouseOver={(e) => {
              if (!isExecuting && displaySteps.length > 0) {
                e.currentTarget.style.backgroundColor = 'color-mix(in srgb, var(--color-text-primary) 12%, transparent)'
              }
            }}
            onMouseOut={(e) => {
              e.currentTarget.style.backgroundColor = 'transparent'
            }}
          >
            {isExecuting ? (
              <LuLoaderCircle size={15} style={{ animation: 'spin 1s linear infinite' }} />
            ) : (
              <LuPlay size={15} fill="currentColor" />
            )}
          </button>
          {activeTooltip === 'run' && (
            <div style={tooltipStyle}>Jalankan Ulang Semua Step</div>
          )}
        </div>

        {/* Full Edit Code Button */}
        <div style={{ position: 'relative' }}>
          <button
            onClick={onOpenFullEdit}
            disabled={displaySteps.length === 0}
            onMouseEnter={() => setActiveTooltip('edit')}
            onMouseLeave={() => setActiveTooltip(null)}
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '6px',
              border: 'none',
              backgroundColor: 'transparent',
              color: 'var(--color-text-secondary)',
              cursor: displaySteps.length === 0 ? 'not-allowed' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'all 150ms ease-out',
              opacity: displaySteps.length === 0 ? 0.4 : 1,
            }}
            onMouseOver={(e) => {
              if (displaySteps.length > 0) {
                e.currentTarget.style.backgroundColor = 'color-mix(in srgb, var(--color-text-primary) 12%, transparent)'
              }
            }}
            onMouseOut={(e) => {
              e.currentTarget.style.backgroundColor = 'transparent'
            }}
          >
            <LuPencil size={15} />
          </button>
          {activeTooltip === 'edit' && (
            <div style={tooltipStyle}>Full Edit Kode</div>
          )}
        </div>

        {/* Download Code Button */}
        <div style={{ position: 'relative' }}>
          <button
            onClick={handleDownloadFullScript}
            disabled={!hasCode}
            onMouseEnter={() => setActiveTooltip('download')}
            onMouseLeave={() => setActiveTooltip(null)}
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '6px',
              border: 'none',
              backgroundColor: 'transparent',
              color: 'var(--color-text-secondary)',
              cursor: !hasCode ? 'not-allowed' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'all 150ms ease-out',
              opacity: !hasCode ? 0.4 : 1,
            }}
            onMouseOver={(e) => {
              if (hasCode) {
                e.currentTarget.style.backgroundColor = 'color-mix(in srgb, var(--color-text-primary) 12%, transparent)'
              }
            }}
            onMouseOut={(e) => {
              e.currentTarget.style.backgroundColor = 'transparent'
            }}
          >
            <LuDownload size={15} />
          </button>
          {activeTooltip === 'download' && (
            <div style={tooltipStyle}>Download Kode (.py)</div>
          )}
        </div>
      </div>
    </div>
  )
}
