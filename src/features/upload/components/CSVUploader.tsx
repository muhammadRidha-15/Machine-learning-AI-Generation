import { useState, useRef } from 'react'
import { usePipelineStore } from '../../../stores/pipeline'
import { UploadDropzone } from './upload/UploadDropzone'
import { ResetConfirmModal } from './upload/ResetConfirmModal'

export function CSVUploader() {
  const [pendingPath, setPendingPath] = useState<string | null>(null)
  const [showConfirmModal, setShowConfirmModal] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const { uploadCSV, datasetProfile, resetPipeline, isLoading, error, clearError } = usePipelineStore()

  const handleSelectedPath = async (path: string) => {
    if (datasetProfile) {
      setPendingPath(path)
      setShowConfirmModal(true)
    } else {
      await uploadCSV(path)
    }
  }

  const handleConfirmResetAndUpload = async () => {
    if (!pendingPath) return
    const path = pendingPath
    setShowConfirmModal(false)
    setPendingPath(null)
    await resetPipeline()
    await uploadCSV(path)
  }

  const handleCancelReset = () => {
    setShowConfirmModal(false)
    setPendingPath(null)
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  return (
    <div className="w-full max-w-2xl mx-auto">
      <UploadDropzone
        isLoading={isLoading}
        error={error}
        fileInputRef={fileInputRef}
        onSelectPath={handleSelectedPath}
        onClearError={clearError}
      />

      <ResetConfirmModal
        open={showConfirmModal}
        onCancel={handleCancelReset}
        onConfirm={handleConfirmResetAndUpload}
      />
    </div>
  )
}