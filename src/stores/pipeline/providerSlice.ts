import type { StateCreator } from 'zustand'
import type { ProviderSlice, PipelineStore } from './types'

export const createProviderSlice: StateCreator<
  PipelineStore,
  [],
  [],
  ProviderSlice
> = (set) => ({
  provider: '9router',
  setProvider: (provider) => set({ provider }),
})
