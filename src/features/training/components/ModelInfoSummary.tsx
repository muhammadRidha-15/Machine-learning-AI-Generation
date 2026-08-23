// filepath: src/features/training/components/ModelInfoSummary.tsx
import { LuTarget, LuClock, LuLayers, LuSparkles } from 'react-icons/lu'
import { IoBulbSharp } from 'react-icons/io5'

export interface ModelInfoSummaryProps {
  algorithm?: string
  problemType?: string
  targetColumn?: string
  durationMs?: number
  featureCount?: number
  modelId?: string
  onAskAI?: (context?: string) => void
}

export function ModelInfoSummary({
  algorithm = 'Model ML',
  problemType = 'classification',
  targetColumn,
  durationMs,
  featureCount,
  modelId,
  onAskAI,
}: ModelInfoSummaryProps) {
  const formattedAlgorithm = algorithm.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
  const isClassification = problemType.toLowerCase() === 'classification'

  const formattedDuration = durationMs
    ? durationMs > 1000
      ? `${(durationMs / 1000).toFixed(2)}s`
      : `${durationMs}ms`
    : null

  return (
    <div className="p-5 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold px-2.5 py-0.5 rounded-md bg-[var(--color-primary-subtle)] text-[var(--color-primary-text)] border border-[var(--color-primary)]/20">
            {formattedAlgorithm}
          </span>
          <span
            className={`text-xs font-medium px-2.5 py-0.5 rounded-md border ${
              isClassification
                ? 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20'
                : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20'
            }`}
          >
            {isClassification ? 'Classification' : 'Regression'}
          </span>
          {modelId && (
            <span className="text-[11px] font-mono text-[var(--color-text-tertiary)] bg-[var(--color-surface-raised)] px-2 py-0.5 rounded border border-[var(--color-border-subtle)]">
              {modelId}
            </span>
          )}
        </div>

        <h3 className="text-lg font-bold text-[var(--color-text-primary)] tracking-tight">
          Hasil Evaluasi Model
        </h3>

        <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--color-text-secondary)]">
          {targetColumn && (
            <div className="flex items-center gap-1.5">
              <LuTarget className="w-3.5 h-3.5 text-[var(--color-primary)]" />
              <span>Target: <strong className="font-semibold text-[var(--color-text-primary)]">{targetColumn}</strong></span>
            </div>
          )}
          {featureCount !== undefined && (
            <div className="flex items-center gap-1.5">
              <LuLayers className="w-3.5 h-3.5 text-blue-500" />
              <span>Features: <strong className="font-semibold text-[var(--color-text-primary)]">{featureCount}</strong></span>
            </div>
          )}
          {formattedDuration && (
            <div className="flex items-center gap-1.5">
              <LuClock className="w-3.5 h-3.5 text-amber-500" />
              <span>Waktu Pelatihan: <strong className="font-semibold text-[var(--color-text-primary)]">{formattedDuration}</strong></span>
            </div>
          )}
        </div>
      </div>

      {onAskAI && (
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => onAskAI(`Minta analisis performa model ${formattedAlgorithm} (${problemType}) untuk target ${targetColumn || 'dataset'}`)}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--color-primary)] text-white hover:bg-[var(--color-primary-hover)] transition-all shadow-sm font-medium text-xs cursor-pointer"
          >
            <IoBulbSharp className="w-4 h-4 text-[#eab308]" />
            <span>Minta Advice AI</span>
            <LuSparkles className="w-3.5 h-3.5 opacity-80" />
          </button>
        </div>
      )}
    </div>
  )
}
