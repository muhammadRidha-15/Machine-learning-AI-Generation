// filepath: src/features/settings/components/SettingsFooter.tsx

import { Modal } from '../../../shared/components/ui/Modal'
import { Button } from '../../../shared/components/ui/Button'
import { LuCircleAlert } from 'react-icons/lu'

export interface SettingsFooterProps {
  isAnyDirty: boolean
  isSaving: boolean
  errorMessage?: string | null
  onSave: () => void
  onCancel: () => void
}

export function SettingsFooter({
  isAnyDirty,
  isSaving,
  errorMessage,
  onSave,
  onCancel,
}: SettingsFooterProps) {
  return (
    <Modal.Footer>
      <div className="flex items-center justify-between w-full">
        {/* Inline error indicator to the left */}
        <div className="flex items-center min-w-0 flex-1 mr-4">
          {errorMessage ? (
            <div
              role="alert"
              aria-live="assertive"
              className="flex items-center gap-2 text-xs text-error font-medium truncate"
            >
              <LuCircleAlert size={16} className="shrink-0 text-error" />
              <span className="truncate">{errorMessage}</span>
            </div>
          ) : null}
        </div>

        {/* Action buttons to the right */}
        <div className="flex items-center gap-3 shrink-0">
          <Button
            type="button"
            variant="secondary"
            size="md"
            disabled={isSaving}
            onClick={onCancel}
          >
            Batal
          </Button>
          <Button
            type="button"
            variant="primary"
            size="md"
            disabled={!isAnyDirty || isSaving}
            isLoading={isSaving}
            onClick={onSave}
          >
            Simpan
          </Button>
        </div>
      </div>
    </Modal.Footer>
  )
}
