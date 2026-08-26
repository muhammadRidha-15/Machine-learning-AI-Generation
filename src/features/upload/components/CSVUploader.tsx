import { useState, useRef } from 'react'
import { usePipelineStore } from '../../../stores/pipeline'
import { UploadDropzone } from './upload/UploadDropzone'
import { ResetConfirmModal } from './upload/ResetConfirmModal'

export function CSVUploader() {
  const [pendingPath, setPendingPath] = useState<string | null>(null)
  const [showConfirmModal, setShowConfirmModal] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const isProcessingRef = useRef(false)

  const { uploadCSV, datasetProfile, csvPath, resetPipeline, isLoading, error, clearError } = usePipelineStore()

  const handleSelectedPath = async (path: string) => {
    if (isProcessingRef.current) return
    isProcessingRef.current = true

    try {
      if (datasetProfile) {
        if (path === csvPath) {
          // Dataset yang sama disembunyikan/diabaikan
          return
        }
        // Masukkan file baru ke Secondary Files Storage (staging)
        usePipelineStore.getState().addSecondaryFile(path)
      } else {
        await uploadCSV(path)
      }
    } finally {
      isProcessingRef.current = false
    }
  }

  const handleConfirmResetAndUpload = async () => {
    if (!pendingPath || isProcessingRef.current) return
    isProcessingRef.current = true
    const path = pendingPath

    try {
      setShowConfirmModal(false)
      setPendingPath(null)
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
      await resetPipeline()
      await uploadCSV(path)
    } finally {
      isProcessingRef.current = false
    }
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
