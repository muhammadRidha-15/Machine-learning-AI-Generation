import { useEffect, useState } from 'react'
import { usePipelineStore } from '../../../stores/pipeline'
import { LuBrain } from 'react-icons/lu'
import {
  IoCodeSlashOutline,
  IoAlertCircleOutline,
  IoChatbubblesOutline,
  IoTrashOutline,
  IoSparklesOutline,
  IoCheckmarkCircleOutline,
} from 'react-icons/io5'

export function MemorySettingsSection() {
  const {
    memoryStats,
    pendingPatches,
    loadMemoryStats,
    fetchPendingPatches,
    clearMemory,
    setPatchModalOpen,
  } = usePipelineStore()

  const [confirmClearType, setConfirmClearType] = useState<string | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const [optIn, setOptIn] = useState(true)

  useEffect(() => {
    loadMemoryStats()
    fetchPendingPatches()
  }, [loadMemoryStats, fetchPendingPatches])

  async function handleClear(memoryType: string) {
    setIsDeleting(true)
    try {
      await clearMemory(memoryType)
      setConfirmClearType(null)
    } finally {
      setIsDeleting(false)
    }
  }

  return (
    <div className="space-y-5 rounded-xl border border-[var-[--color-sage-border,#3D7A5F33)] bg-[var(--color-sage-bg,#3D7A5F0A)] p-5">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[var(--color-sage-border,#3D7A5F22)] pb-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#3D7A5F22] text-[#3D7A5F]">
            <LuBrain className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
              AI Long-Term Memory & Self-Learning System
            </h3>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Ingatan lokal jangka panjang, pola kustom user, dan auto-post-mortem.
            </p>
          </div>
        </div>

        {/* Toggle Opt-In */}
        <label className="flex items-center gap-2 cursor-pointer select-none text-xs text-gray-600 dark:text-gray-300">
          <span>Memori Aktif</span>
          <input
            type="checkbox"
            checked={optIn}
            onChange={(e) => setOptIn(e.target.checked)}
            className="h-4 w-4 rounded border-gray-300 text-[#3D7A5F] focus:ring-[#3D7A5F]"
          />
        </label>
      </div>

      {/* Banner Pending Prompt Patches */}
      {pendingPatches.length > 0 && (
        <div className="flex items-center justify-between rounded-lg border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-800 dark:text-amber-200">
          <div className="flex items-center gap-2">
            <IoSparklesOutline className="h-4 w-4 text-amber-500 animate-pulse" />
            <span>
              <strong>{pendingPatches.length} Usulan Optimasi Prompt</strong> menunggu review Human-in-the-Loop Anda.
            </span>
          </div>
          <button
            onClick={() => setPatchModalOpen(true)}
            className="flex items-center gap-1 rounded-md bg-amber-600 px-3 py-1.5 font-medium text-white shadow-sm hover:bg-amber-700 transition-colors"
          >
            Review Patch AI
          </button>
        </div>
      )}

      {/* Statistik Memory Grid */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="rounded-lg border border-gray-200 dark:border-gray-700/60 bg-white dark:bg-gray-800/60 p-3 text-center">
          <div className="flex justify-center text-[#3D7A5F] mb-1">
            <IoCodeSlashOutline className="h-4 w-4" />
          </div>
          <div className="text-lg font-bold text-gray-900 dark:text-gray-100">
            {memoryStats?.procedural_count ?? 0}
          </div>
          <div className="text-[11px] text-gray-500 dark:text-gray-400">Prosedural</div>
        </div>

        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-center">
          <div className="flex justify-center text-emerald-600 dark:text-emerald-400 mb-1">
            <IoCheckmarkCircleOutline className="h-4 w-4" />
          </div>
          <div className="text-lg font-bold text-emerald-700 dark:text-emerald-300">
            {memoryStats?.user_created_steps_count ?? 0}
          </div>
          <div className="text-[11px] text-emerald-700 dark:text-emerald-400">Step User</div>
        </div>

        <div className="rounded-lg border border-gray-200 dark:border-gray-700/60 bg-white dark:bg-gray-800/60 p-3 text-center">
          <div className="flex justify-center text-blue-500 mb-1">
            <LuBrain className="h-4 w-4" />
          </div>
          <div className="text-lg font-bold text-gray-900 dark:text-gray-100">
            {memoryStats?.episodic_count ?? 0}
          </div>
          <div className="text-[11px] text-gray-500 dark:text-gray-400">Eksperimen</div>
        </div>

        <div className="rounded-lg border border-gray-200 dark:border-gray-700/60 bg-white dark:bg-gray-800/60 p-3 text-center">
          <div className="flex justify-center text-rose-500 mb-1">
            <IoAlertCircleOutline className="h-4 w-4" />
          </div>
          <div className="text-lg font-bold text-gray-900 dark:text-gray-100">
            {memoryStats?.failure_count ?? 0}
          </div>
          <div className="text-[11px] text-gray-500 dark:text-gray-400">Failure Warning</div>
        </div>

        <div className="rounded-lg border border-gray-200 dark:border-gray-700/60 bg-white dark:bg-gray-800/60 p-3 text-center">
          <div className="flex justify-center text-purple-500 mb-1">
            <IoChatbubblesOutline className="h-4 w-4" />
          </div>
          <div className="text-lg font-bold text-gray-900 dark:text-gray-100">
            {memoryStats?.chat_context_count ?? 0}
          </div>
          <div className="text-[11px] text-gray-500 dark:text-gray-400">Chat Context</div>
        </div>
      </div>

      {/* Kontrol Hapus Memori */}
      <div className="border-t border-[var(--color-sage-border,#3D7A5F22)] pt-4">
        <h4 className="mb-2 text-xs font-semibold text-gray-700 dark:text-gray-300">
          Manajemen & Pembersihan Cache Memori Lokal
        </h4>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setConfirmClearType('procedural')}
            className="flex items-center gap-1 rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2.5 py-1 text-xs text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700"
          >
            <IoTrashOutline className="h-3.5 w-3.5 text-gray-400" />
            Hapus Prosedural
          </button>

          <button
            onClick={() => setConfirmClearType('episodic')}
            className="flex items-center gap-1 rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2.5 py-1 text-xs text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700"
          >
            <IoTrashOutline className="h-3.5 w-3.5 text-gray-400" />
            Hapus Eksperimen
          </button>

          <button
            onClick={() => setConfirmClearType('failure')}
            className="flex items-center gap-1 rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2.5 py-1 text-xs text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700"
          >
            <IoTrashOutline className="h-3.5 w-3.5 text-gray-400" />
            Hapus Failure Log
          </button>

          <button
            onClick={() => setConfirmClearType('chat_context')}
            className="flex items-center gap-1 rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2.5 py-1 text-xs text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700"
          >
            <IoTrashOutline className="h-3.5 w-3.5 text-gray-400" />
            Hapus Chat Memory
          </button>

          <button
            onClick={() => setConfirmClearType('all')}
            className="flex items-center gap-1 rounded border border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/30 px-2.5 py-1 text-xs text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/40"
          >
            <IoTrashOutline className="h-3.5 w-3.5 text-rose-500" />
            Hapus Semua Memori
          </button>
        </div>
      </div>

      {/* Modal Konfirmasi Hapus */}
      {confirmClearType && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl dark:bg-gray-800">
            <h4 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
              Konfirmasi Pembersihan Memori
            </h4>
            <p className="mt-2 text-xs text-gray-600 dark:text-gray-300">
              Apakah Anda yakin ingin menghapus data memori tipe <strong>{confirmClearType}</strong>? Tindakan ini tidak dapat dibatalkan.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => setConfirmClearType(null)}
                className="rounded-md border border-gray-300 dark:border-gray-600 px-3 py-1.5 text-xs font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700"
              >
                Batal
              </button>
              <button
                onClick={() => handleClear(confirmClearType)}
                disabled={isDeleting}
                className="rounded-md bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {isDeleting ? 'Menghapus...' : 'Ya, Hapus Sekarang'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
