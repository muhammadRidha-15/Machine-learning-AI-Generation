import { tauriInvoke } from '../../shared/utils/tauri'
import type { ProjectImportResult, ProjectValidationFailure } from './projectPersistence.types'

const isProjectValidationFailure = (value: unknown): value is ProjectValidationFailure =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as ProjectValidationFailure).code === 'string' &&
  typeof (value as ProjectValidationFailure).reason === 'string'

export const parseProjectValidationFailure = (
  error: unknown,
): ProjectValidationFailure | null => {
  if (typeof error !== 'string') return null

  try {
    const parsed: unknown = JSON.parse(error)
    return isProjectValidationFailure(parsed) ? parsed : null
  } catch {
    return null
  }
}

export async function importProject(sourcePath: string): Promise<ProjectImportResult> {
  return tauriInvoke<ProjectImportResult>('cmd_import_project', { sourcePath })
}
