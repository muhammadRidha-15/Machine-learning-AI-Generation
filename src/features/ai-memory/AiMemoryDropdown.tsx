import { useState } from 'react'
import { LuBrain } from 'react-icons/lu'
import { usePipelineStore } from '../../stores/pipeline'
import { AiMemoryModal } from './AiMemoryModal'

export function AiMemoryDropdown() {
  const [isModalOpen, setIsModalOpen] = useState(false)
  const { librarySteps } = usePipelineStore()

  return (
    <>
      <button
        onClick={() => setIsModalOpen(true)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          padding: '4px 10px',
          borderRadius: '4px',
          fontSize: '13px',
          fontWeight: 500,
          color: 'var(--color-text-secondary)',
          backgroundColor: 'transparent',
          border: 'none',
          cursor: 'pointer',
          transition: 'background-color 120ms ease, color 120ms ease',
          position: 'relative',
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.backgroundColor = 'var(--color-surface-raised)'
          e.currentTarget.style.color = 'var(--color-text-primary)'
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.backgroundColor = 'transparent'
          e.currentTarget.style.color = 'var(--color-text-secondary)'
        }}
      >
        <LuBrain size={14} style={{ color: '#3D7A5F' }} />
        <span>AI Memory</span>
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
              backgroundColor: '#3D7A5F',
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
