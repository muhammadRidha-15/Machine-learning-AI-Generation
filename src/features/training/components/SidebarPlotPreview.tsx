// filepath: src/features/training/components/SidebarPlotPreview.tsx
import { useState } from 'react'
import { LuActivity, LuMaximize2, LuSparkles } from 'react-icons/lu'
import { usePipelineStore } from '../../../stores/pipeline'
import { PLOT_TITLE_MAP, normalizePlots } from '../../../shared/utils/plotUtils'
import { getRichImageSources } from '../../../shared/utils/executionOutput'
import { Modal } from '../../../shared/components/ui'

interface PlotItem {
  stepName: string
  key: string
  title: string
  url: string
}

export function SidebarPlotPreview() {
  const plannedSteps = usePipelineStore((s) => s.plannedSteps)
  const [selectedPlot, setSelectedPlot] = useState<{ title: string; url: string } | null>(null)

  // Gather evaluation plots (result.plots) and inline diagnostic images (richImages)
  // from every successful step, skipping duplicates by image URL.
  const stepPlots: PlotItem[] = []
  const seenUrls = new Set<string>()
  for (const step of plannedSteps) {
    const result = step.execution_result
    if (!result || result.success === false) continue

    const entries = [
      ...normalizePlots(result.plots).map((entry) => ({
        key: entry.key,
        title: entry.key.startsWith('plot_')
          ? (PLOT_TITLE_MAP[step.step_type] ?? entry.title)
          : entry.title,
        url: entry.url,
      })),
      ...getRichImageSources(result).map((url, index) => ({
        key: `rich_${index + 1}`,
        title: 'Grafik Diagnostik',
        url,
      })),
    ]

    for (const entry of entries) {
      if (seenUrls.has(entry.url)) continue
      seenUrls.add(entry.url)
      stepPlots.push({ stepName: step.step_name, ...entry })
    }
  }

  if (stepPlots.length === 0) return null

  return (
    <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-4 space-y-3">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <LuActivity className="w-4 h-4 text-[var(--color-primary)]" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-primary)]">
            Galeri Grafik Step
          </h3>
        </div>
        <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[var(--color-primary-subtle)] text-[var(--color-primary)]">
          {stepPlots.length} Grafik
        </span>
      </div>

      {/* Plot Grid */}
      <div className="grid grid-cols-2 gap-2">
        {stepPlots.map(({ stepName, key, title, url }, idx) => (
          <button
            type="button"
            key={`${key}-${idx}`}
            onClick={() => setSelectedPlot({ title: `${stepName}: ${title}`, url })}
            className="group relative text-left cursor-pointer overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] transition-all hover:border-[var(--color-primary)]"
          >
            <img
              src={url}
              alt={title}
              className="h-20 w-full object-cover transition-transform duration-200 group-hover:scale-105"
            />
            <div className="absolute inset-0 bg-black/40 opacity-0 transition-opacity group-hover:opacity-100 flex items-center justify-center">
              <LuMaximize2 className="w-4 h-4 text-white" />
            </div>
            <div className="p-1.5 bg-[var(--color-surface)]/90 backdrop-blur-sm border-t border-[var(--color-border-subtle)]">
              <p className="text-[10px] font-medium text-[var(--color-text-primary)] truncate">
                {title}
              </p>
              <p className="text-[9px] text-[var(--color-text-tertiary)] truncate">{stepName}</p>
            </div>
          </button>
        ))}
      </div>

      {/* Lightbox Modal */}
      <Modal
        isOpen={Boolean(selectedPlot)}
        onClose={() => setSelectedPlot(null)}
        size="xl"
        ariaLabel={selectedPlot?.title}
      >
        {selectedPlot && (
          <>
            <Modal.Header>
              <div className="flex items-center gap-2">
                <LuSparkles className="w-4 h-4 text-[var(--color-primary)]" />
                <Modal.Title>{selectedPlot.title}</Modal.Title>
              </div>
              <Modal.CloseButton />
            </Modal.Header>
            <Modal.Body>
              <div className="flex justify-center rounded-xl bg-black/40 p-3">
                <img
                  src={selectedPlot.url}
                  alt={selectedPlot.title}
                  className="max-h-[70vh] w-auto object-contain rounded-lg shadow-lg"
                />
              </div>
            </Modal.Body>
          </>
        )}
      </Modal>
    </div>
  )
}
