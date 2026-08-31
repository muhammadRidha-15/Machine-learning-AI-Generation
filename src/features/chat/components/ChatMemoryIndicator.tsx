import { useEffect, useState } from 'react'
import { usePipelineStore } from '../../../stores/pipeline'
import { LuBrain } from 'react-icons/lu'
import { IoChevronDownSharp, IoTrashOutline } from 'react-icons/io5'

export function ChatMemoryIndicator() {
  const { activeChatContexts, fetchChatContexts, clearMemory } = usePipelineStore()
  const [isOpen, setIsOpen] = useState(false)

  useEffect(() => {
    fetchChatContexts()
  }, [fetchChatContexts])

  if (activeChatContexts.length === 0) {
    return null
  }

  return (
    <div className="relative inline-block text-left">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center gap-1.5 rounded-md border border-[var(--color-sage-border,#3D7A5F33)] bg-[var(--color-sage-bg,#3D7A5F0A)] px-2.5 py-1 text-xs font-medium text-[var(--color-sage,#3D7A5F)] dark:text-emerald-400 hover:bg-[var(--color-sage-bg,#3D7A5F1A)] transition-colors"
      >
        <LuBrain className="h-3.5 w-3.5" />
        <span>Menggunakan {activeChatContexts.length} Konteks Memori</span>
        <IoChevronDownSharp className={`h-3 w-3 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {isOpen && (
        <div className="absolute right-0 top-full mt-1 z-30 w-72 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-3 shadow-lg">
          <div className="flex items-center justify-between border-b border-gray-100 dark:border-gray-700/60 pb-2 mb-2">
            <span className="text-xs font-semibold text-gray-800 dark:text-gray-200">
              Konteks Chat Aktif (Mem0-like)
            </span>
            <button
              onClick={async () => {
                await clearMemory('chat_context')
                setIsOpen(false)
              }}
              className="flex items-center gap-1 text-[11px] text-rose-600 dark:text-rose-400 hover:underline"
              title="Hapus semua konteks chat tersimpan"
            >
              <IoTrashOutline className="h-3 w-3" />
              Lupakan
            </button>
          </div>

          <div className="space-y-1.5 max-h-48 overflow-y-auto">
            {activeChatContexts.map((ctx) => (
              <div
                key={ctx.id}
                className="flex flex-col text-xs rounded bg-gray-50 dark:bg-gray-900/60 p-2 border border-gray-100 dark:border-gray-800"
              >
                <span className="font-mono text-[10px] text-[#3D7A5F] font-semibold">
                  {ctx.context_key}
                </span>
                <span className="text-gray-700 dark:text-gray-300 font-medium">
                  {ctx.context_value}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
