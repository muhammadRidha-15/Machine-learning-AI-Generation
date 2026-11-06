// filepath: src/features/settings/components/SystemSettingsSection.tsx
import { useState, useEffect, forwardRef, useImperativeHandle } from 'react'
import { LuFolderOpen, LuCircleAlert, LuInfo } from 'react-icons/lu'
import { Button, Card, Badge } from '../../../shared/components/ui'
import { tauriInvoke } from '../../../shared/utils/tauri'
import { useNotificationStore } from '../../notifications'
import type { SettingsPanelHandle } from '../settings.types'

export interface SystemSettingsSectionProps {
  onDirtyChange?: (isDirty: boolean) => void
}

export const SystemSettingsSection = forwardRef<
  SettingsPanelHandle,
  SystemSettingsSectionProps
>(function SystemSettingsSection({ onDirtyChange }: SystemSettingsSectionProps, ref) {
  const [isLoading, setIsLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  useEffect(() => {
    onDirtyChange?.(false)
  }, [onDirtyChange])

  useImperativeHandle(
    ref,
    () => ({
      validate: async () => ({ valid: true }),
      save: async () => ({ success: true }),
    }),
    []
  )

  const handleOpenLogDirectory = async () => {
    if (isLoading) return
    setIsLoading(true)
    setErrorMessage(null)

    try {
      await tauriInvoke('cmd_open_log_directory')
    } catch {
      const safeErrorMsg =
        'Gagal membuka folder log diagnostik. Periksa izin akses file explorer atau buka manual di ~/.mlflow/logs.'
      setErrorMessage(safeErrorMsg)
      useNotificationStore.getState().addToast({
        level: 'error',
        title: 'Gagal Membuka Folder Log',
        message: 'Tidak dapat membuka folder log diagnostik di sistem.',
        incidentKey: 'log-directory-open-failed',
      })
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="flex flex-col gap-4 text-sm text-text-primary">
      {/* Section Header */}
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-text-primary">
          Sistem & Diagnostik
        </h3>
        <Badge variant="neutral">Lokal</Badge>
      </div>

      {/* Diagnostic Log Directory Card */}
      <Card className="p-4 flex flex-col gap-3">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <LuFolderOpen size={20} />
            </div>
            <div className="flex flex-col gap-1">
              <h4 className="font-semibold text-text-primary text-sm">
                Folder Log Diagnostik
              </h4>
              <p className="text-xs text-text-secondary leading-relaxed">
                Log diagnostik disimpan secara lokal pada mesin Anda dan tidak dikirim ke server luar secara otomatis.
                File log JSON terpisah untuk Rust dan Python tersimpan di{' '}
                <code className="px-1.5 py-0.5 rounded bg-surface-raised font-mono text-[11px] text-text-primary border border-border">
                  ~/.mlflow/logs
                </code>
                .
              </p>
            </div>
          </div>
        </div>

        <div className="pt-2 border-t border-border flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs text-text-tertiary">
            <LuInfo size={14} className="shrink-0" />
            <span>Format JSON per proses dengan korelasi ID</span>
          </div>

          <Button
            variant="secondary"
            size="sm"
            onClick={handleOpenLogDirectory}
            disabled={isLoading}
            isLoading={isLoading}
            leftIcon={<LuFolderOpen size={14} />}
            aria-label="Buka Folder Log Diagnostik"
          >
            Buka Folder Log Diagnostik
          </Button>
        </div>
      </Card>

      {/* Inline error feedback */}
      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-error/30 bg-error/10 p-3 text-xs text-error"
        >
          <LuCircleAlert size={16} className="shrink-0 mt-0.5" />
          <div className="flex-1 leading-relaxed">{errorMessage}</div>
        </div>
      )}
    </div>
  )
})

SystemSettingsSection.displayName = 'SystemSettingsSection'
