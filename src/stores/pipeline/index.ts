import { create } from 'zustand'
import { createAlgorithmSlice } from './algorithmSlice'
import { createChatSlice } from './chatSlice'
import { createDatasetSlice } from './datasetSlice'
import { createMemorySlice } from './memorySlice'
import { createNavigationSlice } from './navigationSlice'
import { createProviderSlice } from './providerSlice'
import { createProjectPersistenceSlice } from './projectPersistenceSlice'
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
  ...createProjectPersistenceSlice(...args),
}))

export type { PipelineStore } from './types'
export { exportProject } from './projectPersistenceExport'
export type { ProjectExportOutcome } from './projectPersistenceExport'
export { importProject, parseProjectValidationFailure } from './projectPersistenceImport'
export type {
  ActivePathTrust,
  ActivePathRevalidation,
  ActiveProjectInput,
  ArtifactDescriptor,
  ArtifactSnapshotLease,
  ExportReconciliation,
  ExportSnapshot,
  FileFingerprint,
  JupyterPersistedState,
  ProjectImportResult,
  ProjectSchemaCompatibility,
  ProjectSchemaValidation,
  ProjectValidationFailure,
  PersistedProjectPayload,
} from './projectPersistence.types'
