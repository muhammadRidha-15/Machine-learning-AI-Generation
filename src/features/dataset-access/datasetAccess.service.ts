// filepath: src/features/dataset-access/datasetAccess.service.ts

import { tauriInvoke } from '../../shared/utils/tauri'
import type { DatasetAccessMode } from './datasetAccess.types'

export const datasetAccessService = {
  getMode: () => tauriInvoke<DatasetAccessMode | null>('cmd_get_dataset_access_mode'),
  setMode: (mode: DatasetAccessMode) =>
    tauriInvoke<void>('cmd_set_dataset_access_mode', { mode }),
  getActiveProvider: () => tauriInvoke<string | null>('cmd_get_active_provider'),
}
