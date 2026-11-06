import { useRef } from 'react'
import { usePipelineStore } from '../../../stores/pipeline'
import { UploadDropzone } from './upload/UploadDropzone'

interface CSVUploaderProps {
  onUploadComplete?: () => void | Promise<void>
  onOpenProject?: (path: string) => void | Promise<void>
}

export function CSVUploader({ onUploadComplete, onOpenProject }: CSVUploaderProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const isProcessingRef = useRef(false)

  const { uploadCSV, addSecondaryFile, datasetProfile, csvPath, isLoading, loadingMessage, error, clearError } = usePipelineStore()

  const handleSelectedPath = async (path: string) => {
    if (isProcessingRef.current) return
    isProcessingRef.current = true

    try {
      if (path.toLowerCase().endsWith('.mlflow')) {
        await onOpenProject?.(path)
        return
      }
      if (datasetProfile) {
        if (path === csvPath) {
          // Dataset yang sama disembunyikan/diabaikan
          return
        }
        // Masukkan file baru ke Secondary Files Storage (staging)
        addSecondaryFile(path)
      } else {
        await uploadCSV(path)
        if (usePipelineStore.getState().datasetProfile) {
          try {
            await onUploadComplete?.()
          } catch (error) {
            console.error('Error requesting initial project save:', error)
          }
        }
      }
    } finally {
      isProcessingRef.current = false
    }
  }

  return (
    <div className="w-full max-w-2xl mx-auto">
      <UploadDropzone
        isLoading={isLoading}
        loadingMessage={loadingMessage}
        error={error}
        fileInputRef={fileInputRef}
        onSelectPath={handleSelectedPath}
        onClearError={clearError}
      />
    </div>
  )
}
