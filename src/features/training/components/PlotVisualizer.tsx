// filepath: src/features/training/components/PlotVisualizer.tsx
import { useState } from 'react'
import { LuMaximize2, LuX, LuImage, LuSparkles } from 'react-icons/lu'

export interface PlotVisualizerProps {
  plots?: Record<string, string> | string[] | any
  title?: string
  problemType?: string
}

export function PlotVisualizer({
  plots,
  title = 'Visualisasi Hasil Model',
  problemType = 'classification',
}: PlotVisualizerProps) {
  const [activeTab, setActiveTab] = useState<string | null>(null)
  const [zoomedImage, setZoomedImage] = useState<{ title: string; url: string } | null>(null)

  const formatImgSrc = (raw: string) => {
    if (!raw) return ''
    if (raw.startsWith('data:image') || raw.startsWith('http://') || raw.startsWith('https://')) return raw
    return `data:image/png;base64,${raw}`
  }

  if (!plots) {
    return (
      <div className="p-6 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] text-center">
        <LuImage className="w-8 h-8 mx-auto mb-2 text-[var(--color-text-tertiary)] opacity-60" />
        <h4 className="text-sm font-medium text-[var(--color-text-secondary)]">
          Belum ada plot visualisasi
        </h4>
        <p className="text-xs text-[var(--color-text-tertiary)] mt-1">
          Grafik seperti Confusion Matrix, ROC Curve, atau Residuals akan muncul setelah evaluasi.
        </p>
      </div>
    )
  }

  let plotEntries: [string, string][] = []
  if (Array.isArray(plots)) {
    plotEntries = plots.filter(Boolean).map((url, idx) => [`plot_${idx + 1}`, formatImgSrc(String(url))])
  } else if (typeof plots === 'object') {
    plotEntries = Object.entries(plots)
      .filter(([, url]) => Boolean(url))
      .map(([k, url]) => [k, formatImgSrc(String(url))])
  }

  if (plotEntries.length === 0) return null

  // Readable titles mapping
  const titleMap: Record<string, string> = {
    confusion_matrix: 'Confusion Matrix',
    roc_curve: 'ROC Curve',
    precision_recall_curve: 'Precision-Recall Curve',
    feature_importance: 'Feature Importance',
    residuals: 'Residuals Plot',
  }

  const currentTab = activeTab && plotEntries.some(([k]) => k === activeTab) ? activeTab : plotEntries[0][0]
  const currentPlot = plotEntries.find(([k]) => k === currentTab) || plotEntries[0]
  const currentImageUrl = currentPlot[1]
  const currentTitle = titleMap[currentPlot[0]] || currentPlot[0].replace(/_/g, ' ')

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

        {/* Tab Buttons */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 max-w-full">
          {plotEntries.map(([key]) => {
            const label = titleMap[key] || key.replace(/_/g, ' ')
            const isActive = key === currentTab

            return (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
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
          src={currentImageUrl}
          alt={currentTitle}
          className="max-h-[420px] w-auto object-contain rounded-lg shadow-xs transition-transform duration-300"
        />

        {/* Zoom trigger overlay */}
        <button
          type="button"
          onClick={() => setZoomedImage({ title: currentTitle, url: currentImageUrl })}
          className="absolute top-3 right-3 p-2 rounded-lg bg-black/60 text-white hover:bg-black/80 backdrop-blur-xs opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer flex items-center gap-1.5 text-xs font-medium"
          title="Perbesar Grafik"
        >
          <LuMaximize2 className="w-3.5 h-3.5" />
          <span>Zoom</span>
        </button>

        <div className="w-full text-center mt-3">
          <span className="text-xs font-medium text-[var(--color-text-secondary)]">
            {currentTitle} ({problemType})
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
