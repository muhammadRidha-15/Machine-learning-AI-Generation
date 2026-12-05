// filepath: src/features/training/components/PlotVisualizer.tsx
import { useState } from 'react'
import { LuMaximize2, LuX, LuImage, LuSparkles } from 'react-icons/lu'
import { normalizePlots } from '../../../shared/utils/plotUtils'

export interface PlotVisualizerProps {
  plots?: string[] | Record<string, string> | unknown
  title?: string
  problemType?: string
}

export function PlotVisualizer({
  plots,
  title = 'Visualisasi Hasil Model',
  problemType,
}: PlotVisualizerProps) {
  const [activeKey, setActiveKey] = useState<string | null>(null)
  const [zoomedImage, setZoomedImage] = useState<{ title: string; url: string } | null>(null)

  const entries = normalizePlots(plots)

  if (entries.length === 0) {
    return (
      <div className="p-6 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] text-center">
        <LuImage className="w-8 h-8 mx-auto mb-2 text-[var(--color-text-tertiary)] opacity-60" />
        <h4 className="text-sm font-medium text-[var(--color-text-secondary)]">
          Belum ada plot visualisasi
        </h4>
        <p className="text-xs text-[var(--color-text-tertiary)] mt-1">
          Grafik seperti Confusion Matrix, ROC Curve, dan Feature Importance akan muncul setelah evaluasi.
        </p>
      </div>
    )
  }

  const current = entries.find((e) => e.key === activeKey) ?? entries[0]

  return (
    <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] overflow-hidden">
      {/* Header & Tabs */}
      <div className="p-4 border-b border-[var(--color-border-subtle)] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <LuSparkles className="w-4 h-4 text-[var(--color-primary)]" />
          <h4 className="text-xs font-semibold text-[var(--color-text-secondary)] uppercase tracking-wider">
            {title}
          </h4>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 max-w-full">
          {entries.map(({ key, title: label }) => {
            const isActive = key === current.key
            return (
              <button
                key={key}
                type="button"
                onClick={() => setActiveKey(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'bg-[var(--color-primary)] text-white shadow-xs'
                    : 'bg-[var(--color-surface-raised)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-border)]'
                }`}
              >
                {label}
              </button>
            )
          })}
        </div>
      </div>

      {/* Image Render Area */}
      <div className="p-4 flex flex-col items-center justify-center bg-[var(--color-ground)] relative group min-h-[300px]">
        <img
          src={current.url}
          alt={current.title}
          className="max-h-[420px] w-auto object-contain rounded-lg shadow-xs transition-transform duration-300"
        />

        <button
          type="button"
          onClick={() => setZoomedImage({ title: current.title, url: current.url })}
          className="absolute top-3 right-3 p-2 rounded-lg bg-black/60 text-white hover:bg-black/80 backdrop-blur-xs opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer flex items-center gap-1.5 text-xs font-medium"
          title="Perbesar Grafik"
        >
          <LuMaximize2 className="w-3.5 h-3.5" />
          <span>Zoom</span>
        </button>

        <div className="w-full text-center mt-3">
          <span className="text-xs font-medium text-[var(--color-text-secondary)]">
            {current.title}{problemType ? ` (${problemType})` : ''}
          </span>
        </div>
      </div>

      {/* Fullscreen Zoom Modal */}
      {zoomedImage && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setZoomedImage(null)}
        >
          <div
            className="relative max-w-4xl max-h-[90vh] bg-[var(--color-ground)] rounded-2xl p-6 border border-[var(--color-border)] shadow-2xl flex flex-col items-center overflow-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-full flex items-center justify-between mb-4 border-b border-[var(--color-border-subtle)] pb-3">
              <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">
                {zoomedImage.title}
              </h3>
              <button
                type="button"
                onClick={() => setZoomedImage(null)}
                className="p-1.5 rounded-lg text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-raised)] cursor-pointer"
              >
                <LuX className="w-5 h-5" />
              </button>
            </div>

            <img
              src={zoomedImage.url}
              alt={zoomedImage.title}
              className="max-h-[70vh] w-auto object-contain rounded-xl"
            />
          </div>
        </div>
      )}
    </div>
  )
}
