import { create } from 'zustand'
import { createAlgorithmSlice } from './algorithmSlice'
import { createChatSlice } from './chatSlice'
import { createDatasetSlice } from './datasetSlice'
import { createMemorySlice } from './memorySlice'
import { createNavigationSlice } from './navigationSlice'
import { createProviderSlice } from './providerSlice'
import { createSessionSlice } from './sessionSlice'
import { createStepSlice } from './stepSlice'
import type { PipelineStore } from './types'

export const usePipelineStore = create<PipelineStore>()((...args) => ({
  ...createNavigationSlice(...args),
  ...createDatasetSlice(...args),
  ...createSessionSlice(...args),
  ...createAlgorithmSlice(...args),
  ...createStepSlice(...args),
  ...createChatSlice(...args),
  ...createProviderSlice(...args),
  ...createMemorySlice(...args),
}))

export type { PipelineStore } from './types'
