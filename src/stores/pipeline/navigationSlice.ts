import type { StateCreator } from 'zustand'
import type { NavigationSlice, PipelineStore } from './types'

export const createNavigationSlice: StateCreator<
  PipelineStore,
  [],
  [],
  NavigationSlice
> = (set) => ({
  currentView: 'home',
  setView: (view) => set({ currentView: view }),
})
