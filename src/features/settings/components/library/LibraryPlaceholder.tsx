// filepath: src/features/settings/components/library/LibraryPlaceholder.tsx

import { forwardRef, useImperativeHandle } from 'react'
import { SettingsPanelHandle } from '../../settings.types'

export interface LibraryPlaceholderProps {
  onDirtyChange?: (isDirty: boolean) => void
}

export const LibraryPlaceholder = forwardRef<SettingsPanelHandle, LibraryPlaceholderProps>(
  function LibraryPlaceholder(_props, ref) {
    useImperativeHandle(
      ref,
      () => ({
        validate: async () => ({ valid: true }),
        save: async () => ({ success: true }),
      }),
      []
    )

    return (
      <div className="flex flex-col items-center justify-center py-12 text-center text-text-secondary">
        <p className="text-sm">Manajemen pustaka lokal dan dependensi paket.</p>
      </div>
    )
  }
)
