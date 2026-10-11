import { useState } from 'react'
import { usePipelineStore } from '../../stores/pipeline'
import { AiMemoryModal } from './AiMemoryModal'

export function AiMemoryDropdown() {
  const [isModalOpen, setIsModalOpen] = useState(false)
  const { librarySteps } = usePipelineStore()

  return (
    <>
      <button
        onClick={() => setIsModalOpen(true)}
        className="bg-transparent border-none text-text-secondary hover:bg-surface-raised hover:text-text-primary transition-colors duration-150 cursor-pointer"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          padding: '4px 10px',
          borderRadius: '4px',
          fontSize: '13px',
          fontWeight: 500,
          position: 'relative',
        }}
      >
        <span>Memory</span>
        {librarySteps.length > 0 && (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              minWidth: '16px',
              height: '16px',
              padding: '0 4px',
              borderRadius: '8px',
              fontSize: '10px',
              fontWeight: 700,
              backgroundColor: 'var(--color-primary)',
              color: '#ffffff',
              lineHeight: 1,
            }}
          >
            {librarySteps.length}
          </span>
        )}
      </button>

      <AiMemoryModal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} />
    </>
  )
}
