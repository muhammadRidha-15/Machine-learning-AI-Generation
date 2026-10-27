import { LuDownload, LuPlay, LuChevronRight, LuRotateCcw } from 'react-icons/lu'
import type { StepResult } from '../../../../types'
import { Button } from '../../../../shared/components/ui'

interface StepActionBarProps {
  stepType?: string
  script: string | null
  result: StepResult | null
  canRunStep?: boolean
  running: boolean
  isLoading: boolean
  fullEditMode?: boolean
  onDownloadDataset: () => void
  onRequestCascade: () => void
  onRunStep: () => void
  onResetSession: () => void
}

export function StepActionBar({
  stepType,
  script,
  result,
  canRunStep = true,
  running,
  isLoading,
  fullEditMode = false,
  onDownloadDataset,
  onRequestCascade,
  onRunStep,
  onResetSession,
}: StepActionBarProps) {
  const isLoadData = stepType === 'load_data'
  const isDownloadModel = stepType === 'download_model'
  const actionDisabled = !canRunStep || running || isLoading

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-surface px-5 py-3">
      {isDownloadModel && !fullEditMode && (
        <Button onClick={onDownloadDataset} leftIcon={<LuDownload size={15} />}>
          Unduh Model Terlatih (.joblib)
        </Button>
      )}

      {!fullEditMode && !isDownloadModel && (
        <div className="flex flex-wrap items-center gap-2">
          {result?.success && (
            <Button variant="outline" size="sm" onClick={onDownloadDataset} leftIcon={<LuDownload size={14} />}>
              Download Dataset (.csv)
            </Button>
          )}
          {script && result?.success && (
            <Button variant="outline" size="sm" onClick={onRequestCascade} leftIcon={<LuPlay size={14} />} rightIcon={<LuChevronRight size={14} />}>
              Re-run & Cascade
            </Button>
          )}
          {result?.recovery_action === 'retry' && (
            <Button variant="outline" size="sm" onClick={onRunStep} disabled={actionDisabled} leftIcon={<LuRotateCcw size={14} />}>
              Coba Lagi
            </Button>
          )}
          {result?.recovery_action === 'reset_session' && (
            <Button variant="danger" size="sm" onClick={onResetSession} disabled={actionDisabled} leftIcon={<LuRotateCcw size={14} />}>
              Reset Sesi
            </Button>
          )}
        </div>
      )}

      {!fullEditMode && !isLoadData && !isDownloadModel && (
        <Button
          variant="outline"
          onClick={onRunStep}
          disabled={actionDisabled}
          isLoading={running}
          leftIcon={<LuPlay size={14} />}
          className="ml-auto"
          title={!canRunStep ? 'Jalankan step sebelumnya terlebih dahulu' : 'Jalankan kode Python di kernel'}
        >
          {result?.success ? 'Jalankan Ulang' : 'Jalankan Kode'}
        </Button>
      )}
    </div>
  )
}
