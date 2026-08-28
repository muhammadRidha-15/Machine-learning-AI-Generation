// filepath: src/features/pipeline/components/step-manipulation/InsertStepInlineButton.tsx
import { useState } from 'react'
import { LuPlus } from 'react-icons/lu'
import { CustomStepModal } from './CustomStepModal'

interface InsertStepInlineButtonProps {
  targetPosition: number
}

export function InsertStepInlineButton({ targetPosition }: InsertStepInlineButtonProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [isHovered, setIsHovered] = useState(false)

  return (
    <>
      <div
        style={{
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          height: '24px',
          margin: '-4px 0',
          zIndex: 5,
        }}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
      >
        <button
          onClick={() => setIsOpen(true)}
          title={`Sisipkan langkah kustom di posisi ini (posisi #${targetPosition})`}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: isHovered ? '4px 14px' : '2px 8px',
            borderRadius: '12px',
            border: isHovered ? '1px solid var(--color-primary, #3D7A5F)' : '1px dashed var(--color-border)',
            backgroundColor: isHovered ? 'var(--color-surface)' : 'var(--color-ground)',
            color: isHovered ? 'var(--color-primary, #3D7A5F)' : 'var(--color-text-tertiary)',
            fontSize: '11px',
            fontWeight: 600,
            fontFamily: 'inherit',
            cursor: 'pointer',
            opacity: isHovered ? 1 : 0.4,
            transition: 'all 150ms ease-out',
            boxShadow: isHovered ? '0 2px 8px rgba(0, 0, 0, 0.08)' : 'none',
          }}
        >
          <LuPlus size={12} />
          {isHovered && <span>Sisipkan Langkah di Sini</span>}
        </button>
      </div>

      {isOpen && (
        <CustomStepModal
          targetPosition={targetPosition}
          onClose={() => setIsOpen(false)}
        />
      )}
    </>
  )
}
