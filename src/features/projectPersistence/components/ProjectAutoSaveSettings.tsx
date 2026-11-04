import { LuRefreshCw } from 'react-icons/lu'
import { Badge, Button, Input } from '../../../shared/components/ui'
import type { AutoSaveRuntime } from '../autoSaveController'

export interface ProjectAutoSaveSettingsProps {
  enabled: boolean
  runtime: Readonly<AutoSaveRuntime>
  onEnabledChange(enabled: boolean): void
  onRetry(): void
}

export function ProjectAutoSaveSettings({ enabled, runtime, onEnabledChange, onRetry }: ProjectAutoSaveSettingsProps) {
  const failed = runtime.status === 'failed'
  return (
    <section className="rounded-lg border border-border bg-surface-raised p-4 space-y-3" aria-labelledby="autosave-settings-title">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 id="autosave-settings-title" className="text-sm font-semibold text-text-primary">Simpan Otomatis</h3>
          <p className="mt-1 text-xs text-text-secondary">Menyimpan proyek aktif setelah perubahan berhenti selama sesaat.</p>
        </div>
        <label className="flex items-center gap-2 text-sm text-text-secondary">
          <Input
            type="checkbox"
            role="switch"
            aria-label="Aktifkan Simpan Otomatis"
            checked={enabled}
            onChange={(event) => onEnabledChange(event.target.checked)}
            className="h-4 w-4 cursor-pointer p-0 accent-primary"
          />
          Aktif
        </label>
      </div>
      <div className="flex items-center justify-between gap-3" aria-live="polite">
        <Badge variant={failed ? 'error' : enabled ? 'success' : 'neutral'}>
          {failed ? 'Gagal menyimpan otomatis' : enabled ? `Status: ${runtime.status}` : 'Tidak aktif'}
        </Badge>
        {failed && <Button variant="secondary" size="sm" leftIcon={<LuRefreshCw />} onClick={onRetry}>Coba lagi</Button>}
      </div>
    </section>
  )
}
