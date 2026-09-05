import { tauriInvoke } from '../../shared/utils/tauri'
import type { StateCreator } from 'zustand'
import type { MemoryStats, PromptPatch, ChatContextSnippet, LibraryStep } from '../../types'
import type { MemorySlice, PipelineStore } from './types'

export const createMemorySlice: StateCreator<
  PipelineStore,
  [],
  [],
  MemorySlice
> = (set, get) => ({
  memoryStats: null,
  librarySteps: [],
  pendingPatches: [],
  activeChatContexts: [],
  isPatchModalOpen: false,

  loadMemoryStats: async () => {
    try {
      const stats = await tauriInvoke<MemoryStats>('cmd_get_memory_stats')
      set({ memoryStats: stats })
    } catch (e) {
      console.error('Failed to load memory stats:', e)
    }
  },

  fetchLibrarySteps: async () => {
    try {
      const steps = await tauriInvoke<LibraryStep[]>('cmd_get_library_steps', { limit: 50 })
      set({ librarySteps: steps })
    } catch (e) {
      console.error('Failed to fetch library steps:', e)
    }
  },

  deleteLibraryStep: async (id: number) => {
    try {
      await tauriInvoke('cmd_delete_library_step', { id })
      set((state) => ({
        librarySteps: state.librarySteps.filter((s) => s.id !== id),
      }))
      await get().loadMemoryStats()
    } catch (e) {
      console.error('Failed to delete library step:', e)
    }
  },

  fetchPendingPatches: async () => {
    try {
      const patches = await tauriInvoke<PromptPatch[]>('cmd_get_pending_prompt_patches')
      set({ pendingPatches: patches })
    } catch (e) {
      console.error('Failed to fetch pending prompt patches:', e)
    }
  },

  reviewPromptPatch: async (patchId: number, approved: boolean) => {
    try {
      await tauriInvoke('cmd_review_prompt_patch', { patchId, approved })
      await get().fetchPendingPatches()
      await get().loadMemoryStats()
    } catch (e) {
      console.error('Failed to review prompt patch:', e)
    }
  },

  fetchChatContexts: async (keywords: string[] = []) => {
    try {
      const contexts = await tauriInvoke<ChatContextSnippet[]>('cmd_get_chat_context', {
        queryKeywords: keywords,
        limit: 5,
      })
      set({ activeChatContexts: contexts })
    } catch (e) {
      console.error('Failed to fetch chat contexts:', e)
    }
  },

  clearMemory: async (memoryType: string) => {
    try {
      await tauriInvoke('cmd_clear_memory', { memoryType })
      if (memoryType === 'all') {
        set({
          memoryStats: {
            procedural_count: 0,
            user_created_steps_count: 0,
            library_validated_count: 0,
            episodic_count: 0,
            failure_count: 0,
            pending_patches_count: 0,
            chat_context_count: 0,
          },
          librarySteps: [],
          pendingPatches: [],
          activeChatContexts: [],
        })
      }
      await get().loadMemoryStats()
      await get().fetchPendingPatches()
      await get().fetchChatContexts()
    } catch (e) {
      console.error('Failed to clear memory:', e)
    }
  },

  deleteChatContext: async (contextKey: string) => {
    try {
      await tauriInvoke('cmd_delete_chat_context', { contextKey })
      set((state) => ({
        activeChatContexts: state.activeChatContexts.filter((c) => c.context_key !== contextKey),
      }))
      await get().loadMemoryStats()
    } catch (e) {
      console.error('Failed to delete chat context:', e)
    }
  },

  setPatchModalOpen: (open: boolean) => set({ isPatchModalOpen: open }),
})
