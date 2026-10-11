// filepath: src/features/pipeline/components/step-manipulation/InsertStepInlineButton.tsx
import { useState } from 'react'
import { LuPlus } from 'react-icons/lu'
import { CustomStepModal } from './CustomStepModal'

interface InsertStepInlineButtonProps {
  targetPosition: number
}

export function InsertStepInlineButton({ targetPosition }: InsertStepInlineButtonProps) {
  const [isOpen, setIsOpen] = useState(false)

  return (
    <>
      <div className="group relative flex items-center justify-center h-6 -my-1 z-[5]">
        <button
          onClick={() => setIsOpen(true)}
          title={`Sisipkan langkah kustom di posisi ini (posisi #${targetPosition})`}
          className="flex items-center gap-1.5 px-2 py-0.5 group-hover:px-3.5 group-hover:py-1 rounded-xl border border-dashed border-border group-hover:border-solid group-hover:border-primary bg-ground group-hover:bg-surface text-text-tertiary group-hover:text-primary text-[11px] font-semibold cursor-pointer opacity-40 group-hover:opacity-100 transition-all duration-150 ease-out shadow-none group-hover:shadow-[0_2px_8px_rgba(0,0,0,0.08)]"
        >
          <LuPlus size={12} />
          <span className="hidden group-hover:inline">Sisipkan Langkah di Sini</span>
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
