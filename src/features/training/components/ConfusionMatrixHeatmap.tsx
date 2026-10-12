// filepath: src/features/training/components/ConfusionMatrixHeatmap.tsx
import { useMemo } from 'react'

export interface ConfusionMatrixHeatmapProps {
  matrix: number[][]
  labels?: string[]
  title?: string
}

export function ConfusionMatrixHeatmap({
  matrix,
  labels,
  title = 'Confusion Matrix Breakdown',
}: ConfusionMatrixHeatmapProps) {
  const numRows = matrix.length
  const numCols = matrix[0]?.length || 0

  const defaultLabels = useMemo(() => {
    if (labels && labels.length === numRows) return labels
    return Array.from({ length: numRows }, (_, i) => `Class ${i}`)
  }, [labels, numRows])

  // Calculate total samples and max cell value for color intensity scaling
  const { maxVal, totalSamples } = useMemo(() => {
    let maxV = 0
    let total = 0
    matrix.forEach((row) => {
      row.forEach((val) => {
        if (val > maxV) maxV = val
        total += val
      })
    })
    return { maxVal: maxV || 1, totalSamples: total || 1 }
  }, [matrix])

  if (numRows === 0 || numCols === 0) {
    return null
  }

  return (
    <div className="p-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]">
      <div className="flex items-center justify-between mb-4">
        <h4 className="text-xs font-semibold text-[var(--color-text-secondary)] uppercase tracking-wider">
          {title}
        </h4>
        <span className="text-[11px] text-[var(--color-text-tertiary)] font-mono">
          Total: {totalSamples.toLocaleString()} samples
        </span>
      </div>

      <div className="overflow-x-auto">
        <div className="min-w-[280px] flex flex-col items-center">
          {/* Axis Header Label */}
          <div className="text-[11px] font-medium text-[var(--color-text-secondary)] mb-2">
            Predicted Class
          </div>

          <div className="grid gap-2" style={{ gridTemplateColumns: `auto repeat(${numCols}, minmax(64px, 1fr))` }}>
            {/* Top Left Empty Cell */}
            <div className="flex items-center justify-end pr-2 text-[10px] font-mono text-[var(--color-text-tertiary)]">
              Actual \ Pred
            </div>

            {/* Column Headers (Predicted) */}
            {defaultLabels.map((lbl, colIdx) => (
              <div
                key={`col-${colIdx}`}
                className="text-center text-xs font-semibold text-[var(--color-text-primary)] py-1 truncate px-1"
                title={lbl}
              >
                {lbl}
              </div>
            ))}

            {/* Matrix Rows (Actual) */}
            {matrix.map((row, rIdx) => (
              <>
                {/* Row Header (Actual Label) */}
                <div
                  key={`row-lbl-${rIdx}`}
                  className="flex items-center justify-end pr-3 text-xs font-semibold text-[var(--color-text-primary)] truncate max-w-[120px]"
                  title={defaultLabels[rIdx]}
                >
                  {defaultLabels[rIdx]}
                </div>

                {/* Cells */}
                {row.map((val, cIdx) => {
                  const isDiagonal = rIdx === cIdx
                  const intensity = Math.min(val / maxVal, 1)
                  const percentage = ((val / totalSamples) * 100).toFixed(1)

                  return (
                    <div
                      key={`cell-${rIdx}-${cIdx}`}
                      className="group relative flex flex-col items-center justify-center p-3 rounded-lg border transition-all"
                      style={{
                        backgroundColor: isDiagonal
                          ? `rgba(61, 122, 95, ${0.1 + intensity * 0.4})`
                          : `rgba(193, 125, 60, ${0.05 + intensity * 0.35})`,
                        borderColor: isDiagonal
                          ? `rgba(61, 122, 95, ${0.2 + intensity * 0.5})`
                          : `rgba(193, 125, 60, ${0.15 + intensity * 0.4})`,
                      }}
                    >
                      <span className="text-sm font-bold font-mono text-[var(--color-text-primary)]">
                        {val}
                      </span>
                      <span className="text-[10px] text-[var(--color-text-tertiary)]">
                        {percentage}%
                      </span>

                      {/* Tooltip on hover */}
                      <div className="absolute bottom-full mb-1 hidden group-hover:flex flex-col z-20 px-2 py-1 bg-[var(--color-surface-raised)] text-[var(--color-text-primary)] border border-[var(--color-border)] text-[10px] rounded shadow-md whitespace-nowrap pointer-events-none">
                        <span>Actual: {defaultLabels[rIdx]}</span>
                        <span>Predicted: {defaultLabels[cIdx]}</span>
                        <span className="font-semibold">{val} samples ({percentage}%)</span>
                      </div>
                    </div>
                  )
                })}
              </>
            ))}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between text-[11px] text-[var(--color-text-tertiary)] mt-4 pt-3 border-t border-[var(--color-border-subtle)]">
        <div className="flex items-center gap-2">
          <span className="w-3 h-3 rounded bg-[var(--color-primary-subtle)] border border-[var(--color-primary)] inline-block" />
          <span>Diagonal = True Predictions (Correct)</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-3 h-3 rounded bg-[var(--color-accent-subtle)] border border-[var(--color-accent)] inline-block" />
          <span>Off-diagonal = Errors (Misclassified)</span>
        </div>
      </div>
    </div>
  )
}
