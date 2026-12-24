// filepath: src/features/training/components/SidebarPlotPreview.tsx
import { useState } from 'react'
import { LuMaximize2, LuSparkles, LuActivity } from 'react-icons/lu'
import { usePipelineStore } from '../../../stores/pipeline'
import { collectStepPlotItems, type StepPlotItem } from '../../../shared/utils/executionOutput'
import { Modal } from '../../../shared/components/ui'

export function SidebarPlotPreview() {
  const plannedSteps = usePipelineStore((s) => s.plannedSteps)
  const [selectedPlot, setSelectedPlot] = useState<StepPlotItem | null>(null)

  const stepPlots = collectStepPlotItems(plannedSteps)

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
        {stepPlots.map((item) => (
          <div
            key={item.key}
            onClick={() => setSelectedPlot(item)}
            className="group relative cursor-pointer overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] transition-all hover:border-[var(--color-primary)]"
          >
            <img
              src={item.url}
              alt={`${item.stepName}: ${item.title}`}
              className="h-20 w-full object-cover transition-transform duration-200 group-hover:scale-105"
            />
            <div className="absolute inset-0 bg-black/40 opacity-0 transition-opacity group-hover:opacity-100 flex items-center justify-center">
              <LuMaximize2 className="w-4 h-4 text-white" />
            </div>
            <div className="p-1.5 bg-[var(--color-surface)]/90 backdrop-blur-sm border-t border-[var(--color-border-subtle)]">
              <p className="text-[10px] font-medium text-[var(--color-text-primary)] truncate">
                {item.title}
              </p>
              <p className="text-[9px] text-[var(--color-text-tertiary)] truncate">{item.stepName}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Lightbox Modal */}
      <Modal isOpen={selectedPlot !== null} onClose={() => setSelectedPlot(null)} size="xl">
        {selectedPlot && (
          <>
            <Modal.Header>
              <div className="flex items-center gap-2 min-w-0">
                <LuSparkles className="w-4 h-4 shrink-0 text-[var(--color-primary)]" />
                <Modal.Title className="text-sm truncate">
                  {selectedPlot.stepName}: {selectedPlot.title}
                </Modal.Title>
              </div>
              <Modal.CloseButton />
            </Modal.Header>
            <Modal.Body>
              <div className="flex justify-center bg-black/40 rounded-xl p-3 max-h-[70vh] overflow-auto">
                <img
                  src={selectedPlot.url}
                  alt={`${selectedPlot.stepName}: ${selectedPlot.title}`}
                  className="max-h-[60vh] w-auto object-contain rounded-lg shadow-lg"
                />
              </div>
            </Modal.Body>
          </>
        )}
      </Modal>
    </div>
  )
}
