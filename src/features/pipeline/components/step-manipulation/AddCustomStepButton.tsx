import { useState } from 'react'
import { LuPlus } from 'react-icons/lu'
import { CustomStepModal } from './CustomStepModal'

export function AddCustomStepButton() {
  const [isOpen, setIsOpen] = useState(false)

  return (
    <>
      <button
        onClick={() => setIsOpen(true)}
        className="border-border text-text-secondary hover:border-primary hover:text-primary transition-colors duration-150 cursor-pointer"
        style={{
          width: '100%',
          marginTop: '12px',
          padding: '12px 16px',
          borderRadius: 'var(--radius-md)',
          border: '1px dashed',
          backgroundColor: 'var(--color-surface)',
          fontSize: '14px',
          fontWeight: 500,
          fontFamily: 'inherit',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '8px',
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
