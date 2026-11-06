// filepath: src/features/settings/components/DiscardChangesModal.tsx

import { useRef } from 'react'
import { LuTriangleAlert } from 'react-icons/lu'
import { Modal } from '../../../shared/components/ui/Modal'
import { Button } from '../../../shared/components/ui/Button'

export interface DiscardChangesModalProps {
  isOpen: boolean
  onContinueEditing: () => void
  onDiscard: () => void
}

export function DiscardChangesModal({
  isOpen,
  onContinueEditing,
  onDiscard,
}: DiscardChangesModalProps) {
  const continueButtonRef = useRef<HTMLButtonElement | null>(null)

  return (
    <Modal.Root
      isOpen={isOpen}
      onClose={onContinueEditing}
      role="alertdialog"
      size="sm"
      closeOnBackdropClick={false}
      closeOnEscape={true}
      initialFocusRef={continueButtonRef}
      restoreFocus={false}
      className="max-w-md border-border bg-surface shadow-2xl z-[60]"
      backdropClassName="z-[60]"
      containerClassName="z-[60]"
    >
      <Modal.Header className="shrink-0 bg-surface">
        <div className="flex items-center gap-2">
          <LuTriangleAlert size={20} className="shrink-0 text-warning" />
          <Modal.Title className="text-base font-semibold text-text-primary">
            Perubahan Belum Disimpan
          </Modal.Title>
        </div>
      </Modal.Header>

      <Modal.Body className="p-6">
        <Modal.Description className="text-sm text-text-secondary">
          Ada perubahan yang belum disimpan. Apakah Anda yakin ingin membuang semua perubahan?
        </Modal.Description>
      </Modal.Body>

      <Modal.Footer>
        <div className="flex items-center justify-end gap-3 w-full">
          <Button
            ref={continueButtonRef}
            type="button"
            variant="secondary"
            size="md"
            onClick={onContinueEditing}
          >
            Lanjutkan Mengedit
          </Button>
          <Button
            type="button"
            variant="danger"
            size="md"
            onClick={onDiscard}
          >
            Buang Perubahan
          </Button>
        </div>
      </Modal.Footer>
    </Modal.Root>
  )
}
