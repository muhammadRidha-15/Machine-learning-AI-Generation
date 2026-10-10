import { useState } from 'react'
import { usePipelineStore } from '../../stores/pipeline'
import {
  IoSparklesSharp,
  IoCheckmarkSharp,
  IoCloseSharp,
  IoDocumentTextOutline,
  IoChevronForwardSharp,
  IoChevronBackSharp,
} from 'react-icons/io5'

export function PromptPatchReviewModal() {
  const {
    pendingPatches,
    isPatchModalOpen,
    setPatchModalOpen,
    reviewPromptPatch,
  } = usePipelineStore()

  const [currentIndex, setCurrentIndex] = useState(0)
  const [isSubmitting, setIsSubmitting] = useState(false)

  if (!isPatchModalOpen || pendingPatches.length === 0) {
    return null
  }

  const patch = pendingPatches[Math.min(currentIndex, pendingPatches.length - 1)]

  async function handleDecision(approved: boolean) {
    if (!patch) return
    setIsSubmitting(true)
    try {
      await reviewPromptPatch(patch.id, approved)
      if (pendingPatches.length <= 1) {
        setPatchModalOpen(false)
      } else {
        setCurrentIndex((prev) => Math.max(0, Math.min(prev, pendingPatches.length - 2)))
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="flex w-full max-w-3xl flex-col rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-gray-100 dark:border-gray-800 px-6 py-4 bg-[var(--color-primary-subtle)]">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400">
              <IoSparklesSharp className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                Review Optimasi System Prompt (Human-in-the-Loop)
              </h3>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                AI mengusulkan perbaikan aturan prompt berdasarkan riwayat eror eksekusi.
              </p>
            </div>
          </div>

          <button
            onClick={() => setPatchModalOpen(false)}
            className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 hover:text-gray-600 dark:hover:text-gray-200 transition-colors"
          >
            <IoCloseSharp className="h-5 w-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 space-y-4 p-6 overflow-y-auto max-h-[75vh]">
          {/* Metadata Bar */}
          <div className="flex items-center justify-between text-xs rounded-lg bg-gray-50 dark:bg-gray-800/50 p-3 border border-gray-200 dark:border-gray-700/50">
            <div className="flex items-center gap-2 text-gray-600 dark:text-gray-300">
              <IoDocumentTextOutline className="h-4 w-4 text-primary" />
              <span>Target File:</span>
              <code className="font-mono bg-gray-200 dark:bg-gray-700 px-1.5 py-0.5 rounded text-gray-800 dark:text-gray-200">
                {patch.target_file}
              </code>
            </div>
            <div className="flex items-center gap-2 text-gray-500">
              <span>Tipe:</span>
              <span className="capitalize font-medium text-gray-700 dark:text-gray-300">
                {patch.patch_type.replace('_', ' ')}
              </span>
            </div>
          </div>

          {/* Reasoning Box */}
          <div className="rounded-lg border border-amber-500/20 bg-amber-50/50 dark:bg-amber-950/20 p-3.5 text-xs text-amber-900 dark:text-amber-200">
            <strong className="block mb-1 font-semibold text-amber-800 dark:text-amber-300">
              Alasan Rekomendasi AI:
            </strong>
            <p className="leading-relaxed">{patch.reasoning}</p>
          </div>

          {/* Diff View Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Original / Current Snippet */}
            <div className="flex flex-col rounded-xl border border-rose-200 dark:border-rose-900/50 bg-rose-50/30 dark:bg-rose-950/10 overflow-hidden">
              <div className="bg-rose-100/70 dark:bg-rose-900/30 px-3 py-1.5 text-xs font-semibold text-rose-800 dark:text-rose-300 border-b border-rose-200 dark:border-rose-900/50">
                Kondisi / Snippet Saat Ini
              </div>
              <pre className="p-3 text-xs font-mono text-rose-900 dark:text-rose-200 whitespace-pre-wrap overflow-x-auto leading-relaxed">
                {patch.original_snippet || '(Aturan baru belum ada di prompt saat ini)'}
              </pre>
            </div>

            {/* Proposed Snippet */}
            <div className="flex flex-col rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/30 dark:bg-emerald-950/10 overflow-hidden">
              <div className="bg-emerald-100/70 dark:bg-emerald-900/30 px-3 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 border-b border-emerald-200 dark:border-emerald-900/50">
                Usulan Perbaikan Aturan AI
              </div>
              <pre className="p-3 text-xs font-mono text-emerald-900 dark:text-emerald-200 whitespace-pre-wrap overflow-x-auto leading-relaxed">
                {patch.proposed_snippet}
              </pre>
            </div>
          </div>
        </div>

        {/* Footer Controls */}
        <div className="flex items-center justify-between border-t border-gray-100 dark:border-gray-800 px-6 py-4 bg-gray-50 dark:bg-gray-900">
          {/* Pagination Index */}
          <div className="flex items-center gap-2 text-xs text-gray-500">
            {pendingPatches.length > 1 && (
              <>
                <button
                  disabled={currentIndex === 0}
                  onClick={() => setCurrentIndex((prev) => prev - 1)}
                  className="p-1 rounded hover:bg-gray-200 dark:hover:bg-gray-700 disabled:opacity-30"
                >
                  <IoChevronBackSharp className="h-4 w-4" />
                </button>
                <span>
                  {currentIndex + 1} dari {pendingPatches.length} Usulan
                </span>
                <button
                  disabled={currentIndex === pendingPatches.length - 1}
                  onClick={() => setCurrentIndex((prev) => prev + 1)}
                  className="p-1 rounded hover:bg-gray-200 dark:hover:bg-gray-700 disabled:opacity-30"
                >
                  <IoChevronForwardSharp className="h-4 w-4" />
                </button>
              </>
            )}
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-2">
            <button
              disabled={isSubmitting}
              onClick={() => handleDecision(false)}
              className="flex items-center gap-1.5 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 px-4 py-2 text-xs font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
            >
              <IoCloseSharp className="h-4 w-4 text-gray-500" />
              Tolak Usulan
            </button>

            <button
              disabled={isSubmitting}
              onClick={() => handleDecision(true)}
              className="flex items-center gap-1.5 rounded-lg bg-[var(--color-primary)] px-4 py-2 text-xs font-medium text-white shadow-sm hover:bg-[var(--color-primary-hover)] transition-colors"
            >
              <IoCheckmarkSharp className="h-4 w-4" />
              Setujui & Simpan Prompt
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
