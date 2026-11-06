import { useState } from 'react'
import { usePipelineStore } from '../../stores/pipeline'
import { Modal } from '../../shared/components/ui/Modal'
import { Button } from '../../shared/components/ui/Button'
import { Badge } from '../../shared/components/ui/Badge'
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

  const isOpen = isPatchModalOpen && pendingPatches.length > 0

  if (!isOpen) {
    return null
  }

  const patch = pendingPatches[Math.min(currentIndex, pendingPatches.length - 1)]
  if (!patch) {
    return null
  }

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
    <Modal.Root
      isOpen={isOpen}
      onClose={() => setPatchModalOpen(false)}
      size="xl"
      containerClassName="z-[60]"
      backdropClassName="z-[60]"
      className="max-w-3xl"
    >
      {/* Header */}
      <Modal.Header className="bg-[var(--color-sage-bg)]">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400">
            <IoSparklesSharp className="h-5 w-5" />
          </div>
          <div>
            <Modal.Title className="text-sm font-semibold text-text-primary">
              Review Optimasi System Prompt (Human-in-the-Loop)
            </Modal.Title>
            <Modal.Description className="text-xs text-text-secondary">
              AI mengusulkan perbaikan aturan prompt berdasarkan riwayat eror eksekusi.
            </Modal.Description>
          </div>
        </div>

        <Modal.CloseButton
          onClick={() => setPatchModalOpen(false)}
          aria-label="Tutup review patch"
        />
      </Modal.Header>

      {/* Content Body */}
      <Modal.Body className="space-y-4 p-6 overflow-y-auto max-h-[75vh]">
        {/* Metadata Bar */}
        <div className="flex items-center justify-between text-xs rounded-lg bg-surface-subtle p-3 border border-border">
          <div className="flex items-center gap-2 text-text-secondary">
            <IoDocumentTextOutline className="h-4 w-4 text-primary" />
            <span>Target File:</span>
            <code className="font-mono bg-surface-raised px-1.5 py-0.5 rounded text-text-primary">
              {patch.target_file}
            </code>
          </div>
          <div className="flex items-center gap-2 text-text-secondary">
            <span>Tipe:</span>
            <Badge variant="neutral" size="sm" className="capitalize font-medium text-text-primary">
              {patch.patch_type.replace('_', ' ')}
            </Badge>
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
      </Modal.Body>

      {/* Footer Controls */}
      <Modal.Footer className="justify-between bg-surface-subtle">
        {/* Pagination Index */}
        <div className="flex items-center gap-2 text-xs text-text-secondary">
          {pendingPatches.length > 1 && (
            <>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={currentIndex === 0}
                onClick={() => setCurrentIndex((prev) => prev - 1)}
                aria-label="Usulan sebelumnya"
                leftIcon={<IoChevronBackSharp className="h-4 w-4" />}
              />
              <span>
                {currentIndex + 1} dari {pendingPatches.length} Usulan
              </span>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={currentIndex === pendingPatches.length - 1}
                onClick={() => setCurrentIndex((prev) => prev + 1)}
                aria-label="Usulan selanjutnya"
                leftIcon={<IoChevronForwardSharp className="h-4 w-4" />}
              />
            </>
          )}
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={isSubmitting}
            onClick={() => handleDecision(false)}
            leftIcon={<IoCloseSharp className="h-4 w-4 text-text-secondary" />}
          >
            Tolak Usulan
          </Button>

          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={isSubmitting}
            isLoading={isSubmitting}
            onClick={() => handleDecision(true)}
            leftIcon={!isSubmitting ? <IoCheckmarkSharp className="h-4 w-4" /> : undefined}
          >
            Setujui & Simpan Prompt
          </Button>
        </div>
      </Modal.Footer>
    </Modal.Root>
  )
}
