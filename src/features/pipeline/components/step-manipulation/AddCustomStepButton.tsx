import { useState } from 'react'
import { LuPlus } from 'react-icons/lu'
import { CustomStepModal } from './CustomStepModal'

export function AddCustomStepButton() {
  const [isOpen, setIsOpen] = useState(false)

  return (
    <>
      <button
        onClick={() => setIsOpen(true)}
        style={{
          width: '100%',
          marginTop: '12px',
          padding: '12px 16px',
          borderRadius: '10px',
          border: '1px dashed var(--color-border)',
          backgroundColor: 'var(--color-surface)',
          color: 'var(--color-text-secondary)',
          fontSize: '13px',
          fontWeight: 500,
          fontFamily: 'inherit',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '8px',
          transition: 'all 150ms ease-out',
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.borderColor = 'var(--color-primary)'
          e.currentTarget.style.color = 'var(--color-primary)'
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.borderColor = 'var(--color-border)'
          e.currentTarget.style.color = 'var(--color-text-secondary)'
        }}
      >
        <LuPlus size={16} />
        <span>Tambah Step Kustom</span>
      </button>

      {isOpen && (
        <CustomStepModal
          onClose={() => setIsOpen(false)}
        />
      )}
    </>
  )
}
