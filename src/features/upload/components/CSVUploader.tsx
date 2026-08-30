import { useRef } from 'react'
import { usePipelineStore } from '../../../stores/pipeline'
import { UploadDropzone } from './upload/UploadDropzone'

export function CSVUploader() {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const isProcessingRef = useRef(false)

  const { uploadCSV, datasetProfile, csvPath, isLoading, error, clearError } = usePipelineStore()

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

  return (
    <div className="w-full max-w-2xl mx-auto">
      <UploadDropzone
        isLoading={isLoading}
        error={error}
        fileInputRef={fileInputRef}
        onSelectPath={handleSelectedPath}
        onClearError={clearError}
      />
    </div>
  )
}
