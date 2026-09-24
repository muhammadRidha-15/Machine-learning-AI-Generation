import { save } from '@tauri-apps/plugin-dialog'
import { tauriInvoke } from '../../../shared/utils/tauri'
import { usePipelineStore } from '../../../stores/pipeline'
import type { PlannedStep, StepResult } from '../../../types'

interface UseStepExportProps {
  step: PlannedStep
  result: StepResult | null
}

export function useStepExport({ step, result }: UseStepExportProps) {
  const loadMemoryStats = usePipelineStore((s) => s.loadMemoryStats)

  async function handleDownloadDataset() {
    try {
      if (step.step_type === 'download_model') {
        const dest = await save({
          defaultPath: 'model_trained.joblib',
          filters: [
            { name: 'Joblib Model Artifact', extensions: ['joblib'] },
            { name: 'Pickle File', extensions: ['pkl'] },
            { name: 'All Files', extensions: ['*'] },
          ],
        })
        if (!dest) return

        await tauriInvoke('cmd_export_trained_model', { destinationPath: dest })

        try {
          await tauriInvoke('cmd_finalize_session', {
            userFeedback: 'positive',
            notes: 'Finalized on model export step',
          })
          void loadMemoryStats()
        } catch (finalizeErr) {
          console.warn('Finalize session on download_model failed:', finalizeErr)
        }
        return
      }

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
      console.error('Failed to export dataset/model:', e)
    }
  }

  return { handleDownloadDataset }
}
