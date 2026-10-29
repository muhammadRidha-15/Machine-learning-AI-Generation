import { tauriInvoke } from '../../shared/utils/tauri'
import { usePipelineStore } from './index'
import type { ExportReconciliation, ExportSnapshot } from './projectPersistence.types'

export interface ProjectExportOutcome {
  snapshot: ExportSnapshot
  reconciled: boolean
}

export async function exportProject(destinationPath: string): Promise<ProjectExportOutcome> {
  const snapshot = usePipelineStore.getState().createExportSnapshot()
  const result = await tauriInvoke<ExportReconciliation>('cmd_export_project', { destinationPath })
  const reconciled = usePipelineStore.getState().reconcileExportResult(snapshot, result)

  return { snapshot, reconciled }
}
