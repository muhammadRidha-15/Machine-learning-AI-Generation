import { save } from '@tauri-apps/plugin-dialog'
import { tauriInvoke } from '../../../shared/utils/tauri'
import type { PlannedStep, StepResult } from '../../../types'

interface UseStepExportProps {
  step: PlannedStep
  result: StepResult | null
}

export function useStepExport({ step, result }: UseStepExportProps) {
  async function handleDownloadDataset() {
    try {
      const dest = await save({
        defaultPath: `dataset_${step.step_type}.csv`,
        filters: [{ name: 'CSV File', extensions: ['csv'] }],
      })
      if (!dest) return

      if (result?.output_csv_path) {
        await tauriInvoke('cmd_export_file', { destPath: dest, sourcePath: result.output_csv_path, content: null })
      } else {
        await tauriInvoke('cmd_export_dataset_from_session', { destPath: dest })
      }
    } catch (e) {
      console.error('Failed to export dataset:', e)
    }
  }

  return { handleDownloadDataset }
}
