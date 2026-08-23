// filepath: src/features/training/components/SidebarPlotPreview.tsx
import { useState } from 'react'
import { LuMaximize2, LuX, LuSparkles, LuActivity } from 'react-icons/lu'
import { usePipelineStore } from '../../../stores/pipeline'

export function SidebarPlotPreview() {
  const plannedSteps = usePipelineStore((s) => s.plannedSteps)
  const [selectedPlot, setSelectedPlot] = useState<{ title: string; url: string } | null>(null)

  const formatImgSrc = (raw: string) => {
    if (!raw) return ''
    if (raw.startsWith('data:image') || raw.startsWith('http://') || raw.startsWith('https://')) return raw
    return `data:image/png;base64,${raw}`
  }

  // Collect all plots from execution results of steps
  const stepPlots = plannedSteps.flatMap((step) => {
    const plots = step.execution_result?.plots
    if (!plots) return []
    if (Array.isArray(plots)) {
      return plots.map((url, idx) => ({
        stepName: step.step_name,
        plotKey: `plot_${idx + 1}`,
        url: formatImgSrc(String(url)),
      }))
    }
    if (typeof plots === 'object') {
      return Object.entries(plots).map(([key, url]) => ({
        stepName: step.step_name,
        plotKey: key,
        url: formatImgSrc(String(url)),
      }))
    }
    return []
  })

  if (stepPlots.length === 0) {
    return null
  }

  const titleMap: Record<string, string> = {
    confusion_matrix: 'Confusion Matrix',
    roc_curve: 'ROC Curve',
    precision_recall_curve: 'Precision-Recall',
    feature_importance: 'Feature Importance',
    residuals: 'Residuals Plot',
  }

  return (
    <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <LuActivity className="w-4 h-4 text-[var(--color-primary)]" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-primary)]">
            Preview Plot Evaluasi
          </h3>
        </div>
        <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[var(--color-primary-subtle)] text-[var(--color-primary)]">
          {stepPlots.length} Plot
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {stepPlots.map(({ stepName, plotKey, url }, idx) => {
          const displayTitle = titleMap[plotKey] || plotKey.replace(/_/g, ' ')
          return (
            <div
              key={`${plotKey}-${idx}`}
              onClick={() => setSelectedPlot({ title: `${stepName}: ${displayTitle}`, url })}
              className="group relative cursor-pointer overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] transition-all hover:border-[var(--color-primary)]"
            >
              <img
                src={url}
                alt={displayTitle}
                className="h-20 w-full object-cover transition-transform duration-200 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-black/40 opacity-0 transition-opacity group-hover:opacity-100 flex items-center justify-center">
                <LuMaximize2 className="w-4 h-4 text-white" />
              </div>
              <div className="p-1.5 bg-[var(--color-surface)]/90 backdrop-blur-sm border-t border-[var(--color-border-subtle)]">
                <p className="text-[10px] font-medium text-[var(--color-text-primary)] truncate">
                  {displayTitle}
                </p>
                <p className="text-[9px] text-[var(--color-text-tertiary)] truncate">
                  {stepName}
                </p>
              </div>
            </div>
          )
        })}
      </div>

      {/* Modal Lightbox Zoom */}
      {selectedPlot && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 animate-in fade-in duration-150"
          onClick={() => setSelectedPlot(null)}
        >
          <div
            className="relative max-w-3xl w-full bg-[var(--color-surface)] border border-[var(--color-border)] rounded-2xl p-6 overflow-hidden shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--color-border-subtle)] pb-3">
              <div className="flex items-center gap-2">
                <LuSparkles className="w-4 h-4 text-[var(--color-primary)]" />
                <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">
                  {selectedPlot.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPlot(null)}
                className="p-1.5 text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] rounded-lg hover:bg-[var(--color-surface-hover)]"
              >
                <LuX className="w-4 h-4" />
              </button>
            </div>
            <div className="flex justify-center bg-black/40 rounded-xl p-3 max-h-[70vh] overflow-auto">
              <img
                src={selectedPlot.url}
                alt={selectedPlot.title}
                className="max-h-[60vh] w-auto object-contain rounded-lg shadow-lg"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
