// filepath: src/features/pipeline/components/step-card/StepResultSection.tsx
import { useState } from 'react'
import type { StepResult } from '../../../../types'
import { PlotVisualizer } from '../../../training/components/PlotVisualizer'
import { ModelComparisonStepView } from './ModelComparisonStepView'
import { hasAnyPlot } from '../../../../shared/utils/plotUtils'
import { LuLoaderCircle, LuCircleCheck, LuCircleAlert, LuActivity, LuTerminal, LuCopy, LuCheck } from 'react-icons/lu'

export interface StepResultSectionProps {
  result: StepResult | null
  running?: boolean
  status?: string
}

export function StepResultSection({ result, running, status }: StepResultSectionProps) {
  const [copied, setCopied] = useState(false)
  const isRunning = running || status === 'running'

  if (isRunning) {
    return (
      <div style={{
        padding: '16px 20px',
        borderBottom: '1px solid var(--color-border)',
        backgroundColor: 'var(--color-surface)',
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
      }}>
        <LuLoaderCircle className="animate-spin text-[var(--color-primary)] w-5 h-5 shrink-0" />
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
            Proses Eksekusi / Training Sedang Berlangsung...
          </div>
          <div style={{ fontSize: '12px', color: 'var(--color-text-tertiary)', marginTop: '2px' }}>
            Memproses data, mengeksekusi kode ML, dan menghitung metriks evaluasi
          </div>
        </div>
        <div className="flex items-center gap-1.5 text-xs font-mono text-[var(--color-primary)] bg-[var(--color-primary-subtle)] px-2.5 py-1 rounded-full animate-pulse">
          <LuActivity className="w-3.5 h-3.5" />
          <span>Running</span>
        </div>
      </div>
    )
  }

  if (!result) return null

  const metricsEntries = result.metrics ? Object.entries(result.metrics) : []
  const hasPlots = hasAnyPlot(result.plots)

  const handleCopyOutput = async () => {
    if (!result) return
    const textToCopy = [result.stdout, result.stderr].filter(Boolean).join('\n\n')
    if (!textToCopy) return
    try {
      await navigator.clipboard.writeText(textToCopy)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch (err) {
      console.error('Failed to copy output:', err)
    }
  }

  return (
    <div style={{
      padding: '16px 20px',
      borderBottom: '1px solid var(--color-border)',
      backgroundColor: result.success ? 'var(--color-success-subtle)' : 'var(--color-error-subtle)',
    }}>
      {/* Status & Execution time */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: '10px',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--color-text-secondary)' }}>
          {result.success ? (
            <LuCircleCheck className="w-4 h-4 text-[var(--color-success)]" />
          ) : (
            <LuCircleAlert className="w-4 h-4 text-[var(--color-error)]" />
          )}
          <span>Waktu eksekusi: {result.execution_time_ms}ms</span>
        </div>
        {result.success && (
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-success)] bg-[var(--color-success-subtle)] px-2 py-0.5 rounded-full border border-[var(--color-success)]/20">
            Selesai
          </span>
        )}
      </div>

      {/* Metrics Summary */}
      {result.success && metricsEntries.length > 0 && (
        <div style={{ marginBottom: '12px' }}>
          <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--color-text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '6px' }}>
            Metriks Evaluasi
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            {metricsEntries.map(([k, v]) => {
              const valFormatted = typeof v === 'number' ? (v < 1 && v > 0 ? (v * 100).toFixed(1) + '%' : v.toFixed(4)) : String(v)
              return (
                <div
                  key={k}
                  style={{
                    backgroundColor: 'var(--color-surface)',
                    border: '1px solid var(--color-border)',
                    borderRadius: '8px',
                    padding: '4px 10px',
                    fontSize: '12px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <span style={{ color: 'var(--color-text-tertiary)', textTransform: 'capitalize' }}>
                    {k.replace(/_/g, ' ')}:
                  </span>
                  <span style={{ fontWeight: 600, color: 'var(--color-primary)' }}>
                    {valFormatted}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Multi-Model Comparison Table if available */}
      {result.success && result.model_comparison && result.model_comparison.length > 0 && (
        <ModelComparisonStepView
          comparisons={result.model_comparison}
          bestAlgorithm={typeof result.metrics?.algorithm === 'string' ? result.metrics.algorithm : undefined}
        />
      )}

      {/* Evaluation Plot Visualizer */}
      {result.success && hasPlots && result.plots && (
        <div style={{ marginBottom: '12px' }}>
          <PlotVisualizer plots={result.plots} title="Visualisasi Hasil Step" />
        </div>
      )}

      {/* Cell Output / Terminal Console (stdout & stderr) */}
      <div style={{ marginTop: '12px' }}>
        <div
          style={{
            fontSize: '11px',
            fontWeight: 600,
            color: 'var(--color-text-tertiary)',
            textTransform: 'uppercase',
            letterSpacing: '0.05em',
            marginBottom: '6px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <LuTerminal size={14} style={{ color: result.success ? 'var(--color-primary)' : 'var(--color-error)' }} />
            <span>Cell Output / Terminal</span>
          </div>

          <button
            onClick={handleCopyOutput}
            title="Salin output terminal ke clipboard"
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: copied ? 'var(--color-success)' : 'var(--color-text-secondary)',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              fontSize: '11px',
              fontWeight: 500,
              padding: '2px 6px',
              borderRadius: '4px',
              transition: 'background-color 150ms ease, color 150ms ease',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--color-surface)')}
            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
          >
            {copied ? <LuCheck size={13} /> : <LuCopy size={13} />}
            <span>{copied ? 'Tersalin!' : 'Salin'}</span>
          </button>
        </div>

        <div
          style={{
            backgroundColor: 'var(--color-surface-raised)',
            border: result.success ? '1px solid var(--color-border)' : '1px solid var(--color-error)',
            borderRadius: '8px',
            padding: '10px 14px',
            maxHeight: '480px',
            overflowX: 'auto',
            overflowY: 'auto',
            fontFamily: 'GeistMono Variable, Consolas, Monaco, monospace',
            fontSize: '12px',
            lineHeight: '1.6',
          }}
        >
          {result.stdout ? (
            <pre
              style={{
                margin: 0,
                color: 'var(--color-text-primary)',
                whiteSpace: 'pre',
                fontFamily: 'inherit',
              }}
            >
              {result.stdout}
            </pre>
          ) : !result.stderr ? (
            <div style={{ color: 'var(--color-text-tertiary)', fontStyle: 'italic' }}>
              Eksekusi selesai (tidak ada output print/stdout).
            </div>
          ) : null}

          {result.stderr && (
            <pre
              style={{
                margin: result.stdout ? '8px 0 0 0' : 0,
                paddingTop: result.stdout ? '8px' : 0,
                borderTop: result.stdout ? '1px dashed var(--color-error)' : 'none',
                color: 'var(--color-error)',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                fontFamily: 'inherit',
              }}
            >
              {result.stderr}
            </pre>
          )}
        </div>
      </div>
    </div>
  )
}
