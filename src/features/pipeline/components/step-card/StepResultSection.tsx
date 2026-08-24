// filepath: src/features/pipeline/components/step-card/StepResultSection.tsx
import type { StepResult } from '../../../../types'
import { PlotVisualizer } from '../../../training/components/PlotVisualizer'
import { hasAnyPlot } from '../../../../shared/utils/plotUtils'
import { LuLoaderCircle, LuCircleCheck, LuCircleAlert, LuActivity } from 'react-icons/lu'

export interface StepResultSectionProps {
  result: StepResult | null
  running?: boolean
  status?: string
}

export function StepResultSection({ result, running, status }: StepResultSectionProps) {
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

      {/* Evaluation Plot Visualizer */}
      {result.success && hasPlots && result.plots && (
        <div style={{ marginBottom: '12px' }}>
          <PlotVisualizer plots={result.plots} title="Visualisasi Hasil Step" />
        </div>
      )}

      {/* Stdout Output */}
      {result.success && result.stdout && (
        <pre style={{
          margin: 0,
          fontSize: '12px',
          color: 'var(--color-success)',
          fontFamily: 'GeistMono Variable, monospace',
          whiteSpace: 'pre-wrap',
        }}>
          {result.stdout}
        </pre>
      )}

      {/* Stderr Error Output */}
      {!result.success && (
        <div style={{ marginTop: '8px' }}>
          <div style={{
            fontSize: '11px',
            fontWeight: 600,
            color: 'var(--color-error)',
            textTransform: 'uppercase',
            letterSpacing: '0.05em',
            marginBottom: '6px',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
          }}>
            <LuCircleAlert className="w-3.5 h-3.5" />
            <span>Terminal Error Output</span>
          </div>
          <pre style={{
            margin: 0,
            padding: '10px 14px',
            borderRadius: '8px',
            backgroundColor: 'var(--color-surface)',
            border: '1px solid var(--color-error)',
            fontSize: '12px',
            color: 'var(--color-error)',
            fontFamily: 'GeistMono Variable, monospace',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
            maxHeight: '300px',
            overflowY: 'auto',
          }}>
            {result.stderr || 'Eksekusi step gagal tanpa pesan stderr spesifik. Periksa log terminal python sidecar.'}
          </pre>
        </div>
      )}
    </div>
  )
}
