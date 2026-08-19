import { invoke } from '@tauri-apps/api/core'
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
      const stats = await invoke<MemoryStats>('cmd_get_memory_stats')
      set({ memoryStats: stats })
    } catch {
    }
  },
})
