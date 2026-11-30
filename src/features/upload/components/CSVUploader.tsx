import { useRef } from 'react'
import { usePipelineStore } from '../../../stores/pipeline'
import { UploadDropzone } from './upload/UploadDropzone'

interface CSVUploaderProps {
  onOpenProject?: (path: string) => void | Promise<void>
}

export function CSVUploader({ onOpenProject }: CSVUploaderProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const isProcessingRef = useRef(false)

  const { uploadCSV, isLoading, loadingMessage, error, clearError } = usePipelineStore()

  const handleSelectedPath = async (path: string) => {
    if (isProcessingRef.current) return
    isProcessingRef.current = true

    try {
      if (path.toLowerCase().endsWith('.mlflow')) {
        await onOpenProject?.(path)
        return
      }
      if (usePipelineStore.getState().datasetProfile) return

      await uploadCSV(path)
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
