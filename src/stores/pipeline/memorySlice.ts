import { tauriInvoke } from '../../shared/utils/tauri'
import type { StateCreator } from 'zustand'
import type { MemoryStats } from '../../types'
import type { MemorySlice, PipelineStore } from './types'

export const createMemorySlice: StateCreator<
  PipelineStore,
  [],
  [],
  MemorySlice
> = (set) => ({
  memoryStats: null,

  loadMemoryStats: async () => {
    try {
      const stats = await tauriInvoke<MemoryStats>('cmd_get_memory_stats')
      set({ memoryStats: stats })
    } catch {
    }
  },
})
