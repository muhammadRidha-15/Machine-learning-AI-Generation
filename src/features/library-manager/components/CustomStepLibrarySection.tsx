import { useState } from 'react'
import {
  LuSearch,
  LuLayers,
  LuCode,
  LuPlus,
  LuTrash2,
  LuCheck,
  LuX,
  LuChevronDown,
  LuChevronUp,
} from 'react-icons/lu'

export interface CustomStepLibraryItem {
  id: string
  name: string
  category: string
  description?: string
  code?: string
  created_at?: string
}

export interface CustomStepLibrarySectionProps {
  searchQuery?: string
  onInsertStep?: (stepId: string) => void
  onDeleteStep?: (stepId: string) => void
  steps?: CustomStepLibraryItem[]
}

export function CustomStepLibrarySection({
  searchQuery = '',
  onInsertStep,
  onDeleteStep,
  steps = [],
}: CustomStepLibrarySectionProps) {
  const [internalQuery, setInternalQuery] = useState('')
  const [expandedCodeId, setExpandedCodeId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  const effectiveQuery = (searchQuery || internalQuery).trim().toLowerCase()

  const filteredSteps = steps.filter(
    (step) =>
      step.name.toLowerCase().includes(effectiveQuery) ||
      step.category.toLowerCase().includes(effectiveQuery) ||
      (step.description && step.description.toLowerCase().includes(effectiveQuery))
  )

  const toggleExpandCode = (id: string) => {
    setExpandedCodeId((prev) => (prev === id ? null : id))
  }

  const handleDelete = (id: string) => {
    if (confirmDeleteId === id) {
      onDeleteStep?.(id)
      setConfirmDeleteId(null)
      if (expandedCodeId === id) setExpandedCodeId(null)
    } else {
      setConfirmDeleteId(id)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Search Toolbar when not passed from parent or as additional search */}
      {!searchQuery && (
        <div className="relative">
          <LuSearch
            className="absolute left-3 top-1/2 -translate-y-1/2 text-text-tertiary"
            size={14}
          />
          <input
            type="text"
            placeholder="Cari custom step..."
            value={internalQuery}
            onChange={(e) => setInternalQuery(e.target.value)}
            className="w-full rounded-sm border border-border bg-surface-raised py-1.5 pl-8 pr-3 text-xs text-text-primary placeholder:text-text-tertiary outline-none transition-colors focus:border-primary"
          />
        </div>
      )}

      {/* Empty State */}
      {steps.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary">
            <LuLayers size={20} />
          </div>
          <p className="text-sm font-medium text-text-primary">
            Belum ada custom step tersimpan di library
          </p>
          <p className="max-w-xs text-xs text-text-tertiary">
            Langkah kustom yang Anda buat atau simpan dari pipeline akan muncul di sini untuk digunakan kembali.
          </p>
        </div>
      ) : filteredSteps.length === 0 ? (
        <div className="py-8 text-center text-sm text-text-tertiary">
          Tidak ada custom step yang cocok dengan pencarian
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {filteredSteps.map((step) => {
            const isExpanded = expandedCodeId === step.id
            const isConfirming = confirmDeleteId === step.id

            return (
              <div
                key={step.id}
                className="flex flex-col rounded-md border border-border bg-surface-raised p-3 transition-colors hover:border-border-subtle"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-text-primary">
                        {step.name}
                      </span>
                      <span className="rounded-xs bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">
                        {step.category}
                      </span>
                    </div>
                    {step.description && (
                      <p className="mt-1 text-xs text-text-secondary">
                        {step.description}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {step.code && (
                      <button
                        type="button"
                        onClick={() => toggleExpandCode(step.id)}
                        className="flex items-center gap-1 rounded-sm border border-border bg-surface px-2.5 py-1 text-xs font-medium text-text-secondary transition-colors hover:text-text-primary"
                        title={isExpanded ? 'Tutup preview kode' : 'Preview kode'}
                      >
                        <LuCode size={12} />
                        <span>Preview</span>
                        {isExpanded ? <LuChevronUp size={12} /> : <LuChevronDown size={12} />}
                      </button>
                    )}

                    {onInsertStep && (
                      <button
                        type="button"
                        onClick={() => onInsertStep(step.id)}
                        className="flex items-center gap-1 rounded-sm bg-primary px-2.5 py-1 text-xs font-medium text-white transition-opacity hover:opacity-90"
                        title="Tambahkan ke pipeline"
                      >
                        <LuPlus size={12} />
                        <span>Insert</span>
                      </button>
                    )}

                    {onDeleteStep && (
                      <div className="flex items-center">
                        {isConfirming ? (
                          <div className="flex items-center gap-1 rounded-sm border border-error/40 bg-error/10 p-0.5">
                            <button
                              type="button"
                              onClick={() => handleDelete(step.id)}
                              className="rounded px-1.5 py-0.5 text-xs font-medium text-error hover:bg-error/20"
                              title="Konfirmasi hapus"
                            >
                              <LuCheck size={12} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded px-1.5 py-0.5 text-xs text-text-tertiary hover:bg-surface"
                              title="Batal"
                            >
                              <LuX size={12} />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleDelete(step.id)}
                            className="rounded-sm p-1.5 text-text-tertiary transition-colors hover:bg-error/10 hover:text-error"
                            title="Hapus step"
                          >
                            <LuTrash2 size={13} />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {isExpanded && step.code && (
                  <div className="mt-3 overflow-hidden rounded-sm border border-border bg-surface p-2.5 font-mono text-[11px] text-text-secondary">
                    <pre className="overflow-x-auto whitespace-pre-wrap">{step.code}</pre>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
