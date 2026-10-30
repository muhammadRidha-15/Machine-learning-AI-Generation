import { tauriInvoke } from '../../shared/utils/tauri'
import { usePipelineStore } from './index'
import type {
  ConflictingProjectTarget,
  ExportReconciliation,
  ExportSnapshot,
  ProjectTargetInspection,
} from './projectPersistence.types'

export interface ProjectExportOutcome {
  snapshot: ExportSnapshot
  reconciled: boolean
}

export interface ProjectExportOptions {
  requestOverwriteApproval?: (target: ConflictingProjectTarget) => boolean | Promise<boolean>
}

export class ProjectTargetInspectionError extends Error {
  constructor(readonly inspection: Exclude<ProjectTargetInspection, { status: 'missing' | 'conflict' }>) {
    super(targetInspectionMessage(inspection))
    this.name = 'ProjectTargetInspectionError'
  }
}

export async function inspectProjectTarget(destinationPath: string): Promise<ProjectTargetInspection> {
  return tauriInvoke<ProjectTargetInspection>('cmd_inspect_project_target', { destinationPath })
}

export async function exportProject(
  destinationPath: string,
  options: ProjectExportOptions = {},
): Promise<ProjectExportOutcome> {
  const inspection = await inspectProjectTarget(destinationPath)
  const approvedTargetToken = await requestApprovedTargetToken(inspection, options)
  const snapshot = usePipelineStore.getState().createExportSnapshot()
  const result = await tauriInvoke<ExportReconciliation>('cmd_export_project', {
    destinationPath,
    approvedTargetToken,
  })
  const reconciled = usePipelineStore.getState().reconcileExportResult(snapshot, result)

  return { snapshot, reconciled }
}

async function requestApprovedTargetToken(
  inspection: ProjectTargetInspection,
  options: ProjectExportOptions,
): Promise<string | undefined> {
  if (inspection.status === 'missing') return undefined
  if (inspection.status !== 'conflict') throw new ProjectTargetInspectionError(inspection)

  const approved = await options.requestOverwriteApproval?.(inspection)
  if (!approved) throw new ProjectTargetInspectionError({
    status: 'unsafe',
    displayPath: inspection.displayPath,
    reason: 'overwrite-cancelled',
  })

  return inspection.approvalToken
}

function targetInspectionMessage(
  inspection: Exclude<ProjectTargetInspection, { status: 'missing' | 'conflict' }>,
): string {
  if (inspection.reason === 'overwrite-unsupported') {
    return 'Target project tidak dapat ditimpa dengan aman. Pilih path .mlflow baru.'
  }
  if (inspection.reason === 'overwrite-cancelled') {
    return 'Overwrite project dibatalkan.'
  }
  return `Target project tidak aman untuk disimpan: ${inspection.reason}`
}
