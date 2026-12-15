// filepath: src/features/pipeline/components/step-card/StepResultSection.tsx
import { useState } from 'react'
import { LuActivity, LuCheck, LuCircleAlert, LuCircleCheck, LuCopy, LuLoaderCircle, LuSquare, LuTerminal } from 'react-icons/lu'
import type { StepResult } from '../../../../types'
import { Badge, Button, Card } from '../../../../shared/components/ui'
import { PlotVisualizer } from '../../../training/components/PlotVisualizer'
import { hasAnyPlot } from '../../../../shared/utils/plotUtils'
import { ModelComparisonStepView } from './ModelComparisonStepView'
import { getExecutionPreview, getRichImageSources, getRichTextOutputs } from './executionOutput'

export interface StepResultSectionProps {
  result: StepResult | null
  running?: boolean
  status?: string
  cancelling?: boolean
  onCancel?: () => void
}

export function StepResultSection({ result, running, status, cancelling = false, onCancel }: StepResultSectionProps) {
  const [copied, setCopied] = useState(false)
  const isRunning = running || status === 'running'

  if (isRunning) {
    return (
      <div className="flex items-center gap-3 border-b border-border bg-surface px-5 py-4">
        <LuLoaderCircle className="h-5 w-5 shrink-0 animate-spin text-primary" />
        <div className="flex-1">
          <p className="text-sm font-semibold text-text-primary">Eksekusi sedang berlangsung</p>
          <p className="mt-0.5 text-xs text-text-secondary">Memproses data dan menjalankan kode Python.</p>
        </div>
        <Badge variant="warning" className="animate-pulse"><LuActivity className="h-3.5 w-3.5" />Running</Badge>
        {onCancel && (
          <Button
            variant="outline"
            size="sm"
            onClick={onCancel}
            isLoading={cancelling}
            leftIcon={<LuSquare size={12} />}
          >
            {cancelling ? 'Menghentikan...' : 'Hentikan'}
          </Button>
        )}
      </div>
    )
  }

  if (!result) return null

  const metricsEntries = result.metrics ? Object.entries(result.metrics) : []
  const hasPlots = hasAnyPlot(result.plots)
  const preview = getExecutionPreview(result)
  const richImages = getRichImageSources(result)
  const richTextOutputs = getRichTextOutputs(result)
  const outputText = [result.stdout, result.stderr, ...richTextOutputs].filter(Boolean).join('\n\n')

  async function handleCopyOutput() {
    if (!outputText) return
    try {
      await navigator.clipboard.writeText(outputText)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch (error) {
      console.error('Failed to copy output:', error)
    }
  }

  return (
    <div className={`space-y-3 border-b border-border px-5 py-4 ${result.success ? 'bg-success-bg/40' : 'bg-error-bg/40'}`}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 text-xs text-text-secondary">
          {result.success ? <LuCircleCheck className="h-4 w-4 text-success" /> : <LuCircleAlert className="h-4 w-4 text-error" />}
          <span>Waktu eksekusi: {result.execution_time_ms}ms</span>
        </div>
        <Badge variant={result.success ? 'success' : 'error'}>{result.success ? 'Selesai' : result.error_code ?? 'Gagal'}</Badge>
      </div>

      {result.success && metricsEntries.length > 0 && (
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-text-secondary">Metriks Evaluasi</p>
          <div className="flex flex-wrap gap-2">
            {metricsEntries.map(([key, value]) => {
              const formatted = typeof value === 'number' ? (value > 0 && value < 1 ? `${(value * 100).toFixed(1)}%` : value.toFixed(4)) : String(value)
              return <Badge key={key} variant="primary">{key.replace(/_/g, ' ')}: {formatted}</Badge>
            })}
          </div>
        </div>
      )}

      {result.success && result.model_comparison && result.model_comparison.length > 0 && (
        <ModelComparisonStepView comparisons={result.model_comparison} bestAlgorithm={typeof result.metrics?.algorithm === 'string' ? result.metrics.algorithm : undefined} />
      )}

      {result.success && hasPlots && result.plots && <PlotVisualizer plots={result.plots} title="Visualisasi Hasil Step" />}

      {preview && (
        <Card className="overflow-auto p-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-text-secondary">Preview Output</p>
          <pre className="font-mono text-xs whitespace-pre-wrap text-text-primary">{preview}</pre>
        </Card>
      )}

      {richImages.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          {richImages.map((source, index) => (
            <Card key={`${source.slice(0, 32)}-${index}`} className="p-2">
              <img src={source} alt={`Output visual ${index + 1}`} className="max-h-96 w-full rounded-md object-contain" />
            </Card>
          ))}
        </div>
      )}

      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-text-secondary">
            <LuTerminal className={`h-3.5 w-3.5 ${result.success ? 'text-primary' : 'text-error'}`} />
            Cell Output / Terminal
          </div>
          <Button variant="ghost" size="xs" onClick={handleCopyOutput} disabled={!outputText} leftIcon={copied ? <LuCheck size={13} /> : <LuCopy size={13} />}>
            {copied ? 'Tersalin!' : 'Salin'}
          </Button>
        </div>
        <Card className={`max-h-120 overflow-auto p-3 font-mono text-xs ${result.success ? '' : 'border-error'}`}>
          {result.stdout && <pre className="whitespace-pre text-text-primary">{result.stdout}</pre>}
          {richTextOutputs.map((text, index) => <pre key={`${text.slice(0, 32)}-${index}`} className="mt-2 whitespace-pre-wrap text-text-primary">{text}</pre>)}
          {!result.stdout && !result.stderr && richTextOutputs.length === 0 && <p className="italic text-text-secondary">Eksekusi selesai tanpa stdout.</p>}
          {result.stderr && <pre className={`${result.stdout || richTextOutputs.length ? 'mt-2 border-t border-dashed border-error pt-2' : ''} whitespace-pre-wrap break-words text-error`}>{result.stderr}</pre>}
        </Card>
      </div>
    </div>
  )
}
