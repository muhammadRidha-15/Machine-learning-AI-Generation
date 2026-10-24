import { useState } from 'react'
import { usePipelineStore } from '../../stores/pipeline'
import { AiMemoryModal } from '../ai-memory'
import { Badge, Button } from '../../shared/components/ui'

export function MemoryDropdown() {
  const [isModalOpen, setIsModalOpen] = useState(false)
  const { librarySteps } = usePipelineStore()

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setIsModalOpen(true)}
        className="flex items-center gap-2 py-1 px-2 rounded-xs text-xs font-medium text-text-secondary hover:bg-surface-raised hover:text-text-primary"
      >
        <span>Memory</span>
        {librarySteps.length > 0 && (
          <Badge variant="primary" size="sm">{librarySteps.length}</Badge>
        )}
      </Button>

      <AiMemoryModal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} />
    </>
  )
}
